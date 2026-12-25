import { useSyncExternalStore } from "react";
import { PILOT_URL } from "@/lib/system-config";
import { appRoleOf, type AppRole } from "@/lib/omnidrop/android-apps";

/**
 * OmniDrop for Android (rider-companion, OmniDropWebActivity): the same web app
 * in a WebView. There is no Pi SDK there and no JavaScript bridge: the page
 * knows it by the user agent, and asks for native actions with these links.
 * It only changes what is shown; it never grants access to anything.
 */
export function isNativeApp(): boolean {
  return typeof navigator !== "undefined" && /\bOmniDropAndroid\//.test(navigator.userAgent);
}

const subscribeNone = () => () => undefined;

/** For what the server also renders (the first screen): false until the page is live. */
export function useNativeApp(): boolean {
  return useSyncExternalStore(subscribeNone, isNativeApp, () => false);
}

/** The module this Android app is fixed on, or null: then the role tabs work as always. */
export function nativeRole(): AppRole | null {
  return typeof navigator === "undefined" ? null : appRoleOf(navigator.userAgent);
}

export function useNativeRole(): AppRole | null {
  return useSyncExternalStore(subscribeNone, nativeRole, () => null);
}

/**
 * Where to keep what must survive while someone works: the phone in the app (Android
 * may drop the page at any moment), this tab in a browser. Null when it is blocked.
 */
export function workStorage(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return isNativeApp() ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

/** The phone's own GPS screen: link, permissions and shift. */
export const NATIVE_GPS = "omnidrop-rider://start";
/** Sends the app to the background, as it is. */
export const NATIVE_BACKGROUND = "omnidrop-rider://background";

/** A page of the pilot, opened in Pi Browser. */
export function piBrowserLink(path = "/"): string {
  return PILOT_URL.replace("https:", "pi:") + path;
}
