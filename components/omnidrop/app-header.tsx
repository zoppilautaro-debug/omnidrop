"use client";

import { useEffect, useState } from "react";
import { MapPin, Wallet } from "lucide-react";
import {
  ACTIVE_CITY,
  CITIES,
  DEFAULT_CITY_ID,
  REGULATORY_LABELS,
  getCity,
  isCityId,
  saveActiveCityId,
  type CityId,
} from "@/lib/omnidrop/cities";

/** Customer's saved delivery address (customer-view); cleared on city switch. */
const DELIVERY_ADDRESS_STORAGE_KEY = "omnidrop_delivery_address";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { useOmnidrop } from "@/lib/omnidrop/store";
import { Price } from "@/components/omnidrop/price";
import { useTranslation } from "@/lib/i18n";
import { useCurrency, currencyCodes, type CurrencyCode } from "@/lib/currency-context";
import { useSubAccounts } from "@/contexts/subaccount-context";
import { cn } from "@/lib/utils";

const SYNC_LABEL: Record<string, { es: string; en: string }> = {
  saved: { es: "Guardado en tu cuenta Pi", en: "Saved to your Pi account" },
  saving: { es: "Guardando…", en: "Saving…" },
  offline: { es: "Sin guardar aún - reintentando", en: "Not saved yet - retrying" },
};

