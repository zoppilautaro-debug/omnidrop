"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/lib/i18n";
import { BACK_BUTTON, BrandCover, BrandEnd, COVER_BUTTON } from "@/components/omnidrop/splash-screen";
import { ANDROID_APPS } from "@/lib/omnidrop/android-apps";
import { useBrandReady } from "@/lib/omnidrop/brand-cover";
import {
  callDeviceLink,
  LINK_KEY_EVENT,
  readPendingLink,
  redeemLink,
  savePendingLink,
  startLink,
  type LinkAnswer,
  type PendingLink,
} from "@/lib/omnidrop/device-link";
import { inPiBrowser, isNativeApp, linkedAddress, linksInOneTap, nativeRole, NATIVE_GPS, openApp, piBrowserLink } from "@/lib/omnidrop/native-app";
import { useServerRole } from "@/lib/omnidrop/server-role";
import { isTestnetEnv } from "@/lib/system-config";
import { SESSION_CHECK, usePiAuth } from "@/contexts/pi-auth-context";

const CARD = "space-y-3 rounded-2xl border bg-card p-4 text-sm shadow-sm";
const LINK = "flex min-h-11 w-full items-center justify-center rounded-lg border px-4 py-2.5 text-center font-semibold hover:bg-secondary";
const MAIN = "flex min-h-11 w-full items-center justify-center rounded-lg bg-primary px-4 py-2.5 text-center font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60";
const ASK = "text-2xl font-bold leading-tight [overflow-wrap:anywhere]";
const POLL_MS = 3_000;
/** Just back from Pi Browser, behind the logo; and how many "not yet" before the button shows again. */
const RETURN_POLL_MS = 1_000;
const RETURN_ASKS = 2;
/** Pi Browser did not open: the button is there again. */
const LEAVE_MS = 3_000;
/** Pi Browser opens the question by itself with this: "1" to type the code, or the code of an app from v1.5.0. */
const LINK_PARAM = "link";
const CODE_IN_LINK = /^[A-HJKMNP-Z2-9]{6}$/;

const appName = (app: LinkAnswer["app"]) => ANDROID_APPS[app ?? "customer"].name;
const linkError = (answer: LinkAnswer) =>
  answer.http === 404 ? "nativeApp.linkExpired" : answer.http === 429 ? "pilotAccess.wait" : "common.notConfirmed";

/** The phone's GPS screen, from the installed app. The customer and Comercios apps have none. */
export function NativeGpsLink() {
  const { t } = useTranslation();
  const app = nativeRole();
  if (app && app !== "rider") return null;
  return <a href={NATIVE_GPS} className={LINK}>{t("nativeApp.gps")}</a>;
}

