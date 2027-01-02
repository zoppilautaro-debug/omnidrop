/**
 * The three Android apps (rider-companion, one Gradle flavor each): the same web
 * app, each one fixed on its module. They add "OmniDropRole/<module>" to the user
 * agent. It only orders the screen: the server decides every access as always.
 */
export type AppRole = "customer" | "merchant" | "rider";

/** The versionCode of that release, the same in the three apps: an older one is asked to update (native-app.ts). */
export const RELEASE_CODE = 17;
/** One GitHub release ("latest") holds the three files; each app keeps its own version. */
export const RELEASE_TAG = "v1.5.3";
const RELEASE = `https://github.com/zoppilautaro-debug/omnidrop/releases/download/${RELEASE_TAG}`;

/** The names are the brand: the same in every language. The file names never change. */
export const ANDROID_APPS: Record<AppRole, { name: string; version: string; url: string; sha256: string }> = {
  customer: {
    name: "OmniDrop",
    version: "1.5.3",
    url: `${RELEASE}/omnidrop-cliente.apk`,
    sha256: "5d2003cd430d43a8b8343ee79e198ddab7494966c8c85f51bda131b300b33539",
  },
  merchant: {
    name: "OmniStore",
    version: "1.5.3",
    url: `${RELEASE}/omnidrop-comercios.apk`,
    sha256: "889382c78ce57a6f35abb8cb3f76dada1f9ccee84959a1e59fd580193d8f149e",
  },
  // Keeps the file name of every version before: old links go on working.
  rider: {
    name: "OmniRider",
    version: "1.5.3",
    url: `${RELEASE}/omnidrop-pi-rider.apk`,
    sha256: "8cb3b0ec5f23989189305be08834d427e0961de5170e882b4bf5cd1f2ed41286",
  },
};

/** The module an app is fixed on; null in a browser, Pi Browser and the app up to v1.3.1. */
export function appRoleOf(userAgent: string): AppRole | null {
  return (/\bOmniDropAndroid\/\S+ OmniDropRole\/(customer|merchant|rider)\b/.exec(userAgent)?.[1] as AppRole | undefined) ?? null;
}
