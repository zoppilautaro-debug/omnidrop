import { useEffect, useSyncExternalStore } from "react";

/**
 * The logo screen stays over everything while the Android app signs in, and while
 * Pi Browser opens what the app sent, until the final screen is there. The script
 * of app/layout.tsx sets the mark before the first paint; the final screen removes it.
 */
const HOLD = "data-brand-hold";
const RELEASED = "omnidrop:brand-released";

export const isBrandHeld = () => typeof document !== "undefined" && document.documentElement.hasAttribute(HOLD);

export function onBrandReleased(listener: () => void): () => void {
  window.addEventListener(RELEASED, listener);
  return () => window.removeEventListener(RELEASED, listener);
}

export function releaseBrand(): void {
  if (!isBrandHeld()) return;
  document.documentElement.removeAttribute(HOLD);
  window.dispatchEvent(new Event(RELEASED));
}

export const useBrandHeld = () => useSyncExternalStore(onBrandReleased, isBrandHeld, () => false);

/** For the screen a person should see first: `ready` once it is really there. */
export function useBrandReady(ready: boolean): void {
  useEffect(() => {
    if (ready) releaseBrand();
  }, [ready]);
}
