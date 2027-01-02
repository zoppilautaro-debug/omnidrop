"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Download, ExternalLink, LoaderCircle, PackageCheck, X, type LucideIcon } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useNavigationWindow } from "@/contexts/omnidrop-navigation-context";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { useTranslation } from "@/lib/i18n";
import { ANDROID_APPS, type AppRole } from "@/lib/omnidrop/android-apps";
import { bringUpdate, postponeUpdate, useAlertSetup, waitForUpdate } from "@/lib/omnidrop/native-alerts";
import { isNativeApp, NATIVE_UPDATE, needsSystemBrowser, openInSystemBrowser, updatesItself, useNativeRole } from "@/lib/omnidrop/native-app";
import { PILOT_URL } from "@/lib/system-config";
import { cn } from "@/lib/utils";

/**
 * Installing one of the three apps. No page can start Android's installer: the browser that downloads the file
 * offers to open it, and Pi Browser does not. So there a tap opens /install in the phone's browser, which downloads
 * it by itself; in any other browser the download is the direct one, as always.
 */
type Phase = "ready" | "opening" | "left" | "blocked" | "downloading";

const STATUS: Record<Exclude<Phase, "ready">, string> = {
  opening: "nativeApp.installOpening",
  left: "nativeApp.installLeft",
  blocked: "nativeApp.installBlocked",
  downloading: "nativeApp.installDownloading",
};
const GO = "flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-pi-violet-700 px-4 py-2.5 text-center font-semibold text-white hover:bg-pi-violet-600 [overflow-wrap:anywhere]";

/** Leaves Pi Browser towards /install. Only one attempt at a time. */
function useSystemBrowser(setPhase: (phase: Phase) => void) {
  const busy = useRef(false);
  return useCallback(async (role: AppRole) => {
    if (busy.current) return;
    busy.current = true;
    setPhase("opening");
    const opened = await openInSystemBrowser(`${window.location.origin}/install?app=${role}`).catch(() => false);
    busy.current = false;
    setPhase(opened ? "left" : "blocked");
  }, [setPhase]);
}

function Step({ Icon, text, state }: { Icon: LucideIcon; text: string; state: "done" | "now" | "next" }) {
  return (
    <li aria-current={state === "now" ? "step" : undefined} className={cn("flex items-center gap-3", state === "next" && "opacity-60")}>
      <span className={cn(
        "grid size-9 shrink-0 place-items-center rounded-full",
        state === "next" ? "bg-pi-violet-100 text-pi-violet-700" : "bg-pi-violet-700 text-white",
        state === "now" && "ring-2 ring-pi-gold-400 ring-offset-2 ring-offset-card",
      )}>
        {state === "done" ? <Check className="size-5" aria-hidden /> : <Icon className="size-5" aria-hidden />}
      </span>
      <span className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">{text}</span>
    </li>
  );
}

