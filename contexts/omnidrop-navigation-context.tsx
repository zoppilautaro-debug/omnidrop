"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  createNavigationStack,
  isScreen,
  type NavSnapshot,
  type NavigationStack,
} from "@/lib/omnidrop/navigation-stack";

/**
 * NAV-1: one navigation stack per module (Rider first), kept in the browser
 * history by lib/omnidrop/navigation-stack.ts. Going back only changes which
 * screen is visible: it never ends, pauses or changes a shift or a delivery.
 */
export interface OmniNavigation {
  /** Open screens, oldest first ("menu", "menu/profile"). The map is not listed. */
  screens: readonly string[];
  top: string | null;
  /** The open screen has a previous screen in its flow (the back button shows). */
  canGoBack: boolean;
  /** Android Back on the map while a shift or delivery is active. */
  exitPrompt: boolean;
  /** A header back button is on screen (the bottom one then stays hidden). */
  headerBackVisible: boolean;
  open(screen: string): void;
  switchTo(screen: string): void;
  close(screen: string): void;
  closeAll(): void;
  back(): void;
  setExitGuard(on: boolean): void;
  stay(): void;
  leave(): void;
  trackHeaderBack(delta: 1 | -1): void;
}

const EMPTY: NavSnapshot = { screens: [], exitPrompt: false };
const emptySnapshot = () => EMPTY;
const subscribeNone = () => () => undefined;
const noop = () => undefined;

const NavigationContext = createContext<OmniNavigation>({
  screens: [],
  top: null,
  canGoBack: false,
  exitPrompt: false,
  headerBackVisible: false,
  open: noop,
  switchTo: noop,
  close: noop,
  closeAll: noop,
  back: noop,
  setExitGuard: noop,
  stay: noop,
  leave: noop,
  trackHeaderBack: noop,
});

const browserTimers = {
  set: (callback: () => void, ms: number) => window.setTimeout(callback, ms),
  clear: (handle: unknown) => window.clearTimeout(handle as number),
};

export function OmniNavigationProvider({ children }: { children: ReactNode }) {
  const stackRef = useRef<NavigationStack | null>(null);
  if (stackRef.current === null && typeof window !== "undefined") {
    stackRef.current = createNavigationStack(window.history, browserTimers);
  }
  const stack = stackRef.current;
  const snapshot = useSyncExternalStore(
    stack ? stack.subscribe : subscribeNone,
    stack ? stack.getSnapshot : emptySnapshot,
    emptySnapshot,
  );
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
    stack.start(activation?.isActive === true);
    return () => {
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("click", onTap, true);
      window.removeEventListener("click", afterTap);
      stack.stop();
    };
  }, [stack]);

  const value = useMemo<OmniNavigation>(
    () => ({
      screens: snapshot.screens,
      top: snapshot.screens[snapshot.screens.length - 1] ?? null,
      canGoBack: snapshot.screens.length > 1,
      exitPrompt: snapshot.exitPrompt,
      headerBackVisible: headerButtons > 0,
      open: stack ? stack.open : noop,
      switchTo: stack ? stack.switchTo : noop,
      close: stack ? stack.close : noop,
      closeAll: stack ? stack.closeAll : noop,
      back: stack ? stack.back : noop,
      setExitGuard: stack ? stack.setExitGuard : noop,
      stay: stack ? stack.stay : noop,
      leave: stack ? stack.leave : noop,
      trackHeaderBack,
    }),
    [snapshot, headerButtons, stack, trackHeaderBack],
  );

  return <NavigationContext.Provider value={value}>{children}</NavigationContext.Provider>;
}

export function useOmniNavigation(): OmniNavigation {
  return useContext(NavigationContext);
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
