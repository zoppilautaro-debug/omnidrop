"use client";

import { useEffect, useRef } from "react";
import { useTranslation } from "@/lib/i18n";
import { piBrowserLink } from "@/lib/omnidrop/native-app";
import { PILOT_URL } from "@/lib/system-config";
import { cn } from "@/lib/utils";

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
      <a href={native ? piBrowserLink() : PILOT_URL} className="mt-2 flex min-h-10 items-center justify-center rounded-lg bg-pi-violet-700 px-3 py-2 text-center font-semibold text-white">
        {t(native ? "nativeApp.continue" : "mainnet.tryPilot")}
      </a>
    </div>
  );
}
