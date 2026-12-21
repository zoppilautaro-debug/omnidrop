"use client";

import { useEffect, useState } from "react";
import { ChevronDown, MapPin, Wallet } from "lucide-react";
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
import { useOmnidrop, type Role } from "@/lib/omnidrop/store";
import { formatPi } from "@/lib/omnidrop/data";
import { LANGUAGE_OPTIONS, useTranslation } from "@/lib/i18n";
import { useCurrency, currencyCodes, type CurrencyCode } from "@/lib/currency-context";
import { useSubAccounts } from "@/contexts/subaccount-context";
import { useMerchantOperations } from "@/contexts/merchant-operations-context";
import { cn } from "@/lib/utils";
import { OMNIDROP_ENV, omnidropEnvLabel } from "@/lib/system-config";
import { clearSessionToken, sessionAuthHeaders } from "@/lib/omnidrop/session-client";

const SYNC_LABEL: Record<string, { es: string; en: string }> = {
  saved: { es: "Guardado en tu cuenta Pi", en: "Saved to your Pi account" },
  saving: { es: "Guardando…", en: "Saving…" },
  offline: { es: "Sin guardar aún - reintentando", en: "Not saved yet - retrying" },
};

/** Connector words written in lowercase in short city names ("Mar del Plata" → "MdP"). */
const CITY_CONNECTORS = new Set(["de", "del", "la", "las", "los", "el"]);

/** Short city label for the one-line toolbar; single words stay whole (truncated by CSS). */
function shortCityName(name: string): string {
  const words = name.trim().split(/\s+/);
  if (words.length < 2) return name;
  return words
    .map((word) =>
      CITY_CONNECTORS.has(word.toLowerCase())
        ? word.charAt(0).toLowerCase()
        : word.charAt(0).toUpperCase(),
    )
    .join("");
}

const ROLE_TABS: Role[] = ["customer", "merchant", "rider", "admin"];

/**
 * App header with the evaluation/demo strip on top. `roleTabs` shows the
 * Customer/Merchant/Rider/Admin switch in that strip (main app); /admin uses
 * the header without it and keeps only "Demo ▾".
 */