/** Where it goes, what comes next and always one button to go on. */
function InstallSteps({ role, phase, onContinue }: { role: AppRole; phase: Phase; onContinue: () => void }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const { url } = ANDROID_APPS[role];
  // PiNet shows the app inside a frame that may stop it: the same page, out of the frame, can use Pi's own way.
  const framed = typeof window !== "undefined" && window.top !== window.self;
  const leaving = phase === "opening" || phase === "left" || phase === "blocked";
  const moving = phase === "opening" || phase === "downloading";
  return (
    <div className="flex flex-col gap-4">
      {phase !== "ready" && (
        <div className="flex flex-col gap-2">
          <p role="status" className="font-semibold text-pi-violet-900 [overflow-wrap:anywhere]">{t(STATUS[phase])}</p>
          <div aria-hidden className="h-1.5 overflow-hidden rounded-full bg-pi-violet-100">
            <div className={cn("h-full rounded-full bg-pi-gold-400", moving ? "w-1/3 animate-install-bar motion-reduce:w-full motion-reduce:animate-none" : phase === "left" ? "w-full" : "w-0")} />
          </div>
        </div>
      )}
      <ol className="flex flex-col gap-3">
        {leaving && <Step Icon={ExternalLink} text={t("nativeApp.installContinue")} state={phase === "left" ? "done" : "now"} />}
        <Step Icon={Download} text={t("rider.apk.download")} state={phase === "ready" || phase === "downloading" ? "now" : "next"} />
        <Step Icon={PackageCheck} text={t("nativeApp.installTapOpen")} state="next" />
      </ol>
      {leaving ? phase !== "opening" && (
        <>
          {framed ? (
            <a href={`${PILOT_URL}/install?app=${role}`} target="_top" className={GO}>{t("nativeApp.installContinue")}</a>
          ) : (
            <button type="button" onClick={onContinue} className={GO}>{t("nativeApp.installContinue")}</button>
          )}
          {phase === "blocked" && (
            <button
              type="button"
              className="min-h-11 text-sm font-semibold text-pi-violet-700 underline"
              onClick={() => {
                navigator.clipboard?.writeText(`${window.location.origin}/install?app=${role}`).then(() => setCopied(true), () => undefined);
              }}
            >
              {copied && "✓ "}{t("ui.riderView.copy")} · <bdi dir="ltr" className="break-all">{`${window.location.host}/install?app=${role}`}</bdi>
            </button>
          )}
        </>
      ) : (
        <a href={url} className={phase === "ready" ? GO : "flex min-h-11 items-center justify-center text-center text-sm font-semibold text-pi-violet-700 underline"}>
          {t(phase === "ready" ? "rider.apk.download" : "ui.riderView.didNotDownloadTryAgain")}
        </a>
      )}
      {!leaving && <p className="text-xs text-muted-foreground">{t("nativeApp.installAllow")}</p>}
    </div>
  );
}

function AppName({ role, title: Title }: { role: AppRole; title: typeof DialogTitle | "h1" }) {
  const { t } = useTranslation();
  const { name, version } = ANDROID_APPS[role];
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      {/* eslint-disable-next-line @next/next/no-img-element -- local static logo */}
      <img src="/logo-omnidrop.png" alt="" width={48} height={48} className="size-12 shrink-0 rounded-xl" />
      <div className="min-w-0">
        <Title className="text-lg font-bold leading-tight text-pi-violet-900 [overflow-wrap:anywhere]">{name}</Title>
        <p className="text-xs text-muted-foreground">{`v${version} · ${t("ui.appHeader.testnetPilot")}`}</p>
      </div>
    </div>
  );
}

/** Over any screen of the web on Android: takes every tap on a download (a link to the file, or `data-apk`). */
export function InstallGuide() {
  const [role, setRole] = useState<AppRole | null>(null);
  const [phase, setPhase] = useState<Phase>("opening");
  const { t } = useTranslation();
  // Like the header's menus: Android Back closes it, and nothing under it moves.
  const [open, setOpen] = useNavigationWindow("header/apk");
  const leave = useSystemBrowser(setPhase);
  useEffect(() => {
    if (isNativeApp() || !/Android/i.test(navigator.userAgent)) return;
    const onTap = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest<HTMLElement>('a[href$=".apk"], [data-apk]') : null;
      if (!link || (link instanceof HTMLButtonElement && link.disabled)) return;
      const url = link.dataset.apk ?? (link as HTMLAnchorElement).href;
      const tapped = (Object.keys(ANDROID_APPS) as AppRole[]).find((each) => ANDROID_APPS[each].url === url);
      if (!tapped) return;
      setRole(tapped);
      setOpen(true);
      if (!needsSystemBrowser()) return setPhase("downloading");
      event.preventDefault();
      void leave(tapped);
    };
    document.addEventListener("click", onTap, true);
    return () => document.removeEventListener("click", onTap, true);
  }, [leave]);
  if (!role) return null;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent showCloseButton={false} className="max-h-[90dvh] gap-4 overflow-y-auto rounded-2xl p-4">
        <div className="flex items-start gap-2">
          <AppName role={role} title={DialogTitle} />
          <DialogClose aria-label={t("picker.close")} className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-secondary">
            <X aria-hidden size={20} />
          </DialogClose>
        </div>
        <DialogDescription className="sr-only">{t("nativeApp.download", { app: ANDROID_APPS[role].name })}</DialogDescription>
        <InstallSteps role={role} phase={phase} onContinue={() => void leave(role)} />
      </DialogContent>
    </Dialog>
  );
}

