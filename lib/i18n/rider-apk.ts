const target = { code: 8, name: "1.2.5" };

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
