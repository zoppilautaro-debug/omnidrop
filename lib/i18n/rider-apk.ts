import { ANDROID_APPS } from "@/lib/omnidrop/android-apps";

/**
 * The approved Rider APK ("latest" in GitHub): from this version on, a linked phone is up to date.
 * A test compares it with rider-companion/dist (version and SHA-256 of the file).
 */
export const target = { code: 12, name: ANDROID_APPS.rider.version, sha256: ANDROID_APPS.rider.sha256 };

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
  t: (key: string) => string,
  action: ReturnType<typeof riderApkAction>,
  busy: boolean,
) {
  return busy && action !== "current"
    ? t("rider.apk.busy")
    : `${t(`rider.apk.${action}`)} · ${ANDROID_APPS.rider.name}`;
}