/** The app opens Pi Browser with its code (up to v1.4 it only shows it) and waits for the yes. */
function LinkAccount({ onLinked }: { onLinked: () => void }) {
  const { t } = useTranslation();
  const { reinitialize } = usePiAuth();
  const [link, setLink] = useState<PendingLink | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** The way to Pi Browser and back, set when leaving: this card is never the first thing seen on the way back. */
  const [crossing, setCrossing] = useState<"leaving" | "returning" | null>(null);

  // Back from Pi Browser: the same code goes on, now with the key of the yes.
  useEffect(() => {
    const read = () => {
      const pending = readPendingLink();
      setLink(pending);
      if (pending?.key) setCrossing("returning");
    };
    read();
    window.addEventListener(LINK_KEY_EVENT, read);
    return () => window.removeEventListener(LINK_KEY_EVENT, read);
  }, []);

  useEffect(() => {
    if (crossing !== "leaving" || busy) return;
    const onLeave = () => setCrossing("returning");
    document.addEventListener("visibilitychange", onLeave);
    const timer = window.setTimeout(() => document.visibilityState === "visible" && setCrossing(null), LEAVE_MS);
    return () => {
      document.removeEventListener("visibilitychange", onLeave);
      window.clearTimeout(timer);
    };
  }, [crossing, busy]);

  useEffect(() => {
    if (!link) return;
    let notYet = 0;
    let stopped = false;
    let asking = false;
    const finish = (message: string | null) => {
      stopped = true;
      savePendingLink(null);
      setLink(null);
      setNotice(message);
      setCrossing(null);
    };
    const ask = async () => {
      // With the key it asks at once: the app is on its way to the front.
      if (stopped || asking || (!link.key && document.visibilityState !== "visible")) return;
      if (Date.now() >= link.expiresAt) return finish("nativeApp.linkExpired");
      asking = true;
      const answer = await redeemLink(link);
      asking = false;
      // Even if the key arrived meanwhile: the session is already here.
      if (answer.status === "linked") {
        finish(null);
        onLinked();
        void reinitialize();
      } else if (!stopped && (answer.http === 403 || answer.http === 404)) finish("nativeApp.linkExpired");
      // Back without a yes: the button again.
      else if (!stopped && crossing === "returning" && answer.status === "pending" && (notYet += 1) >= RETURN_ASKS) setCrossing(null);
    };
    void ask();
    const timer = window.setInterval(ask, crossing === "returning" ? RETURN_POLL_MS : POLL_MS);
    document.addEventListener("visibilitychange", ask);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", ask);
    };
    // One wait per code; reinitialize changes on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link, crossing]);

  async function start() {
    setBusy(true);
    setNotice(null);
    if (linksInOneTap()) setCrossing("leaving");
    const next = await startLink().catch(() => null);
    setBusy(false);
    setLink(next);
    if (!next) {
      setNotice("common.notConfirmed");
      setCrossing(null);
    }
    // Still the same tap. If the server took too long Android asks for another one: the button is there.
    else if (linksInOneTap()) window.location.href = question(next);
  }

  const question = ({ code }: PendingLink) => piBrowserLink(`/?${LINK_PARAM}=${linksInOneTap() ? code : 1}`);
  const typed = link && (
    <>
      <p>{t("nativeApp.linkSteps")}</p>
      <p dir="ltr" className="rounded-lg bg-secondary py-3 text-center font-mono text-3xl font-bold tracking-[0.2em]">{link.code}</p>
    </>
  );

  if (crossing) {
    return (
      <BrandCover status={t(crossing === "leaving" ? "handoff.opening" : "ui.authLoadingScreen.connectingToPi")}>
        {crossing === "returning" && <button type="button" className={COVER_BUTTON} onClick={() => setCrossing(null)}>{t("picker.close")}</button>}
      </BrandCover>
    );
  }
  return (
    <section aria-labelledby="entry-pi" className={CARD}>
      <h2 id="entry-pi" className="text-lg font-bold">{t("nativeApp.linkTitle")}</h2>
      {link ? (
        <>
          {linksInOneTap()
            ? <p role="status">{t("nativeApp.linkWaiting", { button: t("handoff.back", { app: appName(nativeRole() ?? undefined) }) })}</p>
            : typed}
          <a href={question(link)} onClick={() => setCrossing("leaving")} className={MAIN}>{t("nativeApp.continue")}</a>
          {linksInOneTap() && (
            <details>
              <summary className="flex min-h-11 cursor-pointer items-center font-medium underline underline-offset-4">{t("nativeApp.linkManual")}</summary>
              <div className="space-y-3 pt-1">
                {typed}
                <a href={piBrowserLink(`/?${LINK_PARAM}=1`)} className={LINK}>{t("nativeApp.continue")}</a>
              </div>
            </details>
          )}
        </>
      ) : (
        <>
          <p>{t("nativeApp.linkAbout")}</p>
          {notice && <p role="alert" className="font-semibold text-destructive">{t(notice)}</p>}
          <button type="button" disabled={busy} onClick={() => void start()} className={MAIN}>{t("nativeApp.linkTitle")}</button>
        </>
      )}
      <NativeGpsLink />
    </section>
  );
}

const RETRY_MS = 10_000;

/** First screen inside OmniDrop for Android, next to the demo. */
export function NativeEntry() {
  const { t } = useTranslation();
  const { authMessage, hasError, reinitialize } = usePiAuth();
  /** Just linked: the logo goes on until the store is there. */
  const [linked, setLinked] = useState(false);
  // Opened without signal: the session is still there, so it goes on by itself when the signal is back.
  useEffect(() => {
    if (!hasError) return;
    const retry = () => {
      if (document.visibilityState === "visible") void reinitialize();
    };
    const timer = window.setInterval(retry, RETRY_MS);
    window.addEventListener("online", retry);
    document.addEventListener("visibilitychange", retry);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", retry);
      document.removeEventListener("visibilitychange", retry);
    };
    // reinitialize changes on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasError]);
  if (hasError) {
    return (
      <section className={CARD}>
        <p role="alert">{t("ui.appHeader.noConnectionToOmniDrop")}</p>
        <button type="button" onClick={() => void reinitialize()} className={MAIN}>{t("ui.authLoadingScreen.retryConnection")}</button>
        <NativeGpsLink />
      </section>
    );
  }
  if (authMessage === SESSION_CHECK && linked) return <BrandCover status={t("ui.authLoadingScreen.connectingToPi")} />;
  if (authMessage === SESSION_CHECK) return <p role="status" className={CARD}>{t("ui.authLoadingScreen.connectingToPi")}</p>;
  return <LinkAccount onLinked={() => setLinked(true)} />;
}

/** Pi Browser: the code shown by the app, then the explicit yes with the account and the phone. */
function LinkForm() {
  const { t } = useTranslation();
  const [code, setCode] = useState("");
  const [device, setDevice] = useState<{ name: string; username: string } | null>(null);
  const [done, setDone] = useState<LinkAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function send(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const answer = await callDeviceLink({ action: device ? "approve" : "preview", code });
    setBusy(false);
    if (!answer.ok) {
      setDevice(null);
      return setError(linkError(answer));
    }
    if (device) return setDone(answer);
    setDevice({ name: answer.device ?? "Android", username: answer.username ?? "" });
  }

  if (done) return <p role="status" className="font-semibold">{t("nativeApp.linkDone", { app: appName(done.app) })}</p>;
  return (
    <form onSubmit={send} className="min-w-0 space-y-3">
      {device ? (
        <>
          <p className="[overflow-wrap:anywhere]">{t("nativeApp.linkConfirm", { username: device.username, device: device.name })}</p>
          <p dir="ltr" className="text-center font-mono text-xl font-bold tracking-[0.2em]">{code}</p>
          <Button type="submit" disabled={busy} className="min-h-11 w-full">{t("ui.appHeader.yesConfirm")}</Button>
          <Button type="button" variant="outline" disabled={busy} className="min-h-11 w-full" onClick={() => { setDevice(null); setCode(""); }}>
            {t("ui.appHeader.cancel")}
          </Button>
        </>
      ) : (
        <>
          <label className="flex flex-col gap-2">
            {t("nativeApp.linkEnter")}
            <input value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} required maxLength={8} dir="ltr"
              autoComplete="off" autoCapitalize="characters" spellCheck={false}
              className="w-full min-w-0 rounded-lg border border-border bg-background px-3 py-2.5 text-center font-mono text-xl tracking-[0.2em]" />
          </label>
          {error && <p role="alert" className="font-semibold text-destructive">{t(error)}</p>}
          <Button type="submit" disabled={busy} className="min-h-11 w-full">{t("nativeApp.linkTitle")}</Button>
        </>
      )}
    </form>
  );
}

/** The code came in the address: one question, and with the yes this phone goes back to the app by itself. */
function LinkQuestion({ code, onClose }: { code: string; onClose: () => void }) {
  const { t } = useTranslation();
  const [asked, setAsked] = useState<LinkAnswer | null>(null);
  const [back, setBack] = useState<string | null>(null);
  /** Gone to the app: only the logo stays here. Pi Browser shows this page again before the next one the app opens. */
  const [gone, setGone] = useState(false);
  const [busy, setBusy] = useState(false);
  // The logo stays until there is something to read.
  useBrandReady(asked !== null);

  async function send(action: "preview" | "approve") {
    setBusy(true);
    const answer = await callDeviceLink({ action, code, via: "link" });
    setBusy(false);
    setAsked(answer);
    if (!answer.app || !answer.key) return;
    const address = linkedAddress(answer.app, answer.key);
    setBack(address);
    openApp(address);
  }
  useEffect(() => void send("preview"), []);

  // Here again after the yes: with the app already linked nothing is left to do. If not, its button stays.
  useEffect(() => {
    if (!back) return;
    const look = async () => {
      if (document.visibilityState !== "visible") return setGone(true);
      if ((await callDeviceLink({ action: "preview", code })).http === 404) onClose();
      else setGone(false);
    };
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [back]);

  if (!asked) return <p role="status">{t("common.loading")}</p>;
  const app = appName(asked.app);
  if (back) {
    return gone ? <BrandCover /> : (
      <BrandEnd message={t("nativeApp.linkDone", { app })}>
        <a href={back} className={BACK_BUTTON}>{t("handoff.back", { app })}</a>
        <button type="button" onClick={onClose} className="min-h-11 px-4 font-semibold underline underline-offset-4">{t("picker.close")}</button>
      </BrandEnd>
    );
  }
  return (
    <>
      {asked.ok ? (
        <>
          <h1 className={ASK}>{t("nativeApp.linkAsk", { app, username: asked.username ?? "" })}</h1>
          <p className="text-muted-foreground">{t("nativeApp.linkCheck", { app })}</p>
          <p dir="ltr" className="text-xs text-muted-foreground">{asked.device}</p>
        </>
      ) : (
        <p role="alert" className="font-semibold text-destructive">{t(linkError(asked))}</p>
      )}
      <button type="button" disabled={busy} onClick={() => void send(asked.ok ? "approve" : "preview")} className={`${MAIN} min-h-14 text-lg`}>
        {t(asked.ok ? "ui.appHeader.yesConfirm" : "ui.authLoadingScreen.retryConnection")}
      </button>
      <button type="button" disabled={busy} onClick={onClose} className={LINK}>{t("ui.appHeader.cancel")}</button>
    </>
  );
}

/** Up to v1.4, or the plan B of the app: the code is typed. */
function LinkTyped({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  useBrandReady(true);
  return (
    <>
      <h1 className={ASK}>{t("nativeApp.linkTitle")}</h1>
      <LinkForm />
      <button type="button" onClick={onClose} className={LINK}>{t("picker.close")}</button>
    </>
  );
}

/** "/?link=...", opened by the app in Pi Browser: after signing in, only the question, before the store. */
export function LinkFromApp({ children }: { children: ReactNode }) {
  const { previewMode } = usePiAuth();
  // Read once: this mounts when the person is already signed in.
  const [code, setCode] = useState(() =>
    isTestnetEnv() && !isNativeApp() ? new URLSearchParams(window.location.search).get(LINK_PARAM) : null);
  if (code === null || previewMode) return <>{children}</>;
  const close = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete(LINK_PARAM);
    window.history.replaceState(window.history.state, "", url);
    setCode(null);
  };
  return (
    <main data-link-question className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-center justify-center gap-4 bg-background px-6 pb-[var(--omni-bottom-safe)] text-center">
      {/* eslint-disable-next-line @next/next/no-img-element -- local static logo */}
      <img src="/logo-omnidrop.png" alt="" width={80} height={80} className="size-20 rounded-2xl" />
      {CODE_IN_LINK.test(code) ? <LinkQuestion code={code} onClose={close} /> : <LinkTyped onClose={close} />}
    </main>
  );
}

const BANNER_KEY = "omnidrop_app_banner_closed";

function offersApp(): boolean {
  if (typeof window === "undefined" || !isTestnetEnv() || isNativeApp() || !/Android/i.test(navigator.userAgent)) return false;
  try {
    return window.localStorage.getItem(BANNER_KEY) !== "1";
  } catch {
    return true;
  }
}

/**
 * Home on Android, only in the pilot: the optional app, until it is closed. The Mainnet address offers it in
 * My Profile alone (AndroidAppCard): the listing rules of Pi ask not to send people to other sites.
 */
export function AndroidAppBanner() {
  const { t } = useTranslation();
  // Decided while Home is drawn, never after it: Home only exists on the phone, once signed in.
  const [show, setShow] = useState(offersApp);
  if (!show) return null;
  return (
    <aside className="flex items-center gap-2 rounded-2xl border border-pi-violet-700/15 bg-pi-violet-100 py-1.5 ps-2 text-pi-violet-900">
      {/* eslint-disable-next-line @next/next/no-img-element -- local static logo */}
      <img src="/logo-omnidrop.png" alt="" width={36} height={36} className="size-9 shrink-0 rounded-xl" />
      <p className="min-w-0 flex-1 text-sm font-bold leading-tight">
        {ANDROID_APPS.customer.name}
        <span className="block text-xs font-medium text-pi-violet-700/80">{t("ui.appHeader.testnetPilot")}</span>
      </p>
      <a href={ANDROID_APPS.customer.url} target="_blank" rel="noopener noreferrer"
        className="flex min-h-11 max-w-[42%] shrink-0 items-center rounded-xl bg-pi-violet-700 px-3 text-center text-xs font-bold leading-tight text-white hover:bg-pi-violet-600">
        {t("rider.apk.download")}
      </a>
      <button
        type="button"
        aria-label={t("picker.close")}
        className="flex h-11 w-9 shrink-0 items-center justify-center text-base text-pi-violet-700"
        onClick={() => {
          setShow(false);
          try {
            window.localStorage.setItem(BANNER_KEY, "1");
          } catch {
            // Storage blocked: it comes back next time.
          }
        }}
      >
        <span aria-hidden="true">✕</span>
      </button>
    </aside>
  );
}

/** Who works in /admin. The Propietario is "admin" on the server; "owner" there is only the owner of a store. */
const STAFF = ["admin", "moderator", "support"];

/**
 * Customer profile. In Pi Browser on Android: the optional app, folded, and its
 * code. In Mainnet, where nothing else offers it: in any browser, and saying that
 * it works with the Testnet pilot. In the app, which has no address bar: the way
 * to /admin for the staff (the server decides there again).
 */
export function AndroidAppCard() {
  const { t } = useTranslation();
  const { previewMode } = usePiAuth();
  const native = isNativeApp();
  // /admin stays in Pi Browser, out of the three apps.
  const server = useServerRole(native && !nativeRole() && !previewMode);
  if (native) {
    return server.status === "ready" && STAFF.includes(server.role) ? <a href="/admin" className={LINK}>{t("nav.admin")}</a> : null;
  }
  const agent = typeof navigator === "undefined" ? "" : navigator.userAgent;
  const pilot = isTestnetEnv();
  if (!/Android/i.test(agent) || (pilot && previewMode && !/PiBrowser/i.test(agent))) return null;
  return (
    <details className="rounded-2xl border border-border bg-card p-4 text-sm">
      <summary className="cursor-pointer font-medium">{t("nativeApp.download", { app: ANDROID_APPS.customer.name })} · v{ANDROID_APPS.customer.version}{!pilot && ` · ${t("ui.appHeader.testnetPilot")}`}</summary>
      <div className="mt-3 space-y-3">
        <p className="text-muted-foreground">{t("nativeApp.optional")}</p>
        <a href={ANDROID_APPS.customer.url} target="_blank" rel="noopener noreferrer" className={LINK}>
          {t("rider.apk.download")}
        </a>
        <p dir="ltr" className="break-all text-start font-mono text-xs text-muted-foreground">SHA-256: {ANDROID_APPS.customer.sha256}</p>
        {!previewMode && pilot && <LinkForm />}
      </div>
    </details>
  );
}

/**
 * Last in the customer profile, only for who works in /admin (the server decides there
 * again): no address to type and, as the page does not load again, no second Pi sign-in.
 */
export function AdminPanelLink() {
  const { t } = useTranslation();
  const { previewMode } = usePiAuth();
  // /admin stays in Pi Browser, out of the three apps.
  const server = useServerRole(!previewMode && !isNativeApp());
  if (server.status !== "ready" || !STAFF.includes(server.role)) return null;
  return (
    <Link href="/admin" className={`${MAIN} gap-2`}>
      <ShieldCheck aria-hidden size={20} className="shrink-0" />
      {t("admin.dashboardTitle")}
    </Link>
  );
}
