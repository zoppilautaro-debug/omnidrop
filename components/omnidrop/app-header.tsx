"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, MapPin, UserRound, Wallet } from "lucide-react";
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
import { LanguageSelector } from "./language-selector";
import { useTranslation } from "@/lib/i18n";
import { attributes } from "@/lib/i18n/languages";
import { formatAmount, useCurrency, currencyCodes, type CurrencyCode } from "@/lib/currency-context";
import { useNavigationWindow } from "@/contexts/omnidrop-navigation-context";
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
 * CAB-3: header layout, from the role tabs and the role (never from the URL:
 * the role changes inside the same page). Customer and the operators
 * (Merchant, Rider) get two rows: roles, then brand and account. Admin and
 * /admin (no role tabs) keep the full header with its preferences row.
 */
export type HeaderVariant = "customer" | "operator" | "admin";

export function headerVariant(roleTabs: boolean, role: Role): HeaderVariant {
  if (!roleTabs || role === "admin") return "admin";
  return role === "customer" ? "customer" : "operator";
}

/**
 * Demo city switch. The city is saved first: if that fails, the demo orders
 * and the delivery address stay as they are. Otherwise both are reset and
 * the page reloads, so stores, zones, map and currency follow the new city.
 */
export function switchDemoCity(
  next: CityId,
  steps: { save(id: CityId): boolean; reset(): void; forgetAddress(): void; reload(): void },
): boolean {
  if (!steps.save(next)) return false;
  steps.reset();
  steps.forgetAddress();
  steps.reload();
  return true;
}

/**
 * CAB-2: account menu of the compact header. It names the Pi user; Merchant
 * and Rider change their language here, also on the access screen (Customer
 * uses My Profile); a real Pi session can sign out on every device.
 */
export function AccountPanel({
  operator,
  username,
  signOut,
  onEscape,
  note,
}: {
  operator: boolean;
  username: string | null;
  /** Customer of the pilot: what the simulated balance is and is not used for. */
  note?: string;
  signOut: { busy: boolean; error: string | null; run: () => void } | null;
  onEscape: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      id="omnidrop-account-menu"
      role="group"
      aria-label={t("header.account")}
      onKeyDown={(event) => {
        // The language dialog handles its own Escape first (default prevented).
        if (event.key === "Escape" && !event.defaultPrevented) onEscape();
      }}
      className="absolute end-0 top-full z-50 mt-1 flex w-64 flex-col gap-2 rounded-xl border border-pi-gold-400/40 bg-card p-3 text-xs text-foreground shadow-lg"
    >
      {username && (
        <p className="text-muted-foreground">
          {t("header.connected")} · <bdi className="font-semibold text-foreground">@{username}</bdi>
        </p>
      )}
      {note && <p className="rounded-lg bg-pi-gold-100 px-2.5 py-2 text-pi-violet-900">{note}</p>}
      {operator && (
        <div className="flex flex-col gap-1">
          <p className="font-semibold">{t("header.language")}</p>
          <LanguageSelector screen="header/account/language" />
        </div>
      )}
      {signOut && (
        <>
          <p className="text-[11px] text-muted-foreground">
            {t("ui.appHeader.signsYouOutOnEveryPhoneAnd")}
          </p>
          <button
            type="button"
            disabled={signOut.busy}
            onClick={signOut.run}
            className="min-h-11 rounded-md border border-destructive bg-background px-3 text-start font-semibold text-destructive hover:bg-red-50 disabled:opacity-60"
          >
            {signOut.busy ? t("ui.appHeader.signingOut") : t("ui.appHeader.signOutOnAllDevices")}
          </button>
          {signOut.error && (
            <p role="alert" className="font-semibold text-red-700">
              {signOut.error}
            </p>
          )}
        </>
      )}
    </div>
  );
}

/**
 * CAB-3: what moved from the old preferences row into "Demo ▾": the language
 * for Merchant and Rider (there is no real account in Demo) and the city,
 * with its warning, Yes or Cancel, and the reset and reload only after Yes.
 */
