"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "@/lib/i18n";
import { piBrowserLink } from "@/lib/omnidrop/native-app";
import { PILOT_URL } from "@/lib/system-config";
import { cn } from "@/lib/utils";

/** A link out of OmniDrop. If the browser refuses to open it, the address can be copied. */
export function LinkWithCopy({ url, label, target }: { url: string; label: string; target: "_top" | "_blank" }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  return (
    <>
      <a href={url} target={target} rel={target === "_blank" ? "noopener noreferrer" : undefined} className="mt-2 flex min-h-11 items-center justify-center rounded-lg bg-pi-violet-700 px-3 py-2 text-center font-semibold text-white">
        {label}
      </a>
      <div className="mt-2 flex items-center gap-2 text-xs">
        <span dir="ltr" className="min-w-0 flex-1 select-all break-all font-mono">{url}</span>
        <button
          type="button"
          className="min-h-10 shrink-0 rounded-lg border border-current px-3 font-semibold"
          onClick={() => {
            // Refused by the browser: the address beside it can still be selected.
            navigator.clipboard?.writeText(url).then(() => setCopied(true), () => undefined);
          }}
        >
          {copied ? "✓" : t("ui.riderView.copy")}
        </button>
      </div>
    </>
  );
}

/**
 * The way to the Testnet pilot. PiNet shows Mainnet inside a frame: "_top" leaves
 * it, because Pi's login and payments need the pilot's own address.
 */
export function PilotLink({ path = "" }: { path?: string }) {
  const { t } = useTranslation();
  return <LinkWithCopy url={PILOT_URL + path} label={t("mainnet.tryPilot")} target="_top" />;
}

/**
 * Mainnet while R6 is active: why nothing can be ordered or paid yet, and where
 * to try it. `attempts` counts the taps on "Pay": each one brings the notice into view.
 * `native`: OmniDrop for Android on Testnet, where Test-Pi is paid in Pi Browser.
 */
export function MainnetNotice({ attempts, native = false }: { attempts: number; native?: boolean }) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (attempts > 0) box.current?.scrollIntoView({ block: "center" });
  }, [attempts]);
  return (
    <div
      ref={box}
      role={attempts > 0 ? "alert" : "status"}
      className={cn(
        "rounded-xl border border-pi-gold-400 bg-pi-gold-100 px-3 py-2.5 text-sm text-pi-violet-900",
        attempts > 0 && "ring-2 ring-pi-gold-400",
      )}
    >
      <p>{t(native ? "nativeApp.pay" : "mainnet.pending")}</p>
      {native ? (
        <a href={piBrowserLink()} className="mt-2 flex min-h-10 items-center justify-center rounded-lg bg-pi-violet-700 px-3 py-2 text-center font-semibold text-white">
          {t("nativeApp.continue")}
        </a>
      ) : <PilotLink />}
    </div>
  );
}
