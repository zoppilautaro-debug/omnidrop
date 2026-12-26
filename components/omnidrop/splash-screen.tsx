"use client";

import { useEffect, useState } from "react";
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
 */
export function SplashScreen() {
  const pathname = usePathname();
  const [phase, setPhase] = useState<"show" | "fade" | "done">("show");
  const skip = pathname !== null && SKIP_ROUTES.has(pathname.replace(/\/$/, ""));

  useEffect(() => {
    if (skip) {
      setPhase("done");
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
      setPhase("done");
      return;
    }
    // Shown again: it fades out too.
    document.documentElement.removeAttribute("data-splash-seen");
    const opened = Date.now();
    const timers: number[] = [];
    const leave = () => {
      const wait = seen ? 0 : Math.max(0, SHOW_MS - (Date.now() - opened));
      timers.push(window.setTimeout(() => setPhase("fade"), wait));
      timers.push(window.setTimeout(() => setPhase("done"), wait + FADE_MS));
    };
    let off = () => {};
    if (isBrandHeld()) {
      off = onBrandReleased(leave);
      timers.push(window.setTimeout(releaseBrand, MAX_HOLD_MS));
    } else leave();
    return () => {
      off();
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [skip]);

  if (phase === "done" || skip) return null;

  return (
    <div
      aria-hidden="true"
      onClick={() => !isBrandHeld() && setPhase("done")}
      className={`omni-splash fixed inset-0 z-[5000] flex flex-col items-center justify-center gap-5 bg-pi-violet-900 transition-opacity ease-out ${
        phase === "fade" ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
      style={{ transitionDuration: `${FADE_MS}ms` }}
    >
      <BrandMark />
      <span className="absolute inset-x-0 bottom-[calc(var(--omni-bottom-safe)+1.5rem)] px-6 text-center text-[11px] font-medium text-white/75">
        Independent application compatible with Pi Network
      </span>
    </div>
  );
}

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
