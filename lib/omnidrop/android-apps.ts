/**
 * The three Android apps (rider-companion, one Gradle flavor each): the same web
 * app, each one fixed on its module. They add "OmniDropRole/<module>" to the user
 * agent. It only orders the screen: the server decides every access as always.
 */
export type AppRole = "customer" | "merchant" | "rider";

export const APPS_VERSION = "1.4.1";
/** Customer alone moved on: Pi Browser brings it back after paying. */
export const CUSTOMER_VERSION = "1.4.2";
/** SHA-256 of omnidrop-cliente.apk of that version, shown beside its download. */
export const CUSTOMER_APK_SHA256 = "738d140eeb8b0d11db536fcc73113cfc3fd230ed5c7c02726d56b5d8830f7404";
const RELEASES = "https://github.com/zoppilautaro-debug/omnidrop/releases/download";
const RELEASE = `${RELEASES}/v${APPS_VERSION}`;

/** The names are the brand: the same in every language. The file names never change. */
export const ANDROID_APPS: Record<AppRole, { name: string; url: string }> = {
  customer: { name: "OmniDrop", url: `${RELEASES}/v${CUSTOMER_VERSION}/omnidrop-cliente.apk` },
  merchant: { name: "OmniStore", url: `${RELEASE}/omnidrop-comercios.apk` },
  // Keeps the file name of every version before: old links go on working.
  rider: { name: "OmniRider", url: `${RELEASE}/omnidrop-pi-rider.apk` },
};

/** The module an app is fixed on; null in a browser, Pi Browser and the app up to v1.3.1. */
export function appRoleOf(userAgent: string): AppRole | null {
  return (/\bOmniDropAndroid\/\S+ OmniDropRole\/(customer|merchant|rider)\b/.exec(userAgent)?.[1] as AppRole | undefined) ?? null;
}
