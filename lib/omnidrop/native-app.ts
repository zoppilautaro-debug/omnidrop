import { useSyncExternalStore } from "react";
import { PILOT_URL } from "@/lib/system-config";
import { appRoleOf, RELEASE_CODE, type AppRole } from "@/lib/omnidrop/android-apps";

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

/** Pi Browser: the only one that signs in by itself. */
export const inPiBrowser = () => typeof navigator !== "undefined" && /PiBrowser/i.test(navigator.userAgent);

/** The version in the user agent ("1.4.2"), or null in a browser. */
export function nativeVersion(): string | null {
  return typeof navigator === "undefined" ? null : (/\bOmniDropAndroid\/([\d.]+)/.exec(navigator.userAgent)?.[1] ?? null);
}

function atLeast(version: string | null | undefined, wanted: number): boolean {
  const [major = 0, minor = 0, patch = 0] = (version ?? "").split(".").map(Number);
  return major * 1e6 + minor * 1e3 + patch >= wanted;
}

/** From Pi Browser: brings OmniDrop (Customer, v1.4.2) to the front, as it was. It carries nothing. */
export const NATIVE_RETURN = "omnidrop://return";
export const canReturnToApp = (version: string | undefined) => atLeast(version, 1_004_002);

/** v1.5.0: the app opens Pi Browser with its code, and takes back the key of the yes. */
export const linksInOneTap = () => nativeRole() !== null && atLeast(nativeVersion(), 1_005_000);
/** v1.5.1: the phone itself rings, also locked (lib/omnidrop/native-alerts.ts). */
export const hasNativeAlerts = () => atLeast(nativeVersion(), 1_005_001);
/** v1.5.2: it also rings for what the page tells it that waits. */
export const ringsFromPage = () => atLeast(nativeVersion(), 1_005_002);
/** v1.5.3: OmniRider also hears the orders without its GPS linked, and the three apps say whether they are really listening. */
export const hearsByItself = () => atLeast(nativeVersion(), 1_005_003);
/** v1.5.3: the versionCode of this app, as the phone has it. The ones before do not say it, so they are older. */
const nativeCode = () => Number(/\bOmniDropCode\/(\d+)/.exec(navigator.userAgent)?.[1] ?? 0);
/** One of the three apps, older than the published one. */
export const needsUpdate = () => nativeRole() !== null && nativeCode() < RELEASE_CODE;
/** Before v1.5.3: it may stay silent with the phone locked, so nobody starts to work with it. */
export const mayStaySilent = () => nativeRole() !== null && nativeCode() < 17;
/** v1.5.4: the app brings its new version and installs it, without leaving it (AppUpdater). */
export const updatesItself = () => nativeCode() >= 18;
export const NATIVE_UPDATE = "omnidrop-update://install";
/** From Pi Browser to the app that asked, each one with its own scheme (as in its manifest). */
const APP_SCHEME: Record<AppRole, string> = { customer: "omnidrop", merchant: "omnidrop-store", rider: "omnidrop-rider" };
export const linkedAddress = (app: AppRole, key: string) => `${APP_SCHEME[app]}://linked?k=${key}`;

/** Opens an app from a hidden iframe: if nothing opens the link, this page stays (as with the Rider shift). */
export function openApp(address: string): void {
  try {
    const frame = document.createElement("iframe");
    frame.style.display = "none";
    frame.src = address;
    document.body.appendChild(frame);
    window.setTimeout(() => frame.remove(), 2_000);
  } catch {
    // Blocked: the button stays.
  }
}

/** Pi Browser on Android keeps an .apk to itself and never opens its installer: the phone's browser has to download it. */
export const needsSystemBrowser = () => inPiBrowser() && /Android/i.test(navigator.userAgent);

/**
 * Opens an address out of Pi Browser, in the browser of the phone. First Pi's own way (its SDK), which PiNet does not
 * have; then Android's, to Chrome, and Chrome's own scheme. False: this page is still in front, nothing took it.
 */
export async function openInSystemBrowser(url: string): Promise<boolean> {
  let left = false;
  const onLeave = () => { left = true; };
  window.addEventListener("blur", onLeave);
  document.addEventListener("visibilitychange", onLeave);
  const hasLeft = async (ms: number) => {
    for (let waited = 0; !left && waited < ms; waited += 100) await new Promise((done) => window.setTimeout(done, 100));
    return left;
  };
  try {
    const pi = (window as { Pi?: { openUrlInSystemBrowser?: (url: string) => Promise<void> } }).Pi;
    if (pi?.openUrlInSystemBrowser) {
      let answer: boolean | undefined;
      // In an async function: the SDK also throws when it was never started, as in the demo.
      void (async () => pi.openUrlInSystemBrowser?.(url))().then(() => { answer = true; }, () => { answer = false; });
      for (let waited = 0; answer === undefined && !left && waited < 3_000; waited += 100) await hasLeft(100);
      if (answer || left) return true;
    }
    openApp(`${url.replace(/^https?:/, "intent:")}#Intent;scheme=https;package=com.android.chrome;end`);
    if (await hasLeft(1_500)) return true;
    openApp(`googlechrome://navigate?url=${encodeURIComponent(url)}`);
    return await hasLeft(2_000);
  } finally {
    window.removeEventListener("blur", onLeave);
    document.removeEventListener("visibilitychange", onLeave);
  }
}

/** In the address of Pi Browser: it comes from the app to pay ("/?handoff=1"). */
export const HANDOFF_PARAM = "handoff";

/** A page of the pilot, opened in Pi Browser. */
export function piBrowserLink(path = "/"): string {
  return PILOT_URL.replace("https:", "pi:") + path;
}
