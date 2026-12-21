"use client";

import { useEffect, useState } from "react";
import { ChevronDown, MapPin, Wallet } from "lucide-react";
import {
  ACTIVE_CITY,
  CITIES,
  DEFAULT_CITY_ID,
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
import { LanguageSelector } from "./language-selector";
import { useTranslation } from "@/lib/i18n";
import { useCurrency, currencyCodes, type CurrencyCode } from "@/lib/currency-context";
import { useSubAccounts } from "@/contexts/subaccount-context";
import { useMerchantOperations } from "@/contexts/merchant-operations-context";
import { cn } from "@/lib/utils";
import { OMNIDROP_ENV } from "@/lib/system-config";
import { clearSessionToken, sessionAuthHeaders } from "@/lib/omnidrop/session-client";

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
  const { t } = useTranslation();
  const { currency, rate, setCurrency, setRate } = useCurrency();
  const [logoFailed, setLogoFailed] = useState(false);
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
        setSignOutError(t("ui.appHeader.couldNotSignOutTryAgain"));
        return;
      }
      clearSessionToken();
      if (data?.allDevices !== true) {
        setSignOutError(t("ui.appHeader.signedOutOnThisDeviceSignOut"));
        return;
      }
      window.location.reload();
    } catch {
      setSignOutError(t("ui.appHeader.noConnectionToOmniDrop"));
    } finally {
      setSigningOut(false);
    }
  }
  const hideFinancialData =
    (adminPreviewMode !== "owner" &&
      (role === "admin" || previewAccess?.module === "admin")) ||
    (previewAccess?.module === "admin" &&
      previewAccess.accessLevel === "support");

  const syncText = t(sync === "saved" ? "common.save" : "common." + sync);
  const localDemo = OMNIDROP_ENV === "demo_local" || (previewMode && OMNIDROP_ENV === "pi_testnet");
  const envLabel = localDemo ? "Demo Local" : t("ui.appHeader.testnetPilot");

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
                              "min-h-[44px] w-full break-words rounded-md px-1 text-[11px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-pi-gold-400",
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
                    className="inline-flex min-h-[44px] items-center gap-0.5 rounded-md border border-dashed border-pi-gold-400 px-1.5 text-xs font-semibold text-pi-gold-400 hover:bg-white/10"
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
                      className="absolute end-0 top-full z-50 mt-1 flex w-60 flex-col gap-1.5 rounded-xl border border-pi-gold-400/40 bg-card p-2.5 text-xs text-foreground shadow-lg"
                    >
                      <p className="text-[11px] font-semibold text-muted-foreground">
                        Demo · {orders.length} {t("ui.appHeader.orders")}
                      </p>
                      {pendingReset === null ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setPendingReset("seed")}
                            className="rounded-md border border-border bg-background px-2 py-1.5 text-start font-semibold hover:bg-pi-violet-50"
                          >
                            {t("ui.appHeader.loadSampleOrders")}
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingReset("empty")}
                            className="rounded-md border border-border bg-background px-2 py-1.5 text-start font-semibold hover:bg-pi-violet-50"
                          >
                            {t("ui.appHeader.resetDemo0Orders")}
                          </button>
                        </>
                      ) : (
                        <>
                          <span role="alert" className="font-semibold text-pi-gold-700">
                            {pendingReset === "empty"
                              ? t("ui.appHeader.deleteAllDemoOrdersCartBalanceAnd")
                              : t("ui.appHeader.loadThe8SampleOrdersCurrentData")}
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
                              {t("ui.appHeader.yesConfirm")}
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingReset(null)}
                              className="flex-1 rounded-md border border-border bg-background px-2 py-1.5 font-semibold"
                            >
                              {t("ui.appHeader.cancel")}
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
                  className="absolute end-0.5 top-0.5 size-2 rounded-full bg-pi-gold-400 ring-1 ring-pi-violet-900"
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
                  t("ui.appHeader.executionEnvironmentValue1", { value1: envLabel })
                }
                className={cn(
                  "max-w-32 truncate rounded-full border px-1.5 py-px text-[10px] font-bold leading-none",
                  localDemo
                    ? "border-dashed border-pi-gold-400/70 text-pi-gold-400"
                    : "border-white/40 bg-white/15 text-white",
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
            <span dir="ltr" className="whitespace-nowrap font-semibold tabular-nums text-white/90">
              {connected && <span aria-hidden="true">· </span>}
              {t("common.testPi")}
              {!hideFinancialData && <> {formatPi(balance)}</>}
            </span>
          </button>
          {accountOpen && canSignOut && (
            <div
              id="omnidrop-account-menu"
              className="absolute end-0 top-full z-50 mt-1 flex w-60 flex-col gap-1.5 rounded-xl border border-pi-gold-400/40 bg-card p-2.5 text-xs text-foreground shadow-lg"
            >
              <p className="text-[11px] text-muted-foreground">
                {t("ui.appHeader.signsYouOutOnEveryPhoneAnd")}
              </p>
              <button
                type="button"
                disabled={signingOut}
                onClick={() => void signOutEverywhere()}
                className="rounded-md border border-destructive bg-background px-2 py-1.5 text-start font-semibold text-destructive hover:bg-red-50 disabled:opacity-60"
              >
                {signingOut
                  ? t("ui.appHeader.signingOut")
                  : t("ui.appHeader.signOutOnAllDevices")}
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
            <span role="status">{t("ui.appHeader.ordersOutOfSync")}</span>
            <button type="button" onClick={retryCloudSync} className="min-h-9 font-semibold underline">
              {t("ui.appHeader.retryConnection")}
            </button>
          </div>
        )}

        {/* Row 2: every control on one line. */}
        <div className="mt-1.5 flex flex-nowrap items-center justify-between gap-1.5 border-t border-white/15 pt-1.5 text-xs">
          <LanguageSelector compact />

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
                dir="ltr"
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
                aria-label={t("ui.appHeader.rate1InValue1", { value1: currency })}
              />
            </span>
          )}

          {/* City: short name, gold dot = active pilot (hollow = under review). */}
          <span
            className={cn(controlClass, "relative inline-flex min-w-0 shrink items-center gap-1 px-1.5")}
            title={`${city.name} · ${city.country} · ${t("market." + city.regulatoryStatus)} · ${city.marketLabel}`}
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
              {city.name} · {t("market." + city.regulatoryStatus)}
            </span>
            {previewMode && (
              <select
                id="omnidrop-city"
                aria-label={t("ui.appHeader.city")}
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
              {t("ui.appHeader.switchToValue1DemoOrdersAreReset", { value1: getCity(pendingCity).name })}
            </span>
            <button
              type="button"
              onClick={() => switchCity(pendingCity)}
              className="rounded-md border border-pi-gold-400 bg-pi-violet-700 px-2 py-0.5 font-semibold text-white"
            >
              {t("ui.appHeader.yesSwitch")}
            </button>
            <button
              type="button"
              onClick={() => setPendingCity(null)}
              className="rounded-md border border-border bg-background px-2 py-0.5 font-semibold text-foreground"
            >
              {t("ui.appHeader.cancel")}
            </button>
          </div>
        )}
      </div>
    </header>
    </div>
  );
}
