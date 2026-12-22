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
 * Guard: while a shift or delivery is active, an invisible entry sits under
 * the map, so Android Back on the map asks before leaving. Chromium-based
 * browsers skip on Back an entry added without a fresh tap, so the guard is
 * added only after a tap that opened no screen.
 *
 * Plain logic over a small History interface: window.history in the app, a
 * fake in scripts/simulations/nav1-navigation-stack.mjs.
 */

export const NAV_STATE_KEY = "__omnidropNav";
/** Invisible first entry while a shift or delivery is active. */
export const GUARD = "@guard";
/** A back with nothing to return to fires no popstate: stop waiting after this. */
export const TRAVERSE_TIMEOUT_MS = 1000;
const MAX_ENTRIES = 8;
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

export interface NavSnapshot {
  /** Open screens, oldest first. The map (root) is not listed. */
  readonly screens: readonly string[];
  /** Android Back on the map while a shift or delivery is active. */
  readonly exitPrompt: boolean;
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

/** Entries stored in a history state; anything malformed reads as none. */
export function readEntries(state: unknown): string[] {
  const nav = isRecord(state) ? state[NAV_STATE_KEY] : undefined;
  if (!isRecord(nav) || !Array.isArray(nav.s) || nav.s.length > MAX_ENTRIES) return [];
  const entries: unknown[] = nav.s;
  return entries.every((id, index) => (id === GUARD ? index === 0 : isScreenId(id)))
    ? (entries as string[]).slice()
    : [];
}

const visibleOf = (entries: readonly string[]) =>
  entries[0] === GUARD ? entries.slice(1) : entries.slice();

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
  let unwindTimer: unknown = null;
  let snapshot: NavSnapshot = { screens: [], exitPrompt: false };
  const listeners = new Set<() => void>();

  function emit() {
    const screens = visibleOf(entries);
    const same =
      prompt === snapshot.exitPrompt &&
      screens.length === snapshot.screens.length &&
      screens.every((screen, index) => screen === snapshot.screens[index]);
    if (same) return;
    snapshot = { screens, exitPrompt: prompt };
    listeners.forEach((listener) => listener());
  }

  /** Next.js fields of the current entry plus our ids, nothing else. */
  function stateWith(next: string[]) {
    return { ...(isRecord(history.state) ? history.state : {}), [NAV_STATE_KEY]: { s: next } };
  }

  function push(next: string[]) {
    history.pushState(stateWith(next), "");
    entries = next;
    activated = false;
  }

  /** Back by -delta entries. The screens close at once; popstate confirms. */
  function traverse(delta: number) {
    entries = entries.slice(0, Math.max(0, entries.length + delta));
    waiting = true;
    history.go(delta);
    timers.clear(waitTimer);
    waitTimer = timers.set(() => land(history.state), TRAVERSE_TIMEOUT_MS);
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

  function ensureGuard() {
    if (waiting || prompt) return;
    if (guardWanted && activated && !leaving && entries.length === 0) push([GUARD]);
    else if (!guardWanted && entries.length === 1 && entries[0] === GUARD) traverse(-1);
  }

  /** popstate (or the traversal timeout): the history entry we stand on now. */
  function land(state: unknown) {
    const byUser = !waiting;
    timers.clear(waitTimer);
    waitTimer = null;
    waiting = false;
    const before = entries;
    entries = readEntries(state);
    // Android Back on the map took the guard away during a shift or delivery.
    if (byUser && guardWanted && before.length === 1 && before[0] === GUARD && entries.length === 0) {
      prompt = true;
    }
    const pending = queue;
    queue = [];
    for (const operation of pending) {
      if (waiting) queue.push(operation);
      else operation();
    }
    ensureGuard();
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
    /** On mount. Screens left open before a reload are closed (their entries dropped). */
    start(userActive: boolean) {
      if (unwindTimer !== null) {
        // React StrictMode (development) remounted at once: nothing was unmounted.
        timers.clear(unwindTimer);
        unwindTimer = null;
        return;
      }
      if (started) return;
      started = true;
      entries = readEntries(history.state);
      activated = userActive;
      const stale = visibleOf(entries).length;
      if (stale > 0) traverse(-stale);
      // The view's guard wish arrives first (child effects run before ours).
      ensureGuard();
      emit();
    },
    /** On unmount: no entry of a closed module stays behind. */
    stop() {
      unwindTimer = timers.set(() => {
        unwindTimer = null;
        started = false;
        timers.clear(waitTimer);
        const depth = entries.length;
        entries = [];
        waiting = false;
        queue = [];
        prompt = false;
        guardWanted = false;
        activated = false;
        if (depth > 0) history.go(-depth);
      }, 0);
    },
    land,
    /** Opens a screen on top. Already open: back to it, never a duplicate. */
    open(screen: string) {
      if (!isScreenId(screen)) return;
      run(() => {
        const index = entries.indexOf(screen);
        if (index >= 0) {
          if (index < entries.length - 1) traverse(index + 1 - entries.length);
          return;
        }
        if (entries.length < MAX_ENTRIES) push([...entries, screen]);
      });
    },
    /** Tabs of the open screen: replaces its entry, adds none. */
    switchTo(screen: string) {
      if (!isScreenId(screen)) return;
      run(() => {
        const top = entries.length - 1;
        if (top < 0 || entries[top] === GUARD || entries[top] === screen) return;
        const next = [...entries.slice(0, top), screen];
        history.replaceState(stateWith(next), "");
        entries = next;
      });
    },
    /** One screen back. A second tap while that back is on its way is ignored. */
    back() {
      if (waiting) return;
      run(() => {
        const top = entries.length - 1;
        if (top >= 0 && entries[top] !== GUARD) traverse(-1);
      });
    },
    /** Closes `screen` (or its page) and every screen above it. */
    close(screen: string) {
      run(() => {
        const index = entries.findIndex((entry) => isScreen(entry, screen));
        if (index >= 0 && entries[index] !== GUARD) traverse(index - entries.length);
      });
    },
    /** Back to the map in one step (×, Escape, backdrop, finished actions). */
    closeAll() {
      run(() => {
        const open = visibleOf(entries).length;
        if (open > 0) traverse(-open);
      });
    },
    setExitGuard(on: boolean) {
      run(() => {
        guardWanted = on;
        if (!on) prompt = false;
        ensureGuard();
      });
    },
    /** A tap (click, capture phase): the next entry will not be skipped. */
    noteActivation() {
      activated = true;
      leaving = false;
    },
    /** After the tap's own handlers (click, bubble phase): guard if the tap opened nothing. */
    afterActivation() {
      run(ensureGuard);
    },
    /** Exit prompt: stay in OmniDrop (the guard comes back). */
    stay() {
      run(() => {
        prompt = false;
        ensureGuard();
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
