/**
 * The three Android apps (rider-companion, one Gradle flavor each): the same web
 * app, each one fixed on its module. They add "OmniDropRole/<module>" to the user
 * agent. It only orders the screen: the server decides every access as always.
 */
export type AppRole = "customer" | "merchant" | "rider";

/** One GitHub release ("latest") holds the three files; each app keeps its own version. */
export const RELEASE_TAG = "v1.4.2";
const RELEASE = `https://github.com/zoppilautaro-debug/omnidrop/releases/download/${RELEASE_TAG}`;

/** The names are the brand: the same in every language. The file names never change. */
export const ANDROID_APPS: Record<AppRole, { name: string; version: string; url: string; sha256: string }> = {
  customer: {
    name: "OmniDrop",
    version: "1.4.2",
    url: `${RELEASE}/omnidrop-cliente.apk`,
    sha256: "738d140eeb8b0d11db536fcc73113cfc3fd230ed5c7c02726d56b5d8830f7404",
  },
  merchant: {
    name: "OmniStore",
    version: "1.4.1",
    url: `${RELEASE}/omnidrop-comercios.apk`,
    sha256: "4ace2681e8f6a975aee5ab1fcb5bc74b1f9d6dabc591d3932cf476136a114500",
  },
  // Keeps the file name of every version before: old links go on working.
  rider: {
    name: "OmniRider",
    version: "1.4.1",
    url: `${RELEASE}/omnidrop-pi-rider.apk`,
    sha256: "5a60997891a47c9792bd6f4eaaf8bf25be1f3d375bafc4a33d5073a230a98293",
  },
};

/** The module an app is fixed on; null in a browser, Pi Browser and the app up to v1.3.1. */
export function appRoleOf(userAgent: string): AppRole | null {
  return (/\bOmniDropAndroid\/\S+ OmniDropRole\/(customer|merchant|rider)\b/.exec(userAgent)?.[1] as AppRole | undefined) ?? null;
}
