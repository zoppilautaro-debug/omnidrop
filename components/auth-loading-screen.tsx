"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Bike, ChevronRight, MapPin, ShoppingBasket, Store } from "lucide-react";
import { EvaluatorGuide } from "@/components/omnidrop/evaluator-guide";
import { NativeEntry } from "@/components/omnidrop/native-entry";
import { LanguageSelector } from "@/components/omnidrop/language-selector";
import { FoodPhoto } from "@/components/omnidrop/store-menu";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { useTranslation } from "@/lib/i18n";
import { formatLocale } from "@/lib/i18n/languages";
import { persistPreference } from "@/lib/i18n/resolve";
import { useBrandHeld, useBrandReady } from "@/lib/omnidrop/brand-cover";
import { CATEGORY_THEMES, STORE_COVER_PHOTO } from "@/lib/omnidrop/category-theme";
import { inPiBrowser, useNativeApp, useNativeRole } from "@/lib/omnidrop/native-app";
import { ANDROID_APPS } from "@/lib/omnidrop/android-apps";
import { isMainnetBlocked } from "@/lib/system-config";

const subscribeNone = () => () => undefined;
/** By the Android app, to pay or to link (as in app/layout.tsx): the demo has no place here. */
const sentByApp = () => /[?&](handoff|link)=/.test(window.location.search);

const CARD = "space-y-3 rounded-2xl border bg-card p-4 text-sm shadow-sm";
/** Each side of the demo. Merchant and Rider have their own address, which opens on them. */
const SIDES = [
  { role: "customer", href: null, Icon: ShoppingBasket },
  { role: "merchant", href: "/merchant?demo=1", Icon: Store },
  { role: "rider", href: "/rider?demo=1", Icon: Bike },
] as const;
const SIDE = "relative flex min-h-24 min-w-0 flex-col justify-between gap-2 overflow-hidden rounded-2xl border border-pi-gold-400/60 bg-linear-to-br from-pi-violet-900 via-pi-violet-900 to-pi-violet-700 px-2 py-3 text-start text-white min-[360px]:px-3 shadow-sm transition-transform active:scale-[0.98]";

/**
 * First screen, in the phone's language and with the look of Home: two ways in, never
 * mixed. The free Demo Local, and the account: Pi Browser signs in by itself and says
 * how it goes; anywhere else it waits for the button (contexts/pi-auth-context.tsx).
 */
