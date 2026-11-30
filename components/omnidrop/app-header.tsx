"use client";

import { useEffect, useState } from "react";
import { ChevronDown, Languages, MapPin, Wallet } from "lucide-react";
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
import { LANGUAGE_OPTIONS, useTranslation } from "@/lib/i18n";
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
  const { language, locale, setLanguage, t } = useTranslation();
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
  // Demo data controls stay folded under "Demo ▾" to save vertical space.
  const [demoOpen, setDemoOpen] = useState(false);
  const selectClass =
    "h-7 rounded-md border border-border bg-background px-1.5 text-xs font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-pi-violet-700";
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
    <header className="sticky top-0 z-30 bg-pi-violet-900 pt-[env(safe-area-inset-top)] text-white">
      <div className="mx-auto max-w-md px-4 pb-2 pt-2.5">
        {/* Top row: Brand & Wallet status */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element -- local static logo */}
            <img
              src="/logo-omnidrop.png"
              alt=""
              width={36}
              height={36}
              className="size-9 shrink-0 rounded-xl shadow-sm ring-1 ring-pi-gold-400/50"
            />
            <div className="flex flex-col">
              <h1 className="text-lg font-bold leading-none tracking-tight text-white">
                {t("app.name")}
              </h1>
              <p className="mt-1 text-[11px] text-white/70" role="status">
                {syncText}
              </p>
            </div>
          </div>

          <div
            className="flex items-center gap-2 rounded-full border border-pi-gold-400/40 bg-white/10 py-1 pl-2.5 pr-3 [&_.text-muted-foreground]:text-white/70"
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
                    ? "absolute inline-flex size-full rounded-full bg-pi-gold-400 opacity-60 motion-safe:animate-ping"
                    : "hidden"
                }
              />
              <span
                className={
                  connected
                    ? "relative inline-flex size-2.5 rounded-full bg-white/60"
                    : "relative inline-flex size-2.5 rounded-full bg-white/60"
                }
              />
            </span>
            <Wallet className="size-4 text-pi-gold-400" aria-hidden="true" />
            <div className="flex flex-col leading-tight">
              <span className="max-w-24 truncate text-xs font-semibold">
                {connected ? `@${user?.username}` : t("header.preview")}
              </span>
              {!hideFinancialData && (
                <span className="text-xs text-white/80">
                  <Price amount={balance} /> {t("common.testPi")}{" "}
                  <span className="text-[11px] font-medium">({formatLocal(balance)})</span>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Compact toolbar: language, currency (+ rate) and city as matching dropdowns. */}
        <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-white/15 pt-2 text-xs">
          <label className="sr-only" htmlFor="omnidrop-language">
            {t("header.language")}
          </label>
          <span className="relative inline-flex items-center">
            <Languages className="pointer-events-none absolute left-1.5 size-3.5 text-pi-violet-700" aria-hidden="true" />
            <select
              id="omnidrop-language"
              value={locale}
              onChange={(event) => {
                const next = LANGUAGE_OPTIONS.find((option) => option.id === event.target.value);
                if (next) setLanguage(next.id);
              }}
              className={cn(selectClass, "pl-6")}
            >
              {LANGUAGE_OPTIONS.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.short} · {option.native}
                </option>
              ))}
            </select>
          </span>

          {!hideFinancialData && (
            <span className="inline-flex items-center gap-1">
              <label className="sr-only" htmlFor="omnidrop-currency">
                {t("header.currency")}
              </label>
              <select
                id="omnidrop-currency"
                value={currency}
                onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                className={cn(selectClass, "font-mono")}
              >
                {currencyCodes.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
              <span className="font-mono text-[11px] text-white/70">1π=</span>
              <input
                type="number"
                min="0"
                step="any"
                value={rate}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  setRate(isNaN(val) ? 0 : val);
                }}
                className="h-7 w-14 rounded-md border border-border bg-background px-1 text-center font-mono text-xs font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-pi-violet-700"
                aria-label="Tasa de cambio"
              />
            </span>
          )}

          <span className="relative inline-flex items-center">
            <MapPin className="pointer-events-none absolute left-1.5 size-3.5 text-pi-violet-700" aria-hidden="true" />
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
                title={`${city.name} · ${city.country} · ${city.marketLabel}`}
                className={cn(selectClass, "max-w-36 pl-6")}
              >
                {CITIES.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} · {item.country}
                  </option>
                ))}
              </select>
            ) : (
              <span id="omnidrop-city" className="inline-flex h-7 items-center rounded-md bg-white pl-6 pr-2 font-semibold text-pi-violet-900" title={city.marketLabel}>
                {city.name}
              </span>
            )}
          </span>
          <span
            title={`${REGULATORY_LABELS[city.regulatoryStatus][language]} · ${city.marketLabel}`}
            className={cn(
              "rounded-full px-2 py-0.5 text-[10px] font-semibold",
              city.regulatoryStatus === "pilot_active"
                ? "bg-pi-gold-400 text-pi-violet-900"
                : "bg-pi-gold-100 text-pi-gold-700",
            )}
          >
            {city.regulatoryStatus === "pilot_active"
              ? language === "es"
                ? "Piloto activo"
                : "Active pilot"
              : language === "es"
                ? "En evaluación"
                : "Under review"}
          </span>

          {previewMode && (
            <button
              type="button"
              aria-expanded={demoOpen}
              onClick={() => setDemoOpen((open) => !open)}
              className="ml-auto inline-flex h-7 items-center gap-1 rounded-md border border-dashed border-pi-gold-400 px-2 font-semibold text-pi-gold-400 hover:bg-white/10"
            >
              Demo ({orders.length})
              <ChevronDown
                className={cn("size-3.5 transition-transform", demoOpen && "rotate-180")}
                aria-hidden="true"
              />
            </button>
          )}

          {pendingCity && (
            <div role="alert" className="flex w-full flex-wrap items-center gap-1.5 pt-1">
              <span className="font-semibold text-pi-gold-400">
                {language === "es"
                  ? `¿Cambiar a ${getCity(pendingCity).name}? Se reinician los pedidos demo y la página se recarga.`
                  : `Switch to ${getCity(pendingCity).name}? Demo orders are reset and the page reloads.`}
              </span>
              <button
                type="button"
                onClick={() => switchCity(pendingCity)}
                className="rounded-md border border-pi-gold-400 bg-pi-violet-700 px-2 py-0.5 font-semibold text-white"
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

        {/* Preview-only demo data controls, folded under "Demo ▾" */}
        {previewMode && demoOpen && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-white/15 pt-2 text-xs">
            <span className="text-[11px] font-medium text-white/70">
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
                <span role="alert" className="font-semibold text-pi-gold-400">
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
