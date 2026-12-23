"use client";

import { useEffect, useState } from "react";
import { MapPin } from "lucide-react";
import { EvaluatorGuide } from "@/components/omnidrop/evaluator-guide";
import { LanguageSelector } from "@/components/omnidrop/language-selector";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { useTranslation } from "@/lib/i18n";
import { isMainnetBlocked } from "@/lib/system-config";

const CARD = "space-y-3 rounded-xl border p-4 text-sm";

/** Two ways in, never mixed: the free Demo Local and the Testnet pilot with a Pi account. */
export function AuthLoadingScreen() {
  const { hasError, enterPreviewMode } = usePiAuth();
  const { t } = useTranslation();
  const [slow, setSlow] = useState(false);
  const blocked = isMainnetBlocked();

  useEffect(() => {
    if (blocked || hasError) return;
    const timer = window.setTimeout(() => setSlow(true), 8000);
    return () => window.clearTimeout(timer);
  }, [blocked, hasError]);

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

  const access = (roles: string[], text: string) => (
    <div>
      <dt className="font-semibold">{roles.map((role) => t(`nav.${role}`)).join(" · ")}</dt>
      <dd>{text}</dd>
    </div>
  );

  return (
    <main className="grid min-h-dvh place-items-center bg-secondary/50 p-4">
      <section className="w-full max-w-md space-y-4 rounded-2xl border bg-card p-5 text-card-foreground shadow-sm">
        <div className="flex items-center gap-2 text-sm font-semibold text-primary">
          <MapPin aria-hidden="true" className="size-4" /> Mar del Plata
          <div className="ms-auto"><LanguageSelector compact /></div>
        </div>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">OmniDrop π</h1>
          <p role="status" className="text-sm text-muted-foreground">
            {blocked
              ? t("ui.authLoadingScreen.onlyTheSimulatedDemoIsAvailableOn")
              : hasError
                ? t("ui.authLoadingScreen.weCouldnTConnectToPi")
                : slow
                  ? t("ui.authLoadingScreen.connectingToPiIsTakingLongerThan")
                  : t("ui.authLoadingScreen.connectingToPi")}
          </p>
        </div>
        {(blocked || slow || hasError) && (
          <button type="button" onClick={() => window.location.reload()}
            className="w-full rounded-lg border px-4 py-2.5 font-semibold hover:bg-secondary">
            {t("ui.authLoadingScreen.retryConnection")}
          </button>
        )}
        <section aria-labelledby="entry-demo" className={`${CARD} border-primary/40`}>
          <h2 id="entry-demo" className="text-lg font-bold">Demo Local</h2>
          <dl>{access(["customer", "merchant", "rider"], t("ui.authLoadingScreen.freeAccess"))}</dl>
          <p className="text-xs text-muted-foreground">
            {t("ui.authLoadingScreen.inTheDemoYouCanPlaceAn")}
          </p>
          <button type="button" onClick={enterPreviewMode}
            className="w-full rounded-lg bg-primary px-4 py-3 text-base font-semibold text-primary-foreground hover:bg-primary/90">
            {t("ui.authLoadingScreen.openDemo")}
          </button>
          <EvaluatorGuide />
        </section>
        <section aria-labelledby="entry-pilot" className={CARD}>
          <h2 id="entry-pilot" className="text-lg font-bold">
            {t("ui.authLoadingScreen.testnetPilot")}
          </h2>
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
      </section>
    </main>
  );
}
