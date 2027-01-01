"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  createNavigationStack,
  isScreen,
  type HoldMode,
  type NavSnapshot,
  type NavigationStack,
} from "@/lib/omnidrop/navigation-stack";
import { isNativeApp, NATIVE_BACKGROUND } from "@/lib/omnidrop/native-app";

/**
 * NAV-1: the navigation stack of the open module (Rider, Customer, Merchant),
 * kept in the browser history by lib/omnidrop/navigation-stack.ts. Going back
 * only changes which screen is visible: it never ends, pauses or changes a
 * shift, a delivery or an order.
 */
export interface OmniNavigation {
  /** Open screens, oldest first ("menu", "menu/profile"). The map is not listed. */
  screens: readonly string[];
  top: string | null;
  /** The open screen has a previous screen in its flow (the back button shows). */
  canGoBack: boolean;
  /** Android Back on the root while a shift, delivery or order is active. */
  exitPrompt: boolean;
  /** Someone tried to leave a screen that is paying ("block") or has unsaved changes ("ask"). */
  holdPrompt: HoldMode | null;
  /** A header back button is on screen (the bottom one then stays hidden). */
  headerBackVisible: boolean;
  open(screen: string): void;
  /** Bottom bar: only `screen` over the root, or the root itself (null). */
  reset(screen: string | null): void;
  switchTo(screen: string): void;
  close(screen: string): void;
  closeAll(): void;
  back(): void;
  setExitGuard(on: boolean): void;
  stay(): void;
  leave(): void;
  setHold(screen: string, mode: HoldMode | null): void;
  keep(): void;
  discard(): void;
  trackHeaderBack(delta: 1 | -1): void;
}

const EMPTY: NavSnapshot = { screens: [], exitPrompt: false, holdPrompt: null };
const emptySnapshot = () => EMPTY;
const subscribeNone = () => () => undefined;
const noop = () => undefined;

const NavigationContext = createContext<OmniNavigation>({
  screens: [],
  top: null,
  canGoBack: false,
  exitPrompt: false,
  holdPrompt: null,
  headerBackVisible: false,
  open: noop,
  reset: noop,
  switchTo: noop,
  close: noop,
  closeAll: noop,
  back: noop,
  setExitGuard: noop,
  stay: noop,
  leave: noop,
  setHold: noop,
  keep: noop,
  discard: noop,
  trackHeaderBack: noop,
});

const browserTimers = {
  set: (callback: () => void, ms: number) => window.setTimeout(callback, ms),
  clear: (handle: unknown) => window.clearTimeout(handle as number),
};

/** One stack per tab, so a role switch hands the history over instead of unwinding it twice. */
let tabStack: NavigationStack | null = null;
function getTabStack(): NavigationStack | null {
  if (tabStack === null && typeof window !== "undefined") {
    tabStack = createNavigationStack(window.history, browserTimers);
  }
  return tabStack;
}

/**
 * Back of OmniDrop for Android: true when the page used it. The open screen
 * goes first; then a dialog that keeps no screen (Admin), as with Escape.
 * One over every screen (data-back-first: AlertSetup) goes before both.
 */
export function handleDeviceBack(): boolean {
  if (!document.querySelector('[data-back-first][data-state="open"]') && getTabStack()?.deviceBack()) return true;
  if (!document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]')) return false;
  const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  (document.activeElement ?? document.body).dispatchEvent(escape);
  return escape.defaultPrevented;
}

/** "Leave" in the exit question. The Android app goes to the background; the question is ready for next time. */
function leaveApp(stack: NavigationStack) {
  if (!isNativeApp()) return stack.leave();
  stack.stay();
  window.location.href = NATIVE_BACKGROUND;
}

function useSnapshot(stack: NavigationStack | null): NavSnapshot {
  return useSyncExternalStore(
    stack ? stack.subscribe : subscribeNone,
    stack ? stack.getSnapshot : emptySnapshot,
    emptySnapshot,
  );
}

/**
 * `module` names the view. `backFromRoot`: the back button also shows on the
 * first screen over the root (Customer and Merchant pages), unlike over the
 * Rider map.
 */