export function DemoPreferences({
  operator,
  cityId,
  onSwitchCity,
}: {
  operator: boolean;
  cityId: CityId;
  onSwitchCity: (next: CityId) => boolean;
}) {
  const { t } = useTranslation();
  const [listOpen, setListOpen] = useState(false);
  const [pendingCity, setPendingCity] = useState<CityId | null>(null);
  const [failed, setFailed] = useState(false);
  return (
    <>
      {operator && (
        <div className="flex flex-col gap-1 border-t border-border pt-1.5">
          <p className="text-[11px] font-semibold text-muted-foreground">{t("header.language")}</p>
          <LanguageSelector screen="header/demo/language" />
        </div>
      )}
      <div className="flex flex-col gap-1 border-t border-border pt-1.5">
        <button
          type="button"
          aria-expanded={listOpen}
          aria-controls="omnidrop-demo-cities"
          onClick={() => setListOpen((open) => !open)}
          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-md border border-border bg-background px-2 text-start font-semibold"
        >
          <span className="min-w-0 truncate">
            {t("ui.appHeader.city")} · {getCity(cityId).name}
          </span>
          <ChevronDown
            aria-hidden="true"
            className={cn("size-3.5 shrink-0 transition-transform", listOpen && "rotate-180")}
          />
        </button>
        <div id="omnidrop-demo-cities" hidden={!listOpen}>
          <fieldset className="flex flex-col gap-0.5">
            <legend className="sr-only">{t("ui.appHeader.city")}</legend>
            {CITIES.map((item) => (
              <label
                key={item.id}
                className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 has-checked:bg-pi-violet-100 has-checked:font-semibold has-focus-visible:outline-2 has-focus-visible:outline-pi-violet-700"
              >
                <input
                  type="radio"
                  name="omnidrop-demo-city"
                  value={item.id}
                  checked={(pendingCity ?? cityId) === item.id}
                  onChange={() => {
                    setFailed(false);
                    setPendingCity(isCityId(item.id) && item.id !== cityId ? item.id : null);
                  }}
                  className="size-4 shrink-0 accent-pi-violet-700"
                />
                <span className="min-w-0 flex-1">
                  {item.name} · {item.country}
                </span>
              </label>
            ))}
          </fieldset>
        </div>
        {pendingCity && (
          <div className="flex flex-col gap-1.5">
            <span role="alert" className="font-semibold text-pi-gold-700">
              {t("ui.appHeader.switchToValue1DemoOrdersAreReset", { value1: getCity(pendingCity).name })}
              {failed && <> {t("header.cityNotSaved")}</>}
            </span>
            <span className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setFailed(!onSwitchCity(pendingCity))}
                className="min-h-11 flex-1 rounded-md bg-destructive px-2 font-semibold text-white"
              >
                {t("ui.appHeader.yesSwitch")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPendingCity(null);
                  setFailed(false);
                }}
                className="min-h-11 flex-1 rounded-md border border-border bg-background px-2 font-semibold"
              >
                {t("ui.appHeader.cancel")}
              </button>
            </span>
          </div>
        )}
      </div>
    </>
  );
}

/**
 * App header with the evaluation/demo strip on top. `roleTabs` shows the
 * Customer/Merchant/Rider/Admin switch in that strip (main app); /admin uses
 * the header without it and keeps only "Demo ▾".
 */
