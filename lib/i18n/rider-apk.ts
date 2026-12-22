const target = { code: 6, name: "1.2.3" };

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

const messages = {
  en: { download: "Download app", update: "Update app", current: "App up to date", busy: "Downloading…" },
  es: { download: "Descargar app", update: "Actualizar app", current: "App actualizada", busy: "Descargando…" },
};

export function riderApkLabel(language: "es" | "en", action: ReturnType<typeof riderApkAction>, busy: boolean) {
  const labels = messages[language];
  return busy && action !== "current" ? labels.busy : `${labels[action]} · OmniDrop GPS (v${target.name})`;
}