export function OmniNavigationProvider({
  module,
  backFromRoot = false,
  children,
}: {
  module: string;
  backFromRoot?: boolean;
  children: ReactNode;
}) {
  const stack = getTabStack();
  const current = useSnapshot(stack);
  // Role switch: the previous module's screens are never drawn as this one's.
  const snapshot = stack?.getModule() === module ? current : EMPTY;
  const [headerButtons, setHeaderButtons] = useState(0);
  const trackHeaderBack = useCallback(
    (delta: 1 | -1) => setHeaderButtons((count) => Math.max(0, count + delta)),
    [],
  );

  useEffect(() => {
    if (!stack) return;
    const onPopState = (event: PopStateEvent) => stack.land(event.state);
    const onTap = () => stack.noteActivation();
    const afterTap = () => stack.afterActivation();
    window.addEventListener("popstate", onPopState);
    // Capture runs before the app's handlers and bubble after them.
    window.addEventListener("click", onTap, true);
    window.addEventListener("click", afterTap);
    const activation = (navigator as Navigator & { userActivation?: { isActive: boolean } })
      .userActivation;
    stack.start(activation?.isActive === true, module);
    return () => {
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("click", onTap, true);
      window.removeEventListener("click", afterTap);
      stack.stop();
    };
  }, [stack, module]);

  // The header's menus float over the open page: they never change which one it is.
  const screens = useMemo(
    () => snapshot.screens.filter((screen) => !isScreen(screen, "header")),
    [snapshot],
  );
  const value = useMemo<OmniNavigation>(
    () => ({
      screens,
      top: screens[screens.length - 1] ?? null,
      canGoBack: screens.length > (backFromRoot ? 0 : 1),
      exitPrompt: snapshot.exitPrompt,
      holdPrompt: snapshot.holdPrompt,
      headerBackVisible: headerButtons > 0,
      open: stack ? stack.open : noop,
      reset: stack ? stack.reset : noop,
      switchTo: stack ? stack.switchTo : noop,
      close: stack ? stack.close : noop,
      closeAll: stack ? stack.closeAll : noop,
      back: stack ? stack.back : noop,
      setExitGuard: stack ? stack.setExitGuard : noop,
      stay: stack ? stack.stay : noop,
      leave: stack ? () => leaveApp(stack) : noop,
      setHold: stack ? stack.setHold : noop,
      keep: stack ? stack.keep : noop,
      discard: stack ? stack.discard : noop,
      trackHeaderBack,
    }),
    [screens, snapshot, headerButtons, stack, backFromRoot, trackHeaderBack],
  );

  return <NavigationContext.Provider value={value}>{children}</NavigationContext.Provider>;
}

export function useOmniNavigation(): OmniNavigation {
  return useContext(NavigationContext);
}

/**
 * A menu or dialog that also lives outside the views (the header, the language
 * list): one more screen of the running view, so Back closes it first. With no
 * `id`, or in Admin and /admin (no view keeps its screens), plain state.
 */
export function useNavigationWindow(id?: string): [boolean, (open: boolean) => void] {
  const stack = getTabStack();
  const { screens } = useSnapshot(stack);
  const [local, setLocal] = useState(false);
  const open = id && stack?.isRunning() ? isScreen(screens[screens.length - 1], id) : local;
  const setOpen = (value: boolean) => {
    if (!id || !stack?.isRunning()) setLocal(value);
    else if (value) stack.open(id);
    else stack.close(id);
  };
  return [open, setOpen];
}

/**
 * A sheet's place in the stack: open when its screen is on top, and the
 * deepest screen under `id` ("menu/profile" for "menu"). The last one is
 * kept while the sheet slides out, so a closing sheet never switches page.
 */
export function useScreen(id: string): { open: boolean; screen: string } {
  const { screens, top } = useOmniNavigation();
  let current: string | null = null;
  for (let index = screens.length - 1; index >= 0 && current === null; index -= 1) {
    if (isScreen(screens[index], id)) current = screens[index];
  }
  const last = useRef(id);
  if (current !== null) last.current = current;
  return { open: isScreen(top, id), screen: current ?? last.current };
}

/**
 * Scroll of full pages (Customer, Merchant): a page opens at its top, and
 * going back returns to where the previous page was. `pages` are the open
 * pages, oldest first, without the sheets and dialogs over them.
 */
export function usePageScroll(pages: readonly string[]) {
  const positions = useRef<number[]>([]);
  const shown = useRef({ depth: 0, key: "" });
  const depth = pages.length;
  const key = pages.join(" ");

  useEffect(() => {
    // The app restores the scroll itself, after the page is drawn.
    const previous = window.history.scrollRestoration;
    window.history.scrollRestoration = "manual";
    const onScroll = () => {
      positions.current[shown.current.depth] = window.scrollY;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.history.scrollRestoration = previous;
    };
  }, []);

  useLayoutEffect(() => {
    const before = shown.current;
    if (before.key === key) return;
    shown.current = { depth, key };
    window.scrollTo(0, depth < before.depth ? positions.current[depth] ?? 0 : 0);
  }, [depth, key]);
}
