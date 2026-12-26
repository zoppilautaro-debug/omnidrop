"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useTranslation } from "@/lib/i18n";
import { ANDROID_APPS } from "@/lib/omnidrop/android-apps";
import { callDeviceLink, readPendingLink, savePendingLink, startLink, type PendingLink } from "@/lib/omnidrop/device-link";
import { isNativeApp, nativeRole, NATIVE_GPS, piBrowserLink } from "@/lib/omnidrop/native-app";
import { useServerRole } from "@/lib/omnidrop/server-role";
import { isTestnetEnv } from "@/lib/system-config";
import { SESSION_CHECK, usePiAuth } from "@/contexts/pi-auth-context";

const CARD = "space-y-3 rounded-xl border p-4 text-sm";
const LINK = "flex min-h-11 w-full items-center justify-center rounded-lg border px-4 py-2.5 text-center font-semibold hover:bg-secondary";
const MAIN = "flex min-h-11 w-full items-center justify-center rounded-lg bg-primary px-4 py-2.5 text-center font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60";
const POLL_MS = 3_000;
/** Pi Browser opens the question by itself with this. The code is never in a link: the person types it. */
export const LINK_PARAM = "link";

/** The phone's GPS screen, from the installed app. The customer and Comercios apps have none. */
export function NativeGpsLink() {
  const { t } = useTranslation();
  const app = nativeRole();
  if (app && app !== "rider") return null;
  return <a href={NATIVE_GPS} className={LINK}>{t("nativeApp.gps")}</a>;
}

/** The app shows a code and waits for the yes given in Pi Browser. */
function LinkAccount() {
  const { t } = useTranslation();
  const { reinitialize } = usePiAuth();
  const [link, setLink] = useState<PendingLink | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Back from Pi Browser after Android closed the page: the same code goes on.
  useEffect(() => setLink(readPendingLink()), []);

  useEffect(() => {
    if (!link) return;
    let stopped = false;
    let asking = false;
    const finish = (message: string | null) => {
      stopped = true;
      savePendingLink(null);
      setLink(null);
      setNotice(message);
    };
    const ask = async () => {
      if (stopped || asking || document.visibilityState !== "visible") return;
      if (Date.now() >= link.expiresAt) return finish("nativeApp.linkExpired");
      asking = true;
      const answer = await callDeviceLink({ action: "redeem", code: link.code, verifier: link.verifier });
      asking = false;
      if (stopped) return;
      if (answer.status === "linked") {
        finish(null);
        void reinitialize();
      } else if (answer.http === 403 || answer.http === 404) finish("nativeApp.linkExpired");
    };
    void ask();
    const timer = window.setInterval(ask, POLL_MS);
    document.addEventListener("visibilitychange", ask);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", ask);
    };
    // One wait per code; reinitialize changes on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link]);

  async function start() {
    setBusy(true);
    setNotice(null);
    const next = await startLink().catch(() => null);
    setBusy(false);
    setLink(next);
    if (!next) setNotice("common.notConfirmed");
  }

  return (
    <section aria-labelledby="entry-pi" className={CARD}>
      <h2 id="entry-pi" className="text-lg font-bold">{t("nativeApp.linkTitle")}</h2>
      {link ? (
        <>
          <p>{t("nativeApp.linkSteps")}</p>
          <p dir="ltr" className="rounded-lg bg-secondary py-3 text-center font-mono text-3xl font-bold tracking-[0.2em]">{link.code}</p>
          <a href={piBrowserLink(`/?${LINK_PARAM}=1`)} className={MAIN}>{t("nativeApp.continue")}</a>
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
  if (authMessage === SESSION_CHECK) return <p role="status" className={CARD}>{t("ui.authLoadingScreen.connectingToPi")}</p>;
  return <LinkAccount />;
}

/** Pi Browser: the code shown by the app, then the explicit yes with the account and the phone. */
function LinkForm() {
  const { t } = useTranslation();
  const [code, setCode] = useState("");
  const [device, setDevice] = useState<{ name: string; username: string } | null>(null);
  const [done, setDone] = useState(false);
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
      return setError(answer.http === 404 ? "nativeApp.linkExpired" : answer.http === 429 ? "pilotAccess.wait" : "common.notConfirmed");
    }
    if (device) return setDone(true);
    setDevice({ name: answer.device ?? "Android", username: answer.username ?? "" });
  }

  if (done) return <p role="status" className="font-semibold">{t("nativeApp.linkDone")}</p>;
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

/** "/?link=1", opened by the app: the question at once, after signing in with Pi. */
export function LinkFromApp() {
  const { t } = useTranslation();
  const { previewMode } = usePiAuth();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).has(LINK_PARAM);
    setOpen(asked && !previewMode && isTestnetEnv() && !isNativeApp());
  }, [previewMode]);
  // The address keeps the question until it is closed (LanguageWelcome waits for it).
  const close = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete(LINK_PARAM);
    window.history.replaceState(window.history.state, "", url);
    setOpen(false);
  };
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent aria-describedby={undefined}>
        <DialogTitle>{t("nativeApp.linkTitle")}</DialogTitle>
        <LinkForm />
      </DialogContent>
    </Dialog>
  );
}

