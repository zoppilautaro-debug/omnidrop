"use client";

import { useTranslation } from "@/lib/i18n";
import { COMPANION_APK_URL, target } from "@/lib/i18n/rider-apk";
import { isNativeApp, NATIVE_GPS, piBrowserLink } from "@/lib/omnidrop/native-app";
import { usePiAuth } from "@/contexts/pi-auth-context";

const CARD = "space-y-3 rounded-xl border p-4 text-sm";
const LINK = "flex min-h-11 w-full items-center justify-center rounded-lg border px-4 py-2.5 text-center font-semibold hover:bg-secondary";

/** The phone's GPS screen, from the installed app. */
export function NativeGpsLink() {
  const { t } = useTranslation();
  return <a href={NATIVE_GPS} className={LINK}>{t("nativeApp.gps")}</a>;
}

/**
 * First screen inside OmniDrop for Android, next to the demo. Pi sign-in lives in
 * Pi Browser, and the server checks a merchant's or rider's key together with the
 * Pi account: both continue there.
 */
export function NativeEntry() {
  const { t } = useTranslation();
  return (
    <>
      <section aria-labelledby="entry-operators" className={CARD}>
        <h2 id="entry-operators" className="text-lg font-bold">{t("nav.merchant")} · {t("nav.rider")}</h2>
        <p>{t("nativeApp.operators")}</p>
        <div className="grid grid-cols-2 gap-2">
          {(["merchant", "rider"] as const).map((role) => (
            <a key={role} href={piBrowserLink(`/${role}`)} className={LINK}>{t(`nav.${role}`)}</a>
          ))}
        </div>
        <NativeGpsLink />
      </section>
      <section aria-labelledby="entry-pi" className={CARD}>
        <h2 id="entry-pi" className="text-lg font-bold">Pi Browser</h2>
        <p>{t("nativeApp.why")}</p>
        <a href={piBrowserLink()} className={LINK}>{t("nativeApp.continue")}</a>
      </section>
    </>
  );
}

/** Profile, in Pi Browser on Android: the optional app, folded, with what to check before installing it. */
export function AndroidAppDownload() {
  const { t } = useTranslation();
  const { previewMode } = usePiAuth();
  const agent = typeof navigator === "undefined" ? "" : navigator.userAgent;
  if (isNativeApp() || !/Android/i.test(agent) || (previewMode && !/PiBrowser/i.test(agent))) return null;
  return (
    <details className="rounded-2xl border border-border bg-card p-4 text-sm">
      <summary className="cursor-pointer font-medium">OmniDrop Android · v{target.name}</summary>
      <div className="mt-3 space-y-3">
        <p className="text-muted-foreground">{t("nativeApp.optional")}</p>
        <a href={COMPANION_APK_URL} target="_blank" rel="noopener noreferrer" className={LINK}>
          {t("rider.apk.download")}
        </a>
        <p dir="ltr" className="break-all text-start font-mono text-xs text-muted-foreground">SHA-256: {target.sha256}</p>
      </div>
    </details>
  );
}
