/**
 * The three Android apps (rider-companion, one Gradle flavor each): the same web
 * app, each one fixed on its module. They add "OmniDropRole/<module>" to the user
 * agent. It only orders the screen: the server decides every access as always.
 */
export type AppRole = "customer" | "merchant" | "rider";

/** One GitHub release ("latest") holds the three files; each app keeps its own version. */
export const RELEASE_TAG = "v1.5.2";
const RELEASE = `https://github.com/zoppilautaro-debug/omnidrop/releases/download/${RELEASE_TAG}`;

/** The names are the brand: the same in every language. The file names never change. */
export const ANDROID_APPS: Record<AppRole, { name: string; version: string; url: string; sha256: string }> = {
  customer: {
    name: "OmniDrop",
    version: "1.5.2",
    url: `${RELEASE}/omnidrop-cliente.apk`,
    sha256: "48fc92e6c24f38d141c08350c934bf54eb13f2c87725ba76c16cf3a63f9bc557",
  },
  merchant: {
    name: "OmniStore",
    version: "1.5.2",
    url: `${RELEASE}/omnidrop-comercios.apk`,
    sha256: "944911aa19e2174b12fd762fa32df0a3f8c3ed9db08e3f85ffc918aa6c0bcf0b",
  },
  // Keeps the file name of every version before: old links go on working.
  rider: {
    name: "OmniRider",
    version: "1.5.2",
    url: `${RELEASE}/omnidrop-pi-rider.apk`,
    sha256: "60a3247a441bed3eeea4ebf41469fce5f79f45f312f7bf3531628c999ea24e77",
  },
};

/** The module an app is fixed on; null in a browser, Pi Browser and the app up to v1.3.1. */
export function appRoleOf(userAgent: string): AppRole | null {
  return (/\bOmniDropAndroid\/\S+ OmniDropRole\/(customer|merchant|rider)\b/.exec(userAgent)?.[1] as AppRole | undefined) ?? null;
}
