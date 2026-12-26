"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { MapPin } from "lucide-react";
import { EvaluatorGuide } from "@/components/omnidrop/evaluator-guide";
import { NativeEntry } from "@/components/omnidrop/native-entry";
import { LanguageSelector } from "@/components/omnidrop/language-selector";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { useTranslation } from "@/lib/i18n";
import { persistPreference } from "@/lib/i18n/resolve";
import { useBrandHeld, useBrandReady } from "@/lib/omnidrop/brand-cover";
import { HANDOFF_PARAM, useNativeApp, useNativeRole } from "@/lib/omnidrop/native-app";
import { ANDROID_APPS } from "@/lib/omnidrop/android-apps";
import { isMainnetBlocked } from "@/lib/system-config";

const subscribeNone = () => () => undefined;
const comesToPay = () => new URLSearchParams(window.location.search).has(HANDOFF_PARAM);

const CARD = "space-y-3 rounded-xl border p-4 text-sm";

/**
 * First screen, in the phone's language: two ways in, never mixed. The free Demo
 * Local, and the Testnet pilot, which signs in with Pi by itself and says how it goes.
 */
export function AuthLoadingScreen() {
  const { authMessage, hasError, enterPreviewMode } = usePiAuth();
  const { locale, t } = useTranslation();
  const [slow, setSlow] = useState(false);
  const blocked = isMainnetBlocked();
  const nativeApp = useNativeApp();
  const appRole = useNativeRole();
  // Sent by the app to pay: the demo has no place here.
  const paying = useSyncExternalStore(subscribeNone, comesToPay, () => false);
  // The logo stays while it signs in. This screen is for who has no account linked, or no signal.
  const held = useBrandHeld();
  useBrandReady(hasError || (nativeApp && authMessage === ""));

  useEffect(() => {
    if (hasError) return;
    const timer = window.setTimeout(() => setSlow(true), 8000);
    return () => window.clearTimeout(timer);
  }, [hasError]);

  // "/?demo=1" (the Merchant and Rider access of the pilot links here) opens the demo, like its
  // button below. The timer lets the provider start first; reloading leaves the demo, as always.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("demo") !== "1") return;
    window.setTimeout(() => {
      url.searchParams.delete("demo");
      window.history.replaceState(window.history.state, "", url);
      enterPreviewMode();
    }, 0);
  }, []);

  /** The demo keeps the language of this screen, so it is not asked again inside. */
  function openDemo() {
    persistPreference(undefined, locale);
    enterPreviewMode();
  }

  const access = (roles: string[], text: string) => (
    <div>
      <dt className="font-semibold">{roles.map((role) => t(`nav.${role}`)).join(" · ")}</dt>
      <dd>{text}</dd>
    </div>
  );

  if (held) {
    return (
      <main className="min-h-dvh bg-pi-violet-900">
        <p role="status" className="sr-only">{t("ui.authLoadingScreen.connectingToPi")}</p>
      </main>
    );
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-secondary/50 p-4">
      <section className="w-full max-w-md space-y-4 rounded-2xl border bg-card p-5 text-card-foreground shadow-sm">
        <div className="flex items-center gap-2 text-sm font-semibold text-primary">
          <MapPin aria-hidden="true" className="size-4 shrink-0" /> Mar del Plata
          <div className="ms-auto"><LanguageSelector /></div>
        </div>
        <h1 className="text-2xl font-bold tracking-tight">{appRole ? ANDROID_APPS[appRole].name : "OmniDrop π"}</h1>
        {!paying && <section aria-labelledby="entry-demo" className={`${CARD} border-primary/40`}>
          <h2 id="entry-demo" className="text-lg font-bold">Demo Local</h2>
          <dl>{access(appRole ? [appRole] : ["customer", "merchant", "rider"], t("ui.authLoadingScreen.freeAccess"))}</dl>
          <p className="text-xs text-muted-foreground">
            {t("ui.authLoadingScreen.inTheDemoYouCanPlaceAn")}
          </p>
          <button type="button" onClick={openDemo}
            className="w-full rounded-lg bg-primary px-4 py-3 text-base font-semibold text-primary-foreground hover:bg-primary/90">
            {t("ui.authLoadingScreen.openDemo")}
          </button>
        </section>}
        {nativeApp ? <NativeEntry /> : (
        <section aria-labelledby="entry-pilot" className={CARD}>
          <h2 id="entry-pilot" className="text-lg font-bold">
            {blocked ? t("mainnet.badge") : t("ui.authLoadingScreen.testnetPilot")}
          </h2>
          {blocked && <p>{t("mainnet.login")}</p>}
          <p role="status">
            {hasError
              ? `${t("ui.authLoadingScreen.weCouldnTConnectToPi")}${blocked ? "" : ` ${t("ui.authLoadingScreen.pilotInPiBrowser")}`}`
              : slow
                ? t("ui.authLoadingScreen.connectingToPiIsTakingLongerThan")
                : t("ui.authLoadingScreen.connectingToPi")}
          </p>
          {(slow || hasError) && (
            <button type="button" onClick={() => window.location.reload()}
              className="w-full rounded-lg border px-4 py-2.5 font-semibold hover:bg-secondary">
              {t("ui.authLoadingScreen.retryConnection")}
            </button>
          )}
          {!blocked && (
            <dl className="space-y-1.5">
              {access(["customer"], t("ui.authLoadingScreen.withPiAccount"))}
              {access(["merchant", "rider"], t("ui.authLoadingScreen.withApproval"))}
            </dl>
          )}
          <p className="text-xs text-muted-foreground">
            {t("ui.authLoadingScreen.weReTestingDeliveriesInMarDel")}
          </p>
        </section>
        )}
        {!appRole && !paying && <EvaluatorGuide />}
      </section>
    </main>
  );
}
