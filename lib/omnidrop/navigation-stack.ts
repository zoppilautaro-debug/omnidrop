/**
 * NAV-1: OmniDrop's screen stack mirrored in the browser history. Android
 * Back (button or gesture) closes the open screen instead of leaving Pi
 * Browser, and every way of closing (×, Escape, backdrop, the green back
 * button, Android Back) leaves one history entry per open screen: no stale
 * entries, no double backs.
 *
 * Each entry keeps Next.js's own history.state fields (__NA and its route
 * tree: without them Next.js reloads the page on Back) and adds only short
 * screen ids made of letters ("menu", "menu/profile"). Ids with digits,
 * dots, spaces or capitals are refused, so a PIN, token, coordinate or order
 * number can never end up in the history.
 *
 * Guard: while a shift, delivery or order is active, an invisible entry sits
 * under the screens, so Android Back on the root asks before leaving.
 *
 * Holds (NAV-3/NAV-4): a screen with a Pi payment in progress ("block") or
 * unsaved changes ("ask") is not left by accident. Invisible spare entries sit
 * over it: each Android Back takes one and the screen stays. "ask" then waits
 * for keep() or discard().
 *
 * After an Android Back, Chromium-based browsers skip on the next one whatever
 * was added with no tap in between, and leave the app. One tap is enough for
 * any number of entries, so the invisible ones are only added after a tap.
 *
 * Plain logic over a small History interface: window.history in the app, a
 * fake in scripts/simulations/nav1-navigation-stack.mjs.
 */

export const NAV_STATE_KEY = "__omnidropNav";
/** Invisible first entry while a shift, delivery or order is active. */
export const GUARD = "@guard";
/** Invisible entry over a held screen. */
export const SPARE = "@spare";
/** Android Backs in a row, with no tap between them, that only take spares. */
const SPARES = 3;
/** A back with nothing to return to fires no popstate: stop waiting after this. */
export const TRAVERSE_TIMEOUT_MS = 1000;
const MAX_SCREENS = 8;
const MAX_ENTRIES = 1 + MAX_SCREENS + SPARES;
const SCREEN_ID = /^[a-z][a-z-]{0,23}(\/[a-z][a-z-]{0,23}){0,3}$/;

export interface HistoryLike {
  readonly state: unknown;
  pushState(data: unknown, unused: string): void;
  replaceState(data: unknown, unused: string): void;
  go(delta: number): void;
}

