/**
 * The three Android apps (rider-companion, one Gradle flavor each): the same web
 * app, each one fixed on its module. They add "OmniDropRole/<module>" to the user
 * agent. It only orders the screen: the server decides every access as always.
 */
export type AppRole = "customer" | "merchant" | "rider";

/** The versionCode of that release, the same in the three apps: an older one is asked to update (native-app.ts). */
export const RELEASE_CODE = 18;
/** One GitHub release ("latest") holds the three files; each app keeps its own version. */
export const RELEASE_TAG = "v1.5.4";
const RELEASE = `https://github.com/zoppilautaro-debug/omnidrop/releases/download/${RELEASE_TAG}`;

/** The names are the brand: the same in every language. The file names never change. */
export const ANDROID_APPS: Record<AppRole, { name: string; version: string; url: string; sha256: string }> = {
  customer: {
    name: "OmniDrop",
    version: "1.5.4",
    url: `${RELEASE}/omnidrop-cliente.apk`,
    sha256: "524fe8e35ce7d4272b41c676f0225a93bcf6f2ceb9acb4b02b2fc3dce4bfb18a",
  },
  merchant: {
    name: "OmniStore",
    version: "1.5.4",
    url: `${RELEASE}/omnidrop-comercios.apk`,
    sha256: "e4534d238a0c1f0b1521d753d851a008bc5143f6ef601b1c40e601fae7a52191",
  },
  // Keeps the file name of every version before: old links go on working.
  rider: {
    name: "OmniRider",
    version: "1.5.4",
    url: `${RELEASE}/omnidrop-pi-rider.apk`,
    sha256: "039ad0631306879a86fdd6c3a1caaee2c421cbceb4f25f17fc6b66ce7ebcd404",
  },
};

/** The module an app is fixed on; null in a browser, Pi Browser and the app up to v1.3.1. */
export function appRoleOf(userAgent: string): AppRole | null {
  return (/\bOmniDropAndroid\/\S+ OmniDropRole\/(customer|merchant|rider)\b/.exec(userAgent)?.[1] as AppRole | undefined) ?? null;
}