export function AuthLoadingScreen() {
  const { authMessage, hasError, enterPreviewMode, reinitialize } = usePiAuth();
  const { locale, t } = useTranslation();
  const [slow, setSlow] = useState(false);
  const blocked = isMainnetBlocked();
  const nativeApp = useNativeApp();
  const appRole = useNativeRole();
  const sent = useSyncExternalStore(subscribeNone, sentByApp, () => false);
  // The logo stays while it signs in. This screen is for who has no account linked, or no signal.
  const held = useBrandHeld();
  useBrandReady(hasError || authMessage === "");
  /** Outside Pi Browser, until the person asks to sign in. */
  const idle = !nativeApp && !hasError && authMessage === "";

  useEffect(() => {
    if (hasError || idle) return;
    const timer = window.setTimeout(() => setSlow(true), 8000);
    return () => window.clearTimeout(timer);
  }, [hasError, idle]);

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
  const side = (role: string, Icon: typeof Bike) => (
    <>
      <span aria-hidden="true" className="pointer-events-none absolute -end-5 -top-5 size-16 rounded-full border border-pi-gold-400/45" />
      <Icon className="relative size-6 text-pi-gold-400" aria-hidden="true" />
      <span className="relative block text-xs font-bold leading-tight [overflow-wrap:anywhere] min-[360px]:text-sm">{t(`nav.${role}`)}</span>
    </>
  );

  if (held) {
    return (
      <main className="min-h-dvh bg-pi-violet-900">
        {/* Over the logo, only when it takes a while. */}
        <p role="status" style={{ animation: "omni-late 300ms 1.5s both" }}
          className="fixed inset-x-0 bottom-[calc(var(--omni-bottom-safe)+4.5rem)] z-[5001] px-6 text-center font-semibold text-white">
          {t("ui.authLoadingScreen.connectingToPi")}
        </p>
      </main>
    );
  }

  const demo = !sent && (
    <section aria-labelledby="entry-demo" className={CARD}>
      <h2 id="entry-demo" className="text-lg font-extrabold text-pi-violet-900">Demo Local</h2>
      {nativeApp ? (
        <dl>{access(appRole ? [appRole] : ["customer", "merchant", "rider"], t("ui.authLoadingScreen.freeAccess"))}</dl>
      ) : (
        <>
          <p>{t("ui.authLoadingScreen.freeAccess")}</p>
          <div className="grid grid-cols-3 gap-2">
            {SIDES.map(({ role, href, Icon }) => href
              ? <a key={role} href={href} onClick={() => persistPreference(undefined, locale)} className={SIDE}>{side(role, Icon)}</a>
              : <button key={role} type="button" onClick={openDemo} className={SIDE}>{side(role, Icon)}</button>)}
          </div>
        </>
      )}
      <button type="button" onClick={openDemo}
        className={nativeApp
          ? "w-full rounded-xl border px-4 py-3 text-base font-semibold hover:bg-secondary"
          : "flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border border-[#FCE6BC] bg-[linear-gradient(135deg,#F3D49B_0%,#D49642_48%,#B57324_100%)] px-4 py-3 text-lg font-extrabold text-[#1C140A] shadow-md active:scale-[0.99]"}>
        {t("ui.authLoadingScreen.openDemo")}
        {!nativeApp && <ChevronRight className="size-5 rtl:-scale-x-100" aria-hidden="true" />}
      </button>
      <p className="text-xs text-muted-foreground">
        {t("ui.authLoadingScreen.inTheDemoYouCanPlaceAn")}
      </p>
    </section>
  );

  return (
    <main className="min-h-dvh bg-background">
      <header className="relative mx-auto max-w-md overflow-hidden rounded-b-[28px] border-b-2 border-pi-gold-400/50 bg-pi-violet-900 text-white shadow-lg">
        <span aria-hidden="true" className="absolute inset-0">
          <FoodPhoto photo={STORE_COVER_PHOTO.risebake} theme={CATEGORY_THEMES.bakery} width={800} height={640} className="size-full" iconClassName="hidden" />
          <span className="absolute inset-0 bg-linear-to-b from-pi-violet-900/90 via-pi-violet-900/40 to-pi-violet-900/80" />
        </span>
        <div className="relative px-4 pb-12 pt-[calc(0.75rem+env(safe-area-inset-top))]">
          <div className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element -- local static logo */}
            <img src="/logo-omnidrop.png" alt="" width={44} height={44} className="size-11 shrink-0 rounded-full border border-pi-gold-400/60" />
            <h1 className="min-w-0 flex-1 text-2xl font-extrabold tracking-tight">
              {appRole ? ANDROID_APPS[appRole].name : <>OmniDrop <span className="text-pi-gold-400">π</span></>}
            </h1>
            <LanguageSelector compact />
          </div>
          <p className="mt-16 text-balance text-[1.65rem] font-extrabold leading-[1.15] drop-shadow">{t("ui.authLoadingScreen.tagline")}</p>
          <p className="mt-2 flex items-center gap-1.5 text-sm font-semibold text-white/90">
            <MapPin aria-hidden="true" className="size-4 shrink-0 text-pi-gold-400" />
            <span>Mar del Plata, {new Intl.DisplayNames([formatLocale(locale)], { type: "region" }).of("AR")}</span>
          </p>
        </div>
      </header>
      <div className="relative mx-auto -mt-6 flex max-w-md flex-col gap-4 px-4 pb-[calc(1.5rem+var(--omni-bottom-safe))]">
        {/* The app is for using it with an account: linking goes first. In a browser, the demo does. */}
        {!nativeApp && demo}
        {nativeApp ? <NativeEntry /> : (
        <section aria-labelledby="entry-pilot" className={CARD}>
          <h2 id="entry-pilot" className="text-lg font-extrabold text-pi-violet-900">
            {blocked ? t("mainnet.badge") : t("ui.authLoadingScreen.testnetPilot")}
          </h2>
          {blocked && <p>{t("mainnet.login")}</p>}
          {(!idle || !blocked) && (
            <p role="status">
              {idle
                ? t("ui.authLoadingScreen.pilotInPiBrowser")
                : hasError
                  ? `${t("ui.authLoadingScreen.weCouldnTConnectToPi")}${blocked ? "" : ` ${t("ui.authLoadingScreen.pilotInPiBrowser")}`}`
                  : slow
                    ? t("ui.authLoadingScreen.connectingToPiIsTakingLongerThan")
                    : t("ui.authLoadingScreen.connectingToPi")}
            </p>
          )}
          {(idle || slow || hasError) && (
            <button type="button" onClick={() => (idle || (hasError && !inPiBrowser()) ? void reinitialize() : window.location.reload())}
              className="min-h-12 w-full rounded-xl border border-pi-violet-700 px-4 py-2.5 text-base font-semibold text-pi-violet-700 hover:bg-secondary">
              {t(idle ? "ui.authLoadingScreen.signInWithPi" : "ui.authLoadingScreen.retryConnection")}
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
        {nativeApp && demo}
        {!appRole && !sent && <EvaluatorGuide />}
        <p className="flex flex-wrap justify-center gap-x-5 gap-y-1 text-xs font-semibold text-pi-violet-700 underline underline-offset-4">
          <Link href="/privacy">{t("legal.terms.text41")}</Link>
          <Link href="/terms">{t("legal.privacy.text42")}</Link>
        </p>
      </div>
    </main>
  );
}
