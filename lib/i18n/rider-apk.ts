const target = { code: 5, name: "1.2.2" };

export function riderApkAction(device?: {
  linked?: boolean;
  lastSeenAt?: number | null;
  versionCode?: number;
} | null) {
  if (!device?.linked || !device.lastSeenAt) return "download";
  return (device.versionCode ?? 0) >= target.code ? "current" : "update";
}

const messages = {
  en: { download: "Download app", update: "Update app", current: "App up to date", busy: "Downloading…" },
  es: { download: "Descargar app", update: "Actualizar app", current: "App actualizada", busy: "Descargando…" },
};

export function riderApkLabel(language: "es" | "en", action: ReturnType<typeof riderApkAction>, busy: boolean) {
  const labels = messages[language];
  return busy && action !== "current" ? labels.busy : `${labels[action]} (v${target.name})`;
}
