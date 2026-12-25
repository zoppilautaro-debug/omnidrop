/**
 * The three Android apps (rider-companion, one Gradle flavor each): the same web
 * app, each one fixed on its module. They add "OmniDropRole/<module>" to the user
 * agent. It only orders the screen: the server decides every access as always.
 */
export type AppRole = "customer" | "merchant" | "rider";

export const APPS_VERSION = "1.4.1";
/** SHA-256 of omnidrop-cliente.apk of that version, shown beside its download. */
export const CUSTOMER_APK_SHA256 = "ad871b89b29bbbb3ac2bf7478b656be110543479f177e84b3944bdeee08fc888";
const RELEASE = `https://github.com/zoppilautaro-debug/omnidrop/releases/download/v${APPS_VERSION}`;

/** The names are the brand: the same in every language. The file names never change. */
export const ANDROID_APPS: Record<AppRole, { name: string; url: string }> = {
  customer: { name: "OmniDrop", url: `${RELEASE}/omnidrop-cliente.apk` },
  merchant: { name: "OmniStore", url: `${RELEASE}/omnidrop-comercios.apk` },
  // Keeps the file name of every version before: old links go on working.
  rider: { name: "OmniRider", url: `${RELEASE}/omnidrop-pi-rider.apk` },
};

/** The module an app is fixed on; null in a browser, Pi Browser and the app up to v1.3.1. */
export function appRoleOf(userAgent: string): AppRole | null {
  return (/\bOmniDropAndroid\/\S+ OmniDropRole\/(customer|merchant|rider)\b/.exec(userAgent)?.[1] as AppRole | undefined) ?? null;
}
