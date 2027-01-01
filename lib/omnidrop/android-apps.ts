/**
 * The three Android apps (rider-companion, one Gradle flavor each): the same web
 * app, each one fixed on its module. They add "OmniDropRole/<module>" to the user
 * agent. It only orders the screen: the server decides every access as always.
 */
export type AppRole = "customer" | "merchant" | "rider";

/** One GitHub release ("latest") holds the three files; each app keeps its own version. */
export const RELEASE_TAG = "v1.5.1";
const RELEASE = `https://github.com/zoppilautaro-debug/omnidrop/releases/download/${RELEASE_TAG}`;

/** The names are the brand: the same in every language. The file names never change. */
export const ANDROID_APPS: Record<AppRole, { name: string; version: string; url: string; sha256: string }> = {
  customer: {
    name: "OmniDrop",
    version: "1.5.1",
    url: `${RELEASE}/omnidrop-cliente.apk`,
    sha256: "b70334b93ea6581eaf267dbb5dd1c4f1bb79cfeb83587fe467a28c36c8e65e5d",
  },
  merchant: {
    name: "OmniStore",
    version: "1.5.1",
    url: `${RELEASE}/omnidrop-comercios.apk`,
    sha256: "781589c6aab3003eb1f4b0cd35d77c58e7fcadedecb8fe779906c994705efef5",
  },
  // Keeps the file name of every version before: old links go on working.
  rider: {
    name: "OmniRider",
    version: "1.5.1",
    url: `${RELEASE}/omnidrop-pi-rider.apk`,
    sha256: "569c1ec3eaa1c70a15379919f191826b04256df2d1abdd6777ed25dd7f83f782",
  },
};

/** The module an app is fixed on; null in a browser, Pi Browser and the app up to v1.3.1. */
export function appRoleOf(userAgent: string): AppRole | null {
  return (/\bOmniDropAndroid\/\S+ OmniDropRole\/(customer|merchant|rider)\b/.exec(userAgent)?.[1] as AppRole | undefined) ?? null;
}
