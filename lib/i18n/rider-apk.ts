import { ANDROID_APPS, RELEASE_CODE } from "@/lib/omnidrop/android-apps";

/**
 * The approved Rider APK ("latest" in GitHub): from this version on, a linked phone is up to date.
 * A test compares it with rider-companion/dist (version and SHA-256 of the file).
 */
export const target = { code: RELEASE_CODE, name: ANDROID_APPS.rider.version, sha256: ANDROID_APPS.rider.sha256 };

export const COMPANION_APK_URL = ANDROID_APPS.rider.url;

export function riderApkAction(device?: {
  linked?: boolean;
  lastSeenAt?: number | null;
  versionCode?: number;
} | null) {
  if (!device?.linked) return "download";
  // The server only returns a version for this link. A resting phone need not ping.
  if (device.versionCode) return device.versionCode >= target.code ? "current" : "update";
  return device.lastSeenAt ? "update" : "download";
}

export function riderApkLabel(
  t: (key: string, values?: Record<string, string | number>) => string,
  action: ReturnType<typeof riderApkAction>,
  busy: boolean,
) {
  const app = ANDROID_APPS.rider.name;
  if (busy && action !== "current") return t("rider.apk.busy");
  return action === "download" ? t("nativeApp.download", { app }) : `${t(`rider.apk.${action}`)} · ${app}`;
}