const BANNER_KEY = "omnidrop_android_banner_closed";

/** Home of the Testnet pilot and its demo, on Android: the optional app, until it is closed. It is always in My Profile. */
export function AndroidAppBanner() {
  const { t } = useTranslation();
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!isTestnetEnv() || isNativeApp() || !/Android/i.test(navigator.userAgent)) return;
    try {
      setShow(window.localStorage.getItem(BANNER_KEY) !== "1");
    } catch {
      setShow(true);
    }
  }, []);
  if (!show) return null;
  return (
    <aside className="flex items-center gap-2.5 rounded-2xl border border-pi-violet-700/15 bg-pi-violet-100 py-1.5 ps-2.5 text-pi-violet-900">
      {/* eslint-disable-next-line @next/next/no-img-element -- local static logo */}
      <img src="/logo-omnidrop.png" alt="" width={36} height={36} className="size-9 shrink-0 rounded-xl" />
      <p className="min-w-0 flex-1 text-sm font-bold leading-tight">
        {`${ANDROID_APPS.customer.name} Android`}
        <span className="block text-xs font-medium text-pi-violet-700/80">{t("ui.appHeader.testnetPilot")}</span>
      </p>
      <a href={ANDROID_APPS.customer.url} target="_blank" rel="noopener noreferrer"
        className="flex min-h-11 max-w-[45%] shrink-0 items-center rounded-xl bg-pi-violet-700 px-3 text-center text-xs font-bold leading-tight text-white hover:bg-pi-violet-600">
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

const STAFF = ["admin", "moderator", "support"];

/**
 * Customer profile. In Pi Browser on Android: the optional app, folded, and its
 * code. In the app, which has no address bar: the way to /admin for the staff
 * (the server decides there again).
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
  if (!/Android/i.test(agent) || (previewMode && !/PiBrowser/i.test(agent))) return null;
  return (
    <details className="rounded-2xl border border-border bg-card p-4 text-sm">
      <summary className="cursor-pointer font-medium">OmniDrop Android · v{ANDROID_APPS.customer.version}</summary>
      <div className="mt-3 space-y-3">
        <p className="text-muted-foreground">{t("nativeApp.optional")}</p>
        <a href={ANDROID_APPS.customer.url} target="_blank" rel="noopener noreferrer" className={LINK}>
          {t("rider.apk.download")}
        </a>
        <p dir="ltr" className="break-all text-start font-mono text-xs text-muted-foreground">SHA-256: {ANDROID_APPS.customer.sha256}</p>
        {!previewMode && isTestnetEnv() && <LinkForm />}
      </div>
    </details>
  );
}
