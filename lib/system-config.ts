export const PI_NETWORK_CONFIG = {
  SDK_URL: "https://sdk.minepi.com/pi-sdk.js",
  SDK_LITE_URL: "https://pi-apps.github.io/pi-sdk-lite/build/production/sdklite.js",
  BACKEND_URL: "https://backend.appstudio-u7cm9zhmha0ruwv8.piappengine.com",
  /**
   * Pi SDK sandbox (Bloque 6A): only when NEXT_PUBLIC_PI_SANDBOX is exactly
   * "true" (desktop-browser testing). Default false, which is what an app
   * registered on Testnet in the Developer Portal uses inside Pi Browser.
   */
  SANDBOX: process.env.NEXT_PUBLIC_PI_SANDBOX === "true",
} as const;

// ---------------------------------------------------------------------------
// Execution environment (Bloque 6A)
// ---------------------------------------------------------------------------

/**
 * Where this build runs, from NEXT_PUBLIC_OMNIDROP_ENV (set per deploy):
 * - "demo_local": local demo (default when the variable is missing).
 * - "pi_testnet": deployed over HTTPS, registered on Pi Testnet.
 * - "pi_mainnet": exploration only. People sign in with Pi and look around;
 *   orders and payments are BLOCKED (R6) here and on the server.
 * It does not replace previewMode (the browser demo inside a build).
 */
export type OmnidropEnv = "demo_local" | "pi_testnet" | "pi_mainnet";

const RAW_OMNIDROP_ENV = process.env.NEXT_PUBLIC_OMNIDROP_ENV;

export const OMNIDROP_ENV: OmnidropEnv =
  RAW_OMNIDROP_ENV === "pi_testnet" || RAW_OMNIDROP_ENV === "pi_mainnet"
    ? RAW_OMNIDROP_ENV
    : "demo_local";

export function isDemoLocalEnv(): boolean {
  return OMNIDROP_ENV === "demo_local";
}

export function isTestnetEnv(): boolean {
  return OMNIDROP_ENV === "pi_testnet";
}

/** True when the build asks for Mainnet: every order and payment flow must refuse to run (R6). */
export function isMainnetBlocked(): boolean {
  return OMNIDROP_ENV === "pi_mainnet";
}

/**
 * Bloque 6A-fix2: every environment (Mainnet too, to explore the app) logs in
 * with the app's own verified session (/api/session). The Pi App Studio backend
 * (lib/pi.ts login and user state, SDKLite) is then never called: it only knows
 * apps hosted by App Studio and answered 404 on Vercel. The store follows the
 * same rule and keeps its data on the device.
 */
export function usesOwnPiLogin(): boolean {
  return true;
}

/** The Testnet pilot, where Test-Pi payments work. */
export const PILOT_URL = "https://omnidrop-git-testnet-taro-36e3.vercel.app";

/** The public address of the app in PiNet: the one to share. */
export const PINET_URL = "https://omnidrop9610.pinet.com";

/** Short label for the visible environment badge. */
export function omnidropEnvLabel(language: "es" | "en"): string {
  if (OMNIDROP_ENV === "pi_testnet") return "Pi Testnet";
  if (OMNIDROP_ENV === "pi_mainnet") return language === "es" ? "Mainnet bloqueado" : "Mainnet blocked";
  return "Demo Local";
}