export function AppHeader({ roleTabs = false }: { roleTabs?: boolean }) {
  const { user, previewMode } = usePiAuth();
  const { balance, sync, cloudSync, retryCloudSync, role, setRole, orders, resetPreviewDemo } = useOmnidrop();
  const [pendingReset, setPendingReset] = useState<"empty" | "seed" | null>(null);
  const { adminPreviewMode, previewAccess, setPreviewAccess } = useSubAccounts();
  // Demo reset also clears Featured Placement requests; the 45 $OMNI per store
  // come back with the order store's reset (its starting balance).
  const { resetMerchantDemoState } = useMerchantOperations();
  // Without Pi preview mode there is no Admin tab and no demo menu.
  const visibleRoleTabs = previewMode ? ROLE_TABS : ROLE_TABS.filter((item) => item !== "admin");
  const showDemoStrip = roleTabs || previewMode;
  const { language, locale, setLanguage, t } = useTranslation();
  const { currency, rate, setCurrency, setRate } = useCurrency();
  const [logoFailed, setLogoFailed] = useState(false);
  const currentLanguage = LANGUAGE_OPTIONS.find((option) => option.id === locale);
  const connected = user !== null;
  // R10: "Cerrar sesión en todos los dispositivos" (real Pi session only).
  const canSignOut = connected && !previewMode;
  const [accountOpen, setAccountOpen] = useState(false);
  const [showRetry, setShowRetry] = useState(false);
  const disconnected = cloudSync !== "online" && cloudSync !== "off";
  useEffect(() => {
    if (!disconnected) {
      setShowRetry(false);
      return;
    }
    const timer = window.setTimeout(() => setShowRetry(true), 30_000);
    return () => window.clearTimeout(timer);
  }, [disconnected]);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  /** R10: closes every session of this user; this device reloads and signs in again with Pi. */
  async function signOutEverywhere() {
    setSigningOut(true);
    setSignOutError(null);
    try {
      const response = await fetch("/api/session", {
        method: "DELETE",
        headers: sessionAuthHeaders(),
        credentials: "include",
        cache: "no-store",
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        setSignOutError(language === "es"
          ? "No se pudo cerrar la sesión. Probá de nuevo."
          : "Could not sign out. Try again.");
        return;
      }
      clearSessionToken();
      if (data?.allDevices !== true) {
        setSignOutError(language === "es"
          ? "Se cerró la sesión en este dispositivo, pero no se pudo confirmar el cierre en los demás."
          : "Signed out on this device. Sign-out on other devices could not be confirmed.");
        return;
      }
      window.location.reload();
    } catch {
      setSignOutError(language === "es" ? "Sin conexión con OmniDrop." : "No connection to OmniDrop.");
    } finally {
      setSigningOut(false);
    }
  }
  const hideFinancialData =
    (adminPreviewMode !== "owner" &&
      (role === "admin" || previewAccess?.module === "admin")) ||
    (previewAccess?.module === "admin" &&
      previewAccess.accessLevel === "support");

  const syncText = SYNC_LABEL[sync][language];
  // Bloque 6A-fix: demo mode shows "Demo Local" even on a Testnet deploy
  // (everything there is simulated); the blocked Mainnet warning always wins.
  const envBadge = OMNIDROP_ENV !== "pi_mainnet" && previewMode ? "demo_local" : OMNIDROP_ENV;
  const envLabel =
    envBadge === "demo_local" ? "Demo Local" : omnidropEnvLabel(language === "es" ? "es" : "en");

  // Active city, read after mount so the server render (default city) matches.
  const [cityId, setCityId] = useState<CityId>(DEFAULT_CITY_ID);
  const [pendingCity, setPendingCity] = useState<CityId | null>(null);
  // Demo data controls stay folded under "Demo ▾" to save vertical space.
  const [demoOpen, setDemoOpen] = useState(false);
  // Compact controls on the violet bar; option lists stay dark-on-white.
  const controlClass =
    "h-7 rounded-md border border-white/25 bg-white/10 text-xs font-semibold text-white focus-within:ring-1 focus-within:ring-pi-gold-400 focus:outline-none focus:ring-1 focus:ring-pi-gold-400 [&_option]:bg-white [&_option]:text-pi-violet-900";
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
    <div className="sticky top-0 z-30">
      {/* Evaluation/demo strip above the real app header: role tabs + "Demo ▾". */}
      {showDemoStrip && (
        <div className="border-b border-pi-gold-400/30 bg-[#0B241E] pt-[env(safe-area-inset-top)] text-white">
          <div className="mx-auto max-w-md px-3 py-1">
            <div className="flex flex-nowrap items-center gap-1.5">
              {roleTabs ? (
                <nav aria-label={t("nav.evaluatorLabel")} className="min-w-0 flex-1">
                  <ul
                    className={cn(
                      "grid gap-0.5",
                      previewMode ? "grid-cols-4" : "grid-cols-3",
                    )}
                  >
                    {visibleRoleTabs.map((tabRole) => {
                      const active = role === tabRole;
                      return (
                        <li key={tabRole} className="min-w-0">
                          <button
                            type="button"
                            onClick={() => {
                              setPreviewAccess(null);
                              if (tabRole !== role) setRole(tabRole);
                            }}
                            aria-current={active ? "page" : undefined}
                            className={cn(
                              "h-7 w-full truncate rounded-md px-1 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-pi-gold-400",
                              active
                                ? "bg-pi-gold-400/15 text-pi-gold-400 ring-1 ring-pi-gold-400/50"
                                : "text-white/75 hover:bg-white/10 hover:text-white",
                            )}
                          >
                            {t(`nav.${tabRole}`)}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </nav>
              ) : (
                <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-white/60">
                  {t("nav.evaluatorLabel")}
                </span>
              )}
              {previewMode && (
                <span className="relative shrink-0">
                  <button
                    type="button"
                    aria-expanded={demoOpen}
                    aria-controls="omnidrop-demo-menu"
                    onClick={() => {
                      setDemoOpen((open) => !open);
                      setPendingReset(null);
                    }}
                    className="inline-flex h-7 items-center gap-0.5 rounded-md border border-dashed border-pi-gold-400 px-1.5 text-xs font-semibold text-pi-gold-400 hover:bg-white/10"
                  >
                    Demo
                    <ChevronDown
                      className={cn("size-3.5 transition-transform", demoOpen && "rotate-180")}
                      aria-hidden="true"
                    />
                  </button>
                  {/* Compact popover aligned right; starts closed and floats over the header. */}
                  {demoOpen && (
                    <div
                      id="omnidrop-demo-menu"
                      className="absolute right-0 top-full z-50 mt-1 flex w-60 flex-col gap-1.5 rounded-xl border border-pi-gold-400/40 bg-card p-2.5 text-xs text-foreground shadow-lg"
                    >
                      <p className="text-[11px] font-semibold text-muted-foreground">
                        Demo · {orders.length} {language === "es" ? "pedidos" : "orders"}
                      </p>
                      {pendingReset === null ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setPendingReset("seed")}
                            className="rounded-md border border-border bg-background px-2 py-1.5 text-left font-semibold hover:bg-pi-violet-50"
                          >
                            {language === "es" ? "Cargar pedidos de ejemplo" : "Load sample orders"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingReset("empty")}
                            className="rounded-md border border-border bg-background px-2 py-1.5 text-left font-semibold hover:bg-pi-violet-50"
                          >
                            {language === "es" ? "Reiniciar demo (0 pedidos)" : "Reset demo (0 orders)"}
                          </button>
                        </>
                      ) : (
                        <>
                          <span role="alert" className="font-semibold text-pi-gold-700">
                            {pendingReset === "empty"
                              ? language === "es"
                                ? "¿Borrar todos los pedidos, carrito, saldo y $OMNI de la demo?"
                                : "Delete all demo orders, cart, balance and $OMNI?"
                              : language === "es"
                                ? "¿Cargar los 8 pedidos de ejemplo? Se borran los datos actuales."
                                : "Load the 8 sample orders? Current data is deleted."}
                          </span>
                          <span className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                resetPreviewDemo({ withSamples: pendingReset === "seed" });
                                resetMerchantDemoState();
                                setPendingReset(null);
                                setDemoOpen(false);
                              }}
                              className="flex-1 rounded-md bg-destructive px-2 py-1.5 font-semibold text-white"
                            >
                              {language === "es" ? "Sí, confirmar" : "Yes, confirm"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingReset(null)}
                              className="flex-1 rounded-md border border-border bg-background px-2 py-1.5 font-semibold"
                            >
                              {language === "es" ? "Cancelar" : "Cancel"}
                            </button>
                          </span>
                        </>
                      )}
                    </div>
                  )}
                </span>
              )}
            </div>
          </div>
        </div>
      )}
    <header
      className={cn(
        "bg-pi-violet-900 text-white",
        !showDemoStrip && "pt-[env(safe-area-inset-top)]",
      )}
    >
      <div className="mx-auto max-w-md px-4 pb-1.5 pt-1.5">
        {/* Row 1: brand and one wallet pill. */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex shrink-0 items-center gap-2">
            {/* Violet square behind the logo: no gap while the PNG loads, icon if it fails. */}
            <span className="relative flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-pi-violet-900 ring-1 ring-pi-gold-400/50">
              {logoFailed ? (
                <MapPin className="size-4 text-pi-gold-400" aria-hidden="true" />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element -- local static logo
                <img
                  src="/logo-omnidrop.png"
                  alt=""
                  width={32}
                  height={32}
                  decoding="async"
                  fetchPriority="high"
                  onError={() => setLogoFailed(true)}
                  className="size-full object-cover"
                />
              )}
              {sync !== "saved" && (
                <span
                  aria-hidden="true"
                  className="absolute right-0.5 top-0.5 size-2 rounded-full bg-pi-gold-400 ring-1 ring-pi-violet-900"
                />
              )}
            </span>
            {/* Bloque 6A-fix: name and environment badge stacked, as tall as the
                logo, so the badge never squeezes the brand name on narrow phones. */}
            <div className="flex shrink-0 flex-col items-start gap-0.5">
              {/* Brand name: translate="no" keeps browser translators from changing it. */}
              <h1
                translate="no"
                className="notranslate truncate text-base font-bold leading-none tracking-tight text-white"
              >
                {t("app.name")}
              </h1>
              {/* Bloque 6A: execution environment, always visible (tests and jury video). */}
              <span
                title={
                  language === "es"
                    ? `Entorno de ejecución: ${envLabel}`
                    : `Execution environment: ${envLabel}`
                }
                className={cn(
                  "whitespace-nowrap rounded-full border px-1.5 py-px text-[10px] font-bold leading-none",
                  envBadge === "pi_mainnet"
                    ? "border-destructive bg-destructive text-white"
                    : envBadge === "pi_testnet"
                      ? "border-white/40 bg-white/15 text-white"
                      : "border-dashed border-pi-gold-400/70 text-pi-gold-400",
                )}
              >
                {envLabel}
              </span>
            </div>
            {/* Save state only for screen readers; a gold dot shows when not saved. */}
            <span className="sr-only" role="status">
              {syncText}
            </span>
          </div>

          {/* R10: with a real Pi session the chip opens "Cerrar sesión en todos los dispositivos". */}
          <span className="relative min-w-0">
          <button
            type="button"
            disabled={!canSignOut}
            aria-expanded={canSignOut ? accountOpen : undefined}
            aria-controls={canSignOut ? "omnidrop-account-menu" : undefined}
            onClick={() => {
              setAccountOpen((open) => !open);
              setSignOutError(null);
            }}
            className="flex min-w-0 items-center gap-1.5 rounded-full border border-pi-gold-400/40 bg-white/10 py-0.5 pl-2 pr-2.5 text-xs disabled:cursor-default"
            aria-label={
              connected
                ? `Pi wallet connected as ${user?.username}`
                : "Pi wallet in preview mode"
            }
          >
            <Wallet className="size-3.5 text-pi-gold-400" aria-hidden="true" />
            {/* Real Pi user: "@user · Test-Pi 40.00". Demo: only "Test-Pi 40.00". */}
            {connected && (
              <span className="max-w-24 truncate font-semibold">@{user?.username}</span>
            )}
            <span className="whitespace-nowrap font-semibold tabular-nums text-white/90">
              {connected && <span aria-hidden="true">· </span>}
              {t("common.testPi")}
              {!hideFinancialData && <> {formatPi(balance)}</>}
            </span>
          </button>
          {accountOpen && canSignOut && (
            <div
              id="omnidrop-account-menu"
              className="absolute right-0 top-full z-50 mt-1 flex w-60 flex-col gap-1.5 rounded-xl border border-pi-gold-400/40 bg-card p-2.5 text-xs text-foreground shadow-lg"
            >
              <p className="text-[11px] text-muted-foreground">
                {language === "es"
                  ? "Cierra tu sesión en todos los celulares y computadoras. Este equipo vuelve a entrar con Pi."
                  : "Signs you out on every phone and computer. This device signs in again with Pi."}
              </p>
              <button
                type="button"
                disabled={signingOut}
                onClick={() => void signOutEverywhere()}
                className="rounded-md border border-destructive bg-background px-2 py-1.5 text-left font-semibold text-destructive hover:bg-red-50 disabled:opacity-60"
              >
                {signingOut
                  ? language === "es" ? "Cerrando…" : "Signing out…"
                  : language === "es" ? "Cerrar sesión en todos los dispositivos" : "Sign out on all devices"}
              </button>
              {signOutError && (
                <p role="alert" className="font-semibold text-red-700">
                  {signOutError}
                </p>
              )}
            </div>
          )}
          </span>
        </div>

        {disconnected && showRetry && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md bg-amber-100 px-3 py-1 text-xs text-amber-950">
            <span role="status">{language === "es" ? "Pedidos sin sincronizar" : "Orders out of sync"}</span>
            <button type="button" onClick={retryCloudSync} className="min-h-9 font-semibold underline">
              {language === "es" ? "Reintentar conexión" : "Retry connection"}
            </button>
          </div>
        )}

        {/* Row 2: every control on one line. */}
        <div className="mt-1.5 flex flex-nowrap items-center justify-between gap-1.5 border-t border-white/15 pt-1.5 text-xs">
          {/* Language: round badge with the short code; the native select sits on top, invisible. */}
          <span className="relative inline-flex size-7 shrink-0 items-center justify-center rounded-full border border-pi-gold-400/60 bg-white/10 text-[11px] font-bold">
            <span aria-hidden="true">{currentLanguage?.short ?? "EN"}</span>
            <select
              id="omnidrop-language"
              aria-label={t("header.language")}
              title={currentLanguage?.native}
              value={locale}
              onChange={(event) => {
                const next = LANGUAGE_OPTIONS.find((option) => option.id === event.target.value);
                if (next) setLanguage(next.id);
              }}
              // Native option list: dark text on white (it inherited white text from the header).
              className="absolute inset-0 cursor-pointer rounded-full bg-white text-pi-violet-900 opacity-0 [&_option]:bg-white [&_option]:text-pi-violet-900"
            >
              {LANGUAGE_OPTIONS.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.short} · {option.native}
                </option>
              ))}
            </select>
          </span>

          {!hideFinancialData && (
            <span className="inline-flex min-w-0 items-center gap-1">
              <span className="relative inline-flex items-center">
                <select
                  id="omnidrop-currency"
                  aria-label={t("header.currency")}
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
                  className={cn(controlClass, "appearance-none pl-1.5 pr-4 font-mono")}
                >
                  {currencyCodes.map((code) => (
                    <option key={code} value={code} className="text-foreground">
                      {code}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-1 size-3 text-white/70" aria-hidden="true" />
              </span>
              <input
                type="number"
                min="0"
                step="any"
                inputMode="decimal"
                value={rate}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  setRate(isNaN(val) ? 0 : val);
                }}
                title={`1π = ${rate} ${currency}`}
                className={cn(controlClass, "w-12 px-1 text-center font-mono [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none")}
                aria-label={language === "es" ? `Tasa: 1π en ${currency}` : `Rate: 1π in ${currency}`}
              />
            </span>
          )}

          {/* City: short name, gold dot = active pilot (hollow = under review). */}
          <span
            className={cn(controlClass, "relative inline-flex min-w-0 shrink items-center gap-1 px-1.5")}
            title={`${city.name} · ${city.country} · ${REGULATORY_LABELS[city.regulatoryStatus][language]} · ${city.marketLabel}`}
          >
            <MapPin className="size-3.5 shrink-0 text-pi-gold-400" aria-hidden="true" />
            <span aria-hidden="true" className="max-w-16 truncate font-semibold">
              {shortCityName(city.name)}
            </span>
            <span
              aria-hidden="true"
              className={cn(
                "size-1.5 shrink-0 rounded-full",
                city.regulatoryStatus === "pilot_active"
                  ? "bg-pi-gold-400"
                  : "border border-pi-gold-400",
              )}
            />
            <span className="sr-only">
              {city.name} · {REGULATORY_LABELS[city.regulatoryStatus][language]}
            </span>
            {previewMode && (
              <select
                id="omnidrop-city"
                aria-label={language === "es" ? "Ciudad" : "City"}
                value={pendingCity ?? cityId}
                onChange={(event) => {
                  const next = event.target.value;
                  if (isCityId(next) && next !== cityId) setPendingCity(next);
                }}
                className="absolute inset-0 cursor-pointer bg-white text-pi-violet-900 opacity-0 [&_option]:bg-white [&_option]:text-pi-violet-900"
              >
                {CITIES.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} · {item.country}
                  </option>
                ))}
              </select>
            )}
          </span>
        </div>

        {pendingCity && (
          <div role="alert" className="mt-1.5 flex w-full flex-wrap items-center gap-1.5 text-xs">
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
    </header>
    </div>
  );
}
