/** The published APK. A test compares it with rider-companion (version and SHA-256 of the file). */
export const target = {
  code: 10,
  name: "1.3.1",
  sha256: "8b2be48147a43e5516885c7d01a6e8b96202e3d648be6cd389e91ba9b3f11fd3",
};

export const COMPANION_APK_URL =
  "https://github.com/zoppilautaro-debug/omnidrop/releases/latest/download/omnidrop-pi-rider.apk";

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
    : `${t(`rider.apk.${action}`)} · OmniDrop GPS (v${target.name})`;
}