export function AppHeader({ roleTabs = false, fixedRole = false }: {
  roleTabs?: boolean;
  /** One of the three Android apps: the same header, without the tabs that change the role. */
  fixedRole?: boolean;
}) {
  const { user, previewMode } = usePiAuth();
  const { balance, sync, cloudSync, retryCloudSync, role, setRole, orders, resetPreviewDemo } = useOmnidrop();
  const [pendingReset, setPendingReset] = useState<"empty" | "seed" | null>(null);
  const { adminPreviewMode, previewAccess, setPreviewAccess } = useSubAccounts();
  // Demo reset also clears Featured Placement requests; the 45 $OMNI per store
  // come back with the order store's reset (its starting balance).
  const { resetMerchantDemoState } = useMerchantOperations();
  // Without Pi preview mode there is no Admin tab and no demo menu.
  const visibleRoleTabs = previewMode ? ROLE_TABS : ROLE_TABS.filter((item) => item !== "admin");
  const showDemoStrip = (roleTabs && !fixedRole) || previewMode;
  const { locale, t } = useTranslation();
  const lang = attributes(locale).lang;
  // CAB-3: Customer, Merchant and Rider drop the preferences row; Admin keeps it.
  const variant = headerVariant(roleTabs, role);
  const compact = variant !== "admin";
  const accountButton = useRef<HTMLButtonElement>(null);
  const { currency, rate, setCurrency, setRate } = useCurrency();
  const [logoFailed, setLogoFailed] = useState(false);
  const connected = user !== null;
  // R10: "Cerrar sesión en todos los dispositivos" (real Pi session only).
  const canSignOut = connected && !previewMode;
  const [accountOpen, setAccountOpen] = useNavigationWindow("header/account");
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
  const localDemo = OMNIDROP_ENV === "demo_local" || previewMode;
  const envLabel = localDemo ? "Demo Local" : t(OMNIDROP_ENV === "pi_mainnet" ? "mainnet.badge" : "ui.appHeader.testnetPilot");

  // Active city, read after mount so the server render (default city) matches.
  const [cityId, setCityId] = useState<CityId>(DEFAULT_CITY_ID);
  const [pendingCity, setPendingCity] = useState<CityId | null>(null);
  const [cityFailed, setCityFailed] = useState(false);
  // Demo data controls stay folded under "Demo ▾" to save vertical space.
  const [demoOpen, setDemoOpen] = useNavigationWindow("header/demo");
  // Compact controls on the violet bar; option lists stay dark-on-white.
  const controlClass =
    "h-7 rounded-md border border-white/25 bg-white/10 text-xs font-semibold text-white focus-within:ring-1 focus-within:ring-pi-gold-400 focus:outline-none focus:ring-1 focus:ring-pi-gold-400 [&_option]:bg-white [&_option]:text-pi-violet-900";
  useEffect(() => {
    setCityId(ACTIVE_CITY.id);
  }, []);
  const city = getCity(cityId);

  /**
   * One city per demo session: save the new city, then reset the demo orders
   * (their coordinates belong to the old city), forget the old delivery
   * address and reload. If the city cannot be saved, nothing is reset.
   */
  function switchCity(next: CityId): boolean {
    return switchDemoCity(next, {
      save: saveActiveCityId,
      reset: () => resetPreviewDemo({ withSamples: false }),
      forgetAddress: () => {
        try {
          window.localStorage.removeItem(DELIVERY_ADDRESS_STORAGE_KEY);
        } catch {
          // The customer can edit the address by hand.
        }
      },
      reload: () => window.location.reload(),
    });
  }

  function toggleAccount() {
    setAccountOpen(!accountOpen);
    setSignOutError(null);
  }

  /** Escape closes the account menu and gives the focus back to its button. */
  function closeAccount() {
    setAccountOpen(false);
    accountButton.current?.focus();
  }

  const signOut = canSignOut
    ? { busy: signingOut, error: signOutError, run: () => void signOutEverywhere() }
    : null;

  /** Logo, brand name and environment badge (stacked, as tall as the logo). */
  function renderBrand(logoSize: 28 | 32) {
    return (
      <div className="flex shrink-0 items-center gap-2">
        {/* Violet square behind the logo: no gap while the PNG loads, icon if it fails. */}
        <span
          className={cn(
            "relative flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-pi-violet-900 ring-1 ring-pi-gold-400/50",
            logoSize === 28 ? "size-7" : "size-8",
          )}
        >
          {logoFailed ? (
            <MapPin className="size-4 text-pi-gold-400" aria-hidden="true" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- local static logo
            <img
              src="/logo-omnidrop.png"
              alt=""
              width={logoSize}
              height={logoSize}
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
        {/* Save state only for screen readers; a gold dot shows when not saved. The demo saves to no account. */}
        {!localDemo && (
          <span className="sr-only" role="status">
            {syncText}
          </span>
        )}
      </div>
    );
  }

  /** Orders out of sync for 30 s: a line with Retry (it may add height). */
  function renderRetry(retryClass: string) {
    return (
      disconnected && showRetry && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md bg-amber-100 px-3 py-1 text-xs text-amber-950">
          <span role="status">{t("ui.appHeader.ordersOutOfSync")}</span>
          <button type="button" onClick={retryCloudSync} className={cn("font-semibold underline", retryClass)}>
            {t("ui.appHeader.retryConnection")}
          </button>
        </div>
      )
    );
  }

  // Customer: Test-Pi balance in the bar; the account menu opens with a real Pi session.
  // Mainnet has no Test-Pi: the account is named instead of the simulated balance.
  const mainnetAccount = OMNIDROP_ENV === "pi_mainnet" && !previewMode;
  // It says "demo balance" over the amount: a purchase paid with Pi does not touch it.
  const demoBalance = (
    <span className="flex min-w-0 flex-col items-start gap-0.5 leading-none">
      <span className="max-w-32 truncate text-[10px] font-semibold text-pi-gold-400">{t("customer.profile.testBalance")}</span>
      <span dir="ltr" className="whitespace-nowrap font-semibold tabular-nums text-white/90">
        {t("common.testPi")}
        {!hideFinancialData && <> {formatAmount(balance, lang)}</>}
      </span>
    </span>
  );
  const balanceText = mainnetAccount
    ? <bdi className="max-w-32 truncate font-semibold">@{user?.username}</bdi>
    : demoBalance;
  const balancePill = "flex min-w-0 items-center gap-1.5 rounded-full border border-pi-gold-400/40 bg-white/10 px-2.5 py-1 text-xs";

  return (
    <div className="sticky top-0 z-30">
      {/* Evaluation/demo strip above the real app header: role tabs + "Demo ▾". */}
      {showDemoStrip && (
        <div className="border-b border-pi-gold-400/30 bg-[#0B241E] pt-[env(safe-area-inset-top)] text-white">
          <div className={cn("mx-auto max-w-md px-3", compact ? "py-0.5" : "py-1")}>
            <div className="flex flex-nowrap items-center gap-1.5">
              {fixedRole ? <span className="flex-1" /> : roleTabs ? (
                <nav aria-label={t("nav.evaluatorLabel")} className="min-w-0 flex-1">
                  <ul
                    className={cn(
                      "grid gap-0.5",
                      previewMode
                        ? "grid-cols-4 min-[360px]:grid-cols-[repeat(4,1fr)]"
                        : "grid-cols-3 min-[360px]:grid-cols-[repeat(3,1fr)]",
                    )}
                  >
                    {visibleRoleTabs.map((tabRole) => {
                      const active = role === tabRole;
                      return (
                        <li key={tabRole} className="min-w-0 min-[360px]:min-w-min">
                          <button
                            type="button"
                            onClick={() => {
                              setPreviewAccess(null);
                              setAccountOpen(false);
                              setDemoOpen(false);
                              if (tabRole !== role) setRole(tabRole);
                            }}
                            aria-current={active ? "page" : undefined}
                            className={cn(
                              "min-h-[44px] w-full break-words hyphens-auto min-[360px]:hyphens-manual rounded-md px-0.5 text-[11px] font-semibold tracking-tight transition-colors focus-visible:outline-2 focus-visible:outline-pi-gold-400",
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
                      setDemoOpen(!demoOpen);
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
                      className="absolute end-0 top-full z-50 mt-1 flex max-h-[calc(100dvh-7rem)] w-60 flex-col gap-1.5 overflow-y-auto overscroll-contain rounded-xl border border-pi-gold-400/40 bg-card p-2.5 text-xs text-foreground shadow-lg"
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
                      {compact && (
                        <DemoPreferences
                          operator={variant === "operator"}
                          cityId={cityId}
                          onSwitchCity={switchCity}
                        />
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
      {compact ? (
        <div className="mx-auto max-w-md px-4">
          {/* CAB-3: one 44 px row, brand and account; no wallet for Merchant or Rider. */}
          <div className="flex min-h-11 items-center justify-between gap-2">
            {renderBrand(28)}
            {variant === "customer" ? (
              canSignOut ? (
                <span className="relative min-w-0">
                  <button
                    ref={accountButton}
                    type="button"
                    aria-expanded={accountOpen}
                    aria-controls="omnidrop-account-menu"
                    aria-label={mainnetAccount ? t("header.account") : `${t("header.account")} · ${t("customer.profile.testBalance")} · ${t("common.testPi")}${hideFinancialData ? "" : ` ${formatAmount(balance, lang)}`}`}
                    onClick={toggleAccount}
                    className="flex min-h-11 min-w-0 max-w-full items-center rounded-full focus-visible:outline-2 focus-visible:outline-pi-gold-400"
                  >
                    <span className={balancePill}>
                      {mainnetAccount
                        ? <UserRound className="size-3.5 shrink-0 text-pi-gold-400" aria-hidden="true" />
                        : <Wallet className="size-3.5 shrink-0 text-pi-gold-400" aria-hidden="true" />}
                      {balanceText}
                    </span>
                  </button>
                  {accountOpen && (
                    <AccountPanel
                      operator={false}
                      note={mainnetAccount ? undefined : t("customer.courier.pilotBalance")}
                      username={user?.username ?? null}
                      signOut={signOut}
                      onEscape={closeAccount}
                    />
                  )}
                </span>
              ) : (
                <span className="flex min-h-11 min-w-0 items-center">
                  <span className={balancePill}>
                    <Wallet className="size-3.5 shrink-0 text-pi-gold-400" aria-hidden="true" />
                    {balanceText}
                  </span>
                </span>
              )
            ) : (
              // Merchant and Rider: Account (language, session); in Demo, "Demo ▾" holds the language.
              !previewMode && (
                <span className="relative shrink-0">
                  <button
                    ref={accountButton}
                    type="button"
                    aria-expanded={accountOpen}
                    aria-controls="omnidrop-account-menu"
                    aria-label={t("header.account")}
                    onClick={toggleAccount}
                    className="flex size-11 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-pi-gold-400"
                  >
                    <span className="flex size-9 items-center justify-center rounded-full border border-white/30 bg-white/10">
                      <UserRound className="size-5" aria-hidden="true" />
                    </span>
                  </button>
                  {accountOpen && (
                    <AccountPanel
                      operator
                      username={user?.username ?? null}
                      signOut={signOut}
                      onEscape={closeAccount}
                    />
                  )}
                </span>
              )
            )}
          </div>
          {disconnected && showRetry && <div className="pb-2">{renderRetry("min-h-11")}</div>}
        </div>
      ) : (
      <div className="mx-auto max-w-md px-4 pb-1.5 pt-1.5">
        {/* Row 1: brand and one wallet pill. */}
        <div className="flex items-center justify-between gap-2">
          {renderBrand(32)}

          {/* R10: with a real Pi session the chip opens "Cerrar sesión en todos los dispositivos". */}
          <span className="relative min-w-0">
          <button
            type="button"
            disabled={!canSignOut}
            aria-expanded={canSignOut ? accountOpen : undefined}
            aria-controls={canSignOut ? "omnidrop-account-menu" : undefined}
            onClick={toggleAccount}
            className="flex min-w-0 max-w-full items-center gap-1.5 rounded-full border border-pi-gold-400/40 bg-white/10 py-0.5 pl-2 pr-2.5 text-xs disabled:cursor-default"
            aria-label={`${t("header.account")} · ${connected ? `@${user?.username}` : t("header.preview")}`}
          >
            <Wallet className="size-3.5 shrink-0 text-pi-gold-400" aria-hidden="true" />
            {/* Real Pi user: "@user · Test-Pi 40.00". Demo: only "Test-Pi 40.00". Always marked as a demo balance. */}
            {connected && (
              <>
                <bdi className="max-w-24 truncate font-semibold">@{user?.username}</bdi>
                <span aria-hidden="true">·</span>
              </>
            )}
            {demoBalance}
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

        {renderRetry("min-h-9")}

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
            title={`${city.name} · ${city.country} · ${t("market." + city.regulatoryStatus)}`}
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
                  setCityFailed(false);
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
              {cityFailed && <> {t("header.cityNotSaved")}</>}
            </span>
            <button
              type="button"
              onClick={() => setCityFailed(!switchCity(pendingCity))}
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
      )}
    </header>
    </div>
  );
}
