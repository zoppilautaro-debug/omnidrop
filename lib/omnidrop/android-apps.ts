/**
 * The three Android apps (rider-companion, one Gradle flavor each): the same web
 * app, each one fixed on its module. They add "OmniDropRole/<module>" to the user
 * agent. It only orders the screen: the server decides every access as always.
 */
export type AppRole = "customer" | "merchant" | "rider";

/** One GitHub release ("latest") holds the three files; each app keeps its own version. */
export const RELEASE_TAG = "v1.5.0";
const RELEASE = `https://github.com/zoppilautaro-debug/omnidrop/releases/download/${RELEASE_TAG}`;

/** The names are the brand: the same in every language. The file names never change. */
export const ANDROID_APPS: Record<AppRole, { name: string; version: string; url: string; sha256: string }> = {
  customer: {
    name: "OmniDrop",
    version: "1.5.0",
    url: `${RELEASE}/omnidrop-cliente.apk`,
    sha256: "c0c2e4de2455c11053f548a44b9aef8ede90e0ade7164b9832c3f4406050075e",
  },
  merchant: {
    name: "OmniStore",
    version: "1.5.0",
    url: `${RELEASE}/omnidrop-comercios.apk`,
    sha256: "6dee82b03751367a077646129755181fa01b6cc1befcd55581ada4b6f72ae65d",
  },
  // Keeps the file name of every version before: old links go on working.
  rider: {
    name: "OmniRider",
    version: "1.5.0",
    url: `${RELEASE}/omnidrop-pi-rider.apk`,
    sha256: "067b8b63c8f50407fce7f22dbacf4e05a4a12fb355d7f8b29f6027ad73cd3545",
  },
};

/** The module an app is fixed on; null in a browser, Pi Browser and the app up to v1.3.1. */
export function appRoleOf(userAgent: string): AppRole | null {
  return (/\bOmniDropAndroid\/\S+ OmniDropRole\/(customer|merchant|rider)\b/.exec(userAgent)?.[1] as AppRole | undefined) ?? null;
}