/**
 * A newer version of this app: one line and one button, once each time it is opened and never over someone's work.
 * v1.5.4: the app already has the file, so the button only installs it. The ones before, and a phone that did not let it,
 * open the file in the phone's browser. Android puts it over this one: same package and signature, so the session stays.
 */
export function AppUpdate() {
  const { t } = useTranslation();
  const { updating, update } = useAlertSetup();
  const [tried, setTried] = useState(false);
  const role = useNativeRole();
  useEffect(bringUpdate, []);
  if (!updating || !role) return null;
  const inside = updatesItself() && update !== "failed";
  return (
    <Dialog open onOpenChange={(open) => !open && postponeUpdate()}>
      <DialogContent showCloseButton={false} data-back-first="" aria-describedby={undefined} className="max-w-72 gap-4 rounded-3xl p-5 text-center outline-none">
        {/* eslint-disable-next-line @next/next/no-img-element -- local static logo */}
        <img src="/logo-omnidrop.png" alt="" width={56} height={56} className="mx-auto size-14 rounded-2xl" />
        <DialogTitle className="text-lg font-bold leading-tight text-pi-violet-900 [overflow-wrap:anywhere]">{t("update.title")}</DialogTitle>
        {tried && update === "failed" && <p role="alert" className="text-sm">{t("update.failed")}</p>}
        {update === "installing" ? (
          <p role="status" className="flex min-h-12 items-center justify-center gap-2 font-semibold text-pi-violet-900">
            <LoaderCircle className="size-5 shrink-0 animate-spin text-pi-gold-400" aria-hidden />
            {t("update.busy")}
          </p>
        ) : (
          <a
            href={inside ? NATIVE_UPDATE : ANDROID_APPS[role].url}
            onClick={() => {
              if (!inside) return;
              setTried(true);
              waitForUpdate();
            }}
            className={GO}
          >
            {t("update.now")}
          </a>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** /install. In the phone's browser the download starts by itself; in Pi Browser, as soon as its SDK is ready, it leaves. */
export function InstallPage({ role }: { role: AppRole }) {
  const { t } = useTranslation();
  const { user, hasError } = usePiAuth();
  const [phase, setPhase] = useState<Phase>("ready");
  const [inside, setInside] = useState(false);
  const leave = useSystemBrowser(setPhase);
  const started = useRef(false);
  useEffect(() => {
    if (needsSystemBrowser()) {
      setInside(true);
      return setPhase("opening");
    }
    if (started.current || isNativeApp() || !/Android/i.test(navigator.userAgent)) return;
    started.current = true;
    setPhase("downloading");
    window.location.assign(ANDROID_APPS[role].url);
  }, [role]);
  const piReady = user !== null || hasError;
  useEffect(() => {
    if (!inside) return;
    // The sign-in may wait for an answer of the person: after a moment it tries without it.
    const timer = window.setTimeout(() => {
      if (started.current) return;
      started.current = true;
      void leave(role);
    }, piReady ? 0 : 5_000);
    return () => window.clearTimeout(timer);
  }, [inside, piReady, leave, role]);
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 bg-background px-4 py-8">
      <section className="flex flex-col gap-5 rounded-3xl border border-border border-t-4 border-t-pi-gold-400 bg-card p-5 shadow-sm">
        <AppName role={role} title="h1" />
        <InstallSteps role={role} phase={phase} onContinue={() => void leave(role)} />
      </section>
      <Link href="/" className="flex min-h-11 items-center justify-center text-sm font-medium text-pi-violet-700 underline-offset-4 hover:underline">{t("legal.privacy.text1")}</Link>
    </main>
  );
}
