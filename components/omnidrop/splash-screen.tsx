"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { isBrandHeld, onBrandReleased, releaseBrand } from "@/lib/omnidrop/brand-cover";

/**
 * Session key: the splash shows once per browser session. app/layout.tsx reads
 * the same key before first paint to hide it with no flash.
 */
const SPLASH_SESSION_KEY = "omnidrop_splash_seen";
const SHOW_MS = 1200;
const FADE_MS = 350;
/** Held longer than this, something went wrong: what is behind says it. */
const MAX_HOLD_MS = 20_000;

/** Legal pages open straight away, without the splash. */
const SKIP_ROUTES = new Set(["/privacy", "/terms"]);

/**
 * Opening screen: the OmniDrop logo on deep forest green with a soft copper glow for
 * ~1.2 s, once per session, then fades out. A tap skips it, so quick tests are
 * never blocked. In the Android apps, and in Pi Browser when they send someone
 * there, it stays until the final screen is ready (lib/omnidrop/brand-cover.ts).
 * It leaves with a CSS animation (app/layout.tsx), never with a timer: a phone may
 * stop the clocks of a page that comes back to the front until someone touches it.
 */
export function SplashScreen() {
  const pathname = usePathname();
  /** Milliseconds until it fades out; null while it waits for the final screen. */
  const [leaveIn, setLeaveIn] = useState<number | null>(null);
  const [gone, setGone] = useState(false);
  const skip = pathname !== null && SKIP_ROUTES.has(pathname.replace(/\/$/, ""));

  useEffect(() => {
    if (skip) {
      setGone(true);
      return;
    }
    let seen = false;
    try {
      seen = window.sessionStorage.getItem(SPLASH_SESSION_KEY) !== null;
      window.sessionStorage.setItem(SPLASH_SESSION_KEY, "1");
    } catch {
      seen = false;
    }
    if (seen && !isBrandHeld()) {
      setGone(true);
      return;
    }
    // Shown again: it fades out too.
    document.documentElement.removeAttribute("data-splash-seen");
    const opened = Date.now();
    const leave = () => setLeaveIn(seen ? 0 : Math.max(0, SHOW_MS - (Date.now() - opened)));
    if (isBrandHeld()) return onBrandReleased(leave);
    leave();
  }, [skip]);

  if (gone || skip) return null;

  return (
    <div
      aria-hidden="true"
      onClick={() => !isBrandHeld() && setGone(true)}
      onAnimationEnd={(event) => {
        if (event.target !== event.currentTarget) return;
        releaseBrand();
        setGone(true);
      }}
      className="omni-splash fixed inset-0 z-[5000] flex flex-col items-center justify-center gap-5 bg-pi-violet-900"
      style={{
        animation: `${leaveIn === null ? "omni-splash-max" : "omni-splash-out"} ${FADE_MS}ms ease-out ${leaveIn ?? MAX_HOLD_MS}ms forwards`,
      }}
    >
      <BrandMark />
      <span className="absolute inset-x-0 bottom-[calc(var(--omni-bottom-safe)+1.5rem)] px-6 text-center text-[11px] font-medium text-white/75">
        Independent application compatible with Pi Network
      </span>
    </div>
  );
}

/**
 * Between the app and Pi Browser, both ways: the same logo screen of the opening, over
 * everything, with what is going on. `children`: a way out, only when it takes too long.
 */
export function BrandCover({ status, children }: { status?: string; children?: ReactNode }) {
  return (
    <div data-brand-cover className="pointer-events-auto fixed inset-0 z-[4500] flex flex-col items-center justify-center gap-5 bg-pi-violet-900 px-6 text-center text-white">
      <BrandMark />
      {status && <p role="status" className="max-w-sm text-lg font-semibold [overflow-wrap:anywhere]">{status}</p>}
      {children && (
        <div style={{ animation: "omni-late 300ms 6s both" }}
          className="absolute inset-x-0 bottom-[calc(var(--omni-bottom-safe)+1.5rem)] mx-auto flex w-full max-w-sm gap-2 px-6">
          {children}
        </div>
      )}
    </div>
  );
}

/** Buttons of BrandCover. */
export const COVER_BUTTON = "flex min-h-12 flex-1 items-center justify-center rounded-xl border border-white/40 px-3 py-2 font-semibold text-white";

/** In Pi Browser, once its part is done: the same look, how it ended and the way back to the app. */
export function BrandEnd({ message, children }: { message: string; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-5 bg-pi-violet-900 px-6 pb-[var(--omni-bottom-safe)] text-center text-white">
      <BrandMark />
      <p role="status" className="max-w-sm text-lg font-semibold [overflow-wrap:anywhere]">{message}</p>
      {children}
    </div>
  );
}

/** The way back to the app, in BrandEnd. */
export const BACK_BUTTON = "flex min-h-14 w-full max-w-sm items-center justify-center rounded-2xl bg-pi-gold-400 px-4 py-3 text-lg font-bold text-pi-violet-900 shadow-lg hover:bg-pi-gold-100";

/** Logo, name and three quiet dots, on the deep green of the screens that wait. */
export function BrandMark() {
  return (
    <>
      <span className="relative flex items-center justify-center">
        {/* Soft copper ring and glow behind the logo. */}
        <span className="absolute size-48 rounded-[2.5rem] border border-pi-gold-400/60 shadow-[0_0_60px_10px_rgba(232,131,58,0.35)] motion-safe:animate-pulse" />
        {/* eslint-disable-next-line @next/next/no-img-element -- local static logo */}
        <img
          src="/logo-omnidrop.png"
          alt=""
          width={160}
          height={160}
          className="relative size-40 rounded-[2rem] shadow-2xl"
        />
      </span>
      <span className="text-2xl font-extrabold tracking-tight text-white">
        OmniDrop <span className="text-pi-gold-400">π</span>
      </span>
      <span aria-hidden="true" className="flex gap-2">
        {[0, 200, 400].map((delay) => (
          <span key={delay} className="size-2 rounded-full bg-pi-gold-400 motion-safe:animate-pulse" style={{ animationDelay: `${delay}ms` }} />
        ))}
      </span>
    </>
  );
}
