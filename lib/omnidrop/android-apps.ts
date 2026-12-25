/**
 * The three Android apps (rider-companion, one Gradle flavor each): the same web
 * app, each one fixed on its module. They add "OmniDropRole/<module>" to the user
 * agent. It only orders the screen: the server decides every access as always.
 */
export type AppRole = "customer" | "merchant" | "rider";

const RELEASE = "https://github.com/zoppilautaro-debug/omnidrop/releases/download/v1.4.1";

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
