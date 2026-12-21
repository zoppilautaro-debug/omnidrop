"use client";

import { useEffect, useState } from "react";
import { MapPin } from "lucide-react";
import { LanguageSelector } from "@/components/omnidrop/language-selector";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { useTranslation } from "@/lib/i18n";
import { isMainnetBlocked } from "@/lib/system-config";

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

  return (
    <main className="grid min-h-dvh place-items-center bg-secondary/50 p-4">
      <section className="w-full max-w-md space-y-5 rounded-2xl border bg-card p-6 text-card-foreground shadow-sm">
        <div className="flex items-center gap-2 text-sm font-semibold text-primary">
          <MapPin aria-hidden="true" className="size-4" /> Mar del Plata
          <div className="ms-auto"><LanguageSelector compact /></div>
        </div>
        <h1 className="text-2xl font-bold tracking-tight">
          OmniDrop π — {t("ui.authLoadingScreen.testnetPilot")}
        </h1>
        <p className="text-sm leading-relaxed">
          {t("ui.authLoadingScreen.weReTestingDeliveriesInMarDel")}
        </p>
        <p role="status" className="text-sm text-muted-foreground">
          {blocked
            ? t("ui.authLoadingScreen.onlyTheSimulatedDemoIsAvailableOn")
            : hasError
              ? t("ui.authLoadingScreen.weCouldnTConnectToPi")
              : slow
                ? t("ui.authLoadingScreen.connectingToPiIsTakingLongerThan")
                : t("ui.authLoadingScreen.connectingToPi")}
        </p>
        <div className="grid gap-2">
          <button type="button" onClick={enterPreviewMode}
            className="rounded-lg bg-primary px-4 py-3 font-semibold text-primary-foreground hover:bg-primary/90">
            {t("ui.authLoadingScreen.openDemo")}
          </button>
          {(blocked || slow || hasError) && (
            <button type="button" onClick={() => window.location.reload()}
              className="rounded-lg border px-4 py-3 font-semibold hover:bg-secondary">
              {t("ui.authLoadingScreen.retryConnection")}
            </button>
          )}
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t("ui.authLoadingScreen.inTheDemoYouCanPlaceAn")}
        </p>
      </section>
    </main>
  );
}