export interface Timers {
  set(callback: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

/** Why a screen may not be left: payment in progress, or unsaved changes. */
export type HoldMode = "block" | "ask";

export interface NavSnapshot {
  /** Open screens, oldest first. The map (root) is not listed. */
  readonly screens: readonly string[];
  /** Android Back on the root while a shift, delivery or order is active. */
  readonly exitPrompt: boolean;
  /** Someone tried to leave a held screen: say why, or ask about the changes. */
  readonly holdPrompt: HoldMode | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function isScreenId(value: unknown): value is string {
  return typeof value === "string" && SCREEN_ID.test(value);
}

/** `screen` is `id` or one of its pages ("menu/profile" is under "menu"). */
export function isScreen(screen: string | null | undefined, id: string): boolean {
  return screen === id || (typeof screen === "string" && screen.startsWith(`${id}/`));
}

/** The header's menus: they open over any screen and give their place to whatever opens next. */
const isMenu = (id: string | undefined) => isScreen(id, "header");

/** Entries stored in a history state; anything malformed reads as none. */
export function readEntries(state: unknown): string[] {
  const nav = isRecord(state) ? state[NAV_STATE_KEY] : undefined;
  if (!isRecord(nav) || !Array.isArray(nav.s) || nav.s.length > MAX_ENTRIES) return [];
  const entries: unknown[] = nav.s;
  return entries.every((id, index) => (id === GUARD ? index === 0 : id === SPARE ? index > 0 : isScreenId(id)))
    ? (entries as string[]).slice()
    : [];
}

const visibleOf = (entries: readonly string[]) => entries.filter((id) => id !== GUARD && id !== SPARE);

export function createNavigationStack(history: HistoryLike, timers: Timers) {
  let entries: string[] = [];
  let waiting = false;
  let waitTimer: unknown = null;
  let queue: (() => void)[] = [];
  let guardWanted = false;
  let activated = false;
  let leaving = false;
  let prompt = false;
  let started = false;
  let deviceTimer: unknown = null;
  let unwindTimer: unknown = null;
  let owner: unknown;
  let holdPrompt: HoldMode | null = null;
  let afterDiscard: (() => void) | null = null;
  const holds = new Map<string, HoldMode>();
  let snapshot: NavSnapshot = { screens: [], exitPrompt: false, holdPrompt: null };
  const listeners = new Set<() => void>();

  function emit() {
    const screens = visibleOf(entries);
    const same =
      prompt === snapshot.exitPrompt &&
      holdPrompt === snapshot.holdPrompt &&
      screens.length === snapshot.screens.length &&
      screens.every((screen, index) => screen === snapshot.screens[index]);
    if (same) return;
    snapshot = { screens, exitPrompt: prompt, holdPrompt };
    listeners.forEach((listener) => listener());
  }

  /** Next.js fields of the current entry plus our ids, nothing else. */
  function stateWith(next: string[]) {
    return { ...(isRecord(history.state) ? history.state : {}), [NAV_STATE_KEY]: { s: next } };
  }

  function push(next: string[]) {
    history.pushState(stateWith(next), "");
    entries = next;
  }

  function replace(next: string[]) {
    history.replaceState(stateWith(next), "");
    entries = next;
  }

  /** First entry over the root (over the guard, when it is there). */
  const base = () => (entries[0] === GUARD ? 1 : 0);

  /** The open screen's entry: the spares over it do not count. */
  function topIndex() {
    let index = entries.length - 1;
    while (entries[index] === SPARE) index -= 1;
    return index;
  }

  /** The page under an open header menu; topIndex() when there is none. */
  function pageIndex() {
    let index = entries.length - 1;
    while (entries[index] === SPARE || isMenu(entries[index])) index -= 1;
    return index;
  }

  /** Back by -delta entries. The screens close at once; popstate confirms. */
  function traverse(delta: number) {
    entries = entries.slice(0, Math.max(0, entries.length + delta));
    waiting = true;
    history.go(delta);
    timers.clear(waitTimer);
    waitTimer = timers.set(() => land(history.state), TRAVERSE_TIMEOUT_MS);
  }

  /** `screen` takes the entry at `at`, and whatever was over it goes. Shown at once. */
  function put(at: number, screen: string) {
    const next = [...entries.slice(0, at), screen];
    const over = entries.length - next.length;
    if (over < 0) push(next);
    else if (over === 0) replace(next);
    else {
      traverse(-over);
      entries = next;
      queue.push(() => put(at, screen)); // Its entry is renamed when the back lands.
    }
  }

  /** The hold that keeps `leaving` open, a payment first. */
  function holdOf(leaving: readonly string[]): HoldMode | null {
    const modes = leaving.map((id) => holds.get(id));
    return modes.includes("block") ? "block" : modes.includes("ask") ? "ask" : null;
  }

  /** True when the entries from `keep` up may close; otherwise says why, or asks and then retries. */
  function mayLeave(keep: number, retry: () => void): boolean {
    const mode = holdOf(entries.slice(keep));
    if (mode === null) return true;
    holdPrompt = mode;
    afterDiscard = mode === "ask" ? retry : null;
    return false;
  }

  function clearHoldPrompt() {
    holdPrompt = null;
    afterDiscard = null;
  }

  /** Runs now or, while a back is in flight, right after it lands. */
  function run(operation: () => void) {
    if (waiting) {
      queue.push(operation);
      return;
    }
    operation();
    emit();
  }

  /** The guard goes under what is open: the first entry becomes the guard's and the screens go over it again. */
  function addGuard() {
    const open = entries;
    const rebuild = () => {
      if (entries.length !== 1) return; // The person went back meanwhile: the next tap adds it.
      replace([GUARD]);
      open.forEach((_, index) => push([GUARD, ...open.slice(0, index + 1)]));
    };
    if (open.length === 0) push([GUARD]);
    else if (open.length === 1) rebuild();
    else {
      traverse(1 - open.length);
      entries = open; // Nothing closes meanwhile.
      queue.push(rebuild);
    }
  }

  /** Adds (only after a tap) or removes the invisible entries: the guard and the spares. */
  function settle() {
    if (!started || unwindTimer !== null || waiting || prompt) return;
    const top = topIndex();
    const held = holds.has(entries[top]);
    if (!held && top < entries.length - 1) traverse(top + 1 - entries.length);
    else if (!guardWanted && entries.length === 1 && entries[0] === GUARD) traverse(-1);
    else if (activated && !leaving) {
      if (guardWanted && entries[0] !== GUARD) addGuard();
      if (held && !waiting) while (entries.length - 1 - topIndex() < SPARES) push([...entries, SPARE]);
    }
  }

  /** popstate (or the traversal timeout): the history entry we stand on now. */
  function land(state: unknown) {
    const byUser = !waiting;
    timers.clear(deviceTimer);
    deviceTimer = null;
    timers.clear(waitTimer);
    waitTimer = null;
    waiting = false;
    if (byUser) activated = false;
    const before = entries;
    const top = topIndex();
    entries = readEntries(state);
    // What Android Back left: taking a spare counts as leaving the screen under it.
    let left = entries.length;
    while (before[left] === SPARE) left -= 1;
    const mode =
      byUser && entries.every((id, index) => id === before[index]) ? holdOf(before.slice(left)) : null;
    if (mode !== null) {
      // With no spare left, the held screen's own entries go back, one by one.
      while (entries.length <= top) push(before.slice(0, entries.length + 1));
      // Back over the open question means "keep editing".
      if (mode === "ask" && holdPrompt === "ask") clearHoldPrompt();
      else mayLeave(left, () => traverse(left - entries.length));
    }
    // Android Back on the root took the guard away while it is wanted.
    if (byUser && guardWanted && before.length === 1 && before[0] === GUARD && entries.length === 0) {
      prompt = true;
    }
    const pending = queue;
    queue = [];
    for (const operation of pending) {
      if (waiting) queue.push(operation);
      else operation();
    }
    settle();
    emit();
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSnapshot: (): NavSnapshot => snapshot,
    /** The view the open screens belong to (the last one that started). */
    getModule: (): unknown => owner,
    /** False in Admin and /admin: no view keeps its screens here. */
    isRunning: (): boolean => started,
    /**
     * On mount. Screens left open before a reload are closed (their entries
     * dropped). `module` tells a role switch from a remount of the same view.
     */
    start(userActive: boolean, module?: unknown) {
      if (unwindTimer !== null) {
        timers.clear(unwindTimer);
        unwindTimer = null;
        // React StrictMode (development) remounted at once: nothing was unmounted.
        if (module === owner) return;
        // Role switch: the previous module's entries go in one step, never twice.
        owner = module;
        activated = activated || userActive;
        run(() => {
          if (entries.length > 0) traverse(-entries.length);
          else settle();
        });
        return;
      }
      if (started) return;
      started = true;
      owner = module;
      entries = readEntries(history.state);
      activated = userActive;
      const stale = entries.length - base();
      if (stale > 0) traverse(-stale);
      // The view's guard wish arrives first (child effects run before ours).
      settle();
      emit();
    },
    /** On unmount: no entry of a closed module stays behind. */
    stop() {
      queue = [];
      prompt = false;
      guardWanted = false;
      holds.clear();
      clearHoldPrompt();
      unwindTimer = timers.set(() => {
        unwindTimer = null;
        started = false;
        timers.clear(waitTimer);
        const depth = entries.length;
        entries = [];
        waiting = false;
        queue = [];
        activated = false;
        // A link took the tab to another page (My Profile → /admin): a back here would leave that page.
        if (depth > 0 && readEntries(history.state).length > 0) history.go(-depth);
        emit();
      }, 0);
    },
    land,
    /** Opens a screen on top. Already open: back to it, never a duplicate. */
    open(screen: string) {
      if (!isScreenId(screen)) return;
      const move = () => {
        const index = entries.indexOf(screen);
        if (index >= 0) {
          if (index < topIndex() && mayLeave(index + 1, move)) traverse(index + 1 - entries.length);
          return;
        }
        let at = entries.length;
        while (isMenu(entries[at - 1]) && !isScreen(screen, entries[at - 1])) at -= 1;
        if (at < MAX_SCREENS) put(at, screen);
      };
      run(move);
    },
    /** Bottom bar: `screen` alone over the root (null: the root), whatever was open. */
    reset(screen: string | null) {
      if (screen !== null && !isScreenId(screen)) return;
      const move = () => {
        const root = base();
        const there = screen === null ? entries.length === root : entries.length === root + 1 && entries[root] === screen;
        if (there || !mayLeave(root, move)) return;
        if (screen === null) traverse(root - entries.length);
        else put(root, screen);
      };
      run(move);
    },
    /** Tabs of the open screen: replaces its entry, adds none. */
    switchTo(screen: string) {
      if (!isScreenId(screen)) return;
      const move = () => {
        const page = pageIndex();
        if (page >= base() && entries[page] !== screen && mayLeave(page, move)) put(page, screen);
      };
      run(move);
    },
    /** One screen back. A second tap while that back is on its way is ignored. */
    back() {
      if (waiting) return;
      const move = () => {
        const page = pageIndex();
        if (page >= base() && mayLeave(page, move)) traverse(page - entries.length);
      };
      run(move);
    },
    /**
     * Back button of OmniDrop for Android: the same step a browser's Back takes.
     * False when nothing is open here. A press while the last one is on its way
     * is taken and ignored: one press, one step.
     */
    deviceBack(): boolean {
      if (!started) return false;
      if (waiting || deviceTimer !== null) return true;
      if (prompt) {
        // Back over the exit question means "stay". No entry is skipped here, so the guard can return now.
        activated = true;
        this.stay();
        return true;
      }
      if (entries.length === 0) return false;
      deviceTimer = timers.set(() => {
        deviceTimer = null;
      }, TRAVERSE_TIMEOUT_MS);
      history.go(-1);
      return true;
    },
    /** Closes `screen` (or its page) and every screen above it. */
    close(screen: string) {
      const move = () => {
        const index = entries.findIndex((entry) => isScreen(entry, screen));
        if (index >= 0 && entries[index] !== GUARD && mayLeave(index, move)) traverse(index - entries.length);
      };
      run(move);
    },
    /** Back to the map in one step (×, Escape, backdrop, finished actions). */
    closeAll() {
      const move = () => {
        if (entries.length > base() && mayLeave(base(), move)) traverse(base() - entries.length);
      };
      run(move);
    },
    /** Holds `screen` open while it pays ("block") or has unsaved changes ("ask"); null frees it. */
    setHold(screen: string, mode: HoldMode | null) {
      if (mode !== null) holds.set(screen, mode);
      else if (holds.delete(screen) && holdOf(entries) === null) clearHoldPrompt();
      run(settle);
    },
    /** Unsaved changes: keep editing. Nothing closes. */
    keep() {
      clearHoldPrompt();
      emit();
    },
    /** Unsaved changes: drop them and go where the person was going. */
    discard() {
      const proceed = afterDiscard;
      clearHoldPrompt();
      if (!proceed) return emit();
      for (const [screen, mode] of holds) if (mode === "ask") holds.delete(screen);
      run(proceed);
    },
    setExitGuard(on: boolean) {
      run(() => {
        guardWanted = on;
        if (!on) prompt = false;
        settle();
      });
    },
    /** A tap (click, capture phase): entries added until the next Android Back are not skipped. */
    noteActivation() {
      activated = true;
      leaving = false;
    },
    /** After the tap's own handlers (click, bubble phase). */
    afterActivation() {
      run(settle);
    },
    /** Exit prompt: stay in OmniDrop (the guard comes back). */
    stay() {
      run(() => {
        prompt = false;
        settle();
      });
    },
    /** Exit prompt: leave on purpose. Nothing about the shift or delivery changes. */
    leave() {
      run(() => {
        prompt = false;
        leaving = true;
        traverse(-1);
      });
    },
  };
}

export type NavigationStack = ReturnType<typeof createNavigationStack>;
