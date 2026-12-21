"use client";

import { useEffect, useState } from "react";
import { MapPin } from "lucide-react";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { useTranslation } from "@/lib/i18n";
import { isMainnetBlocked } from "@/lib/system-config";

export function AuthLoadingScreen() {
  const { hasError, enterPreviewMode } = usePiAuth();
  const { language } = useTranslation();
  const es = language === "es";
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
        </div>
        <h1 className="text-2xl font-bold tracking-tight">
          OmniDrop π — {es ? "Piloto Testnet" : "Testnet pilot"}
        </h1>
        <p className="text-sm leading-relaxed">
          {es
            ? "Estamos validando entregas en Mar del Plata con pagos de prueba. Durante esta etapa no movemos Pi real."
            : "We’re testing deliveries in Mar del Plata with test payments. No real Pi changes hands during this pilot."}
        </p>
        <p role="status" className="text-sm text-muted-foreground">
          {blocked
            ? es ? "En Mainnet solo está disponible la demostración con saldo simulado." : "Only the simulated demo is available on Mainnet."
            : hasError
              ? es ? "No pudimos conectar con Pi." : "We couldn’t connect to Pi."
              : slow
                ? es ? "La conexión con Pi está tardando más de lo habitual." : "Connecting to Pi is taking longer than usual."
                : es ? "Conectando con Pi…" : "Connecting to Pi…"}
        </p>
        <div className="grid gap-2">
          <button type="button" onClick={enterPreviewMode}
            className="rounded-lg bg-primary px-4 py-3 font-semibold text-primary-foreground hover:bg-primary/90">
            {es ? "Abrir demostración" : "Open demo"}
          </button>
          {(blocked || slow || hasError) && (
            <button type="button" onClick={() => window.location.reload()}
              className="rounded-lg border px-4 py-3 font-semibold hover:bg-secondary">
              {es ? "Reintentar conexión" : "Retry connection"}
            </button>
          )}
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {es ? "En la demo podés hacer un pedido, cambiar de rol y seguir la entrega con saldo simulado."
            : "In the demo you can place an order, switch roles and track delivery using a simulated balance."}
        </p>
      </section>
    </main>
  );
}