export function AppHeader() {
  const { user, previewMode } = usePiAuth();
  const { balance, sync, role, orders, resetPreviewDemo } = useOmnidrop();
  const [pendingReset, setPendingReset] = useState<"empty" | "seed" | null>(null);
  const { adminPreviewMode, previewAccess } = useSubAccounts();
  const { language, setLanguage, t } = useTranslation();
  const { currency, rate, setCurrency, setRate, formatLocal } = useCurrency();
  const connected = user !== null;
  const hideFinancialData =
    (adminPreviewMode !== "owner" &&
      (role === "admin" || previewAccess?.module === "admin")) ||
    (previewAccess?.module === "admin" &&
      previewAccess.accessLevel === "support");

  const syncText = SYNC_LABEL[sync][language];

  // Active city, read after mount so the server render (default city) matches.
  const [cityId, setCityId] = useState<CityId>(DEFAULT_CITY_ID);
  const [pendingCity, setPendingCity] = useState<CityId | null>(null);
  useEffect(() => {
    setCityId(ACTIVE_CITY.id);
  }, []);
  const city = getCity(cityId);

  /**
   * One city per demo session: reset the demo orders (their coordinates belong
   * to the old city), forget the old delivery address, save and reload so
   * stores, zones, map and currency are built for the new city.
   */
  function switchCity(next: CityId) {
    resetPreviewDemo({ withSamples: false });
    saveActiveCityId(next);
    try {
      window.localStorage.removeItem(DELIVERY_ADDRESS_STORAGE_KEY);
    } catch {
      // The customer can edit the address by hand.
    }
    window.location.reload();
  }

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur">
      <div className="mx-auto max-w-md px-4 py-2.5">
        {/* Top row: Brand & Wallet status */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-col">
            <h1 className="text-lg font-bold leading-none tracking-tight text-[#593B8B]">
              {t("app.name")}
            </h1>
            <p className="mt-1 text-[11px] text-muted-foreground" role="status">
              {syncText}
            </p>
          </div>

          <div
            className="flex items-center gap-2 rounded-full border border-border bg-[#F8F9FA] py-1 pl-2.5 pr-3"
            aria-label={
              connected
                ? `Pi wallet connected as ${user?.username}`
                : "Pi wallet in preview mode"
            }
          >
            <span className="relative flex size-2.5" aria-hidden="true">
              <span
                className={
                  connected
                    ? "absolute inline-flex size-full rounded-full bg-[#593B8B] opacity-60 motion-safe:animate-ping"
                    : "hidden"
                }
              />
              <span
                className={
                  connected
                    ? "relative inline-flex size-2.5 rounded-full bg-[#593B8B]"
                    : "relative inline-flex size-2.5 rounded-full bg-[#FBB44A]"
                }
              />
            </span>
            <Wallet className="size-4 text-[#593B8B]" aria-hidden="true" />
            <div className="flex flex-col leading-tight">
              <span className="max-w-24 truncate text-xs font-semibold">
                {connected ? `@${user?.username}` : t("header.preview")}
              </span>
              {!hideFinancialData && (
                <span className="text-xs text-muted-foreground">
                  <Price amount={balance} /> {t("common.testPi")}{" "}
                  <span className="text-[11px] font-medium">({formatLocal(balance)})</span>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Toolbar: Language selector & Currency selector with editable rate */}
        <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-border/60 pt-2 text-xs">
          {/* Language selector (ES/EN) */}
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-medium text-muted-foreground">
              {t("header.language")}:
            </span>
            <div className="inline-flex rounded-lg border border-border bg-[#F8F9FA] p-0.5">
              <button
                type="button"
                aria-pressed={language === "es"}
                onClick={() => setLanguage("es")}
                className={cn(
                  "rounded-md px-2 py-0.5 text-xs font-semibold transition-colors",
                  language === "es"
                    ? "bg-[#593B8B] text-white shadow-xs"
                    : "text-muted-foreground hover:bg-card"
                )}
              >
                ES
              </button>
              <button
                type="button"
                aria-pressed={language === "en"}
                onClick={() => setLanguage("en")}
                className={cn(
                  "rounded-md px-2 py-0.5 text-xs font-semibold transition-colors",
                  language === "en"
                    ? "bg-[#593B8B] text-white shadow-xs"
                    : "text-muted-foreground hover:bg-card"
                )}
              >
                EN
              </button>
            </div>
          </div>

          {/* Currency selector (USD, ARS, EUR, BRL, MXN) & editable rate */}
          {!hideFinancialData && (
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-muted-foreground">
                {t("header.currency")}:
              </span>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                className="rounded-md border border-border bg-background px-1.5 py-0.5 font-mono text-xs font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-[#593B8B]"
                aria-label={t("header.currency")}
              >
                {currencyCodes.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
              <span className="font-mono text-[11px] text-muted-foreground">1 Pi =</span>
              <input
                type="number"
                min="0"
                step="any"
                value={rate}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  setRate(isNaN(val) ? 0 : val);
                }}
                className="w-16 rounded-md border border-border bg-background px-1.5 py-0.5 text-center font-mono text-xs font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-[#593B8B]"
                aria-label="Tasa de cambio"
              />
            </div>
          )}
        </div>

        {/* Market / city: one city per demo session */}
        <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2 text-xs">
          <MapPin className="size-3.5 text-[#593B8B]" aria-hidden="true" />
          <label className="sr-only" htmlFor="omnidrop-city">
            {language === "es" ? "Ciudad" : "City"}
          </label>
          {previewMode ? (
            <select
              id="omnidrop-city"
              value={pendingCity ?? cityId}
              onChange={(event) => {
                const next = event.target.value;
                if (isCityId(next) && next !== cityId) setPendingCity(next);
              }}
              className="rounded-md border border-border bg-background px-1.5 py-0.5 text-xs font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-[#593B8B]"
            >
              {CITIES.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} · {item.country}
                </option>
              ))}
            </select>
          ) : (
            <span id="omnidrop-city" className="font-semibold">
              {city.name} · {city.country}
            </span>
          )}
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-[10px] font-semibold",
              city.regulatoryStatus === "pilot_active"
                ? "bg-[#593B8B] text-white"
                : "bg-[#FFF3D9] text-[#704A00]",
            )}
          >
            {REGULATORY_LABELS[city.regulatoryStatus][language]}
          </span>
          <span className="text-[10px] text-muted-foreground">{city.marketLabel}</span>
          {pendingCity && (
            <div role="alert" className="flex w-full flex-wrap items-center gap-1.5 pt-1">
              <span className="font-semibold text-destructive">
                {language === "es"
                  ? `¿Cambiar a ${getCity(pendingCity).name}? Se reinician los pedidos demo y la página se recarga.`
                  : `Switch to ${getCity(pendingCity).name}? Demo orders are reset and the page reloads.`}
              </span>
              <button
                type="button"
                onClick={() => switchCity(pendingCity)}
                className="rounded-md bg-[#593B8B] px-2 py-0.5 font-semibold text-white"
              >
                {language === "es" ? "Sí, cambiar" : "Yes, switch"}
              </button>
              <button
                type="button"
                onClick={() => setPendingCity(null)}
                className="rounded-md border border-border bg-background px-2 py-0.5 font-semibold text-foreground"
              >
                {language === "es" ? "Cancelar" : "Cancel"}
              </button>
            </div>
          )}
        </div>

        {/* Preview-only demo data controls for clean founder tests */}
        {previewMode && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2 text-xs">
            <span className="text-[11px] font-medium text-muted-foreground">
              Demo ({orders.length} {language === "es" ? "pedidos" : "orders"}):
            </span>
            {pendingReset === null ? (
              <>
                <button
                  type="button"
                  onClick={() => setPendingReset("empty")}
                  className="rounded-md border border-border bg-background px-2 py-0.5 font-semibold text-foreground hover:bg-secondary"
                >
                  {language === "es" ? "Reiniciar demo (0 pedidos)" : "Reset demo (0 orders)"}
                </button>
                <button
                  type="button"
                  onClick={() => setPendingReset("seed")}
                  className="rounded-md border border-border bg-background px-2 py-0.5 font-semibold text-foreground hover:bg-secondary"
                >
                  {language === "es" ? "Cargar ejemplos" : "Load samples"}
                </button>
              </>
            ) : (
              <>
                <span role="alert" className="font-semibold text-destructive">
                  {pendingReset === "empty"
                    ? language === "es"
                      ? "¿Borrar todos los pedidos, carrito, saldo y $OMNI de la demo?"
                      : "Delete all demo orders, cart, balance and $OMNI?"
                    : language === "es"
                      ? "¿Cargar los 8 pedidos de ejemplo? Se borran los datos actuales."
                      : "Load the 8 sample orders? Current data is deleted."}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    resetPreviewDemo({ withSamples: pendingReset === "seed" });
                    setPendingReset(null);
                  }}
                  className="rounded-md bg-destructive px-2 py-0.5 font-semibold text-white"
                >
                  {language === "es" ? "Sí, reiniciar" : "Yes, reset"}
                </button>
                <button
                  type="button"
                  onClick={() => setPendingReset(null)}
                  className="rounded-md border border-border bg-background px-2 py-0.5 font-semibold text-foreground"
                >
                  {language === "es" ? "Cancelar" : "Cancel"}
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
