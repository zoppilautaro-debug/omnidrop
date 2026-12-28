"use client";

import { ChevronDown, ChevronRight } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { persistPreference } from "@/lib/i18n/resolve";
import type { PreviewModule } from "@/contexts/subaccount-context";

type TourRole = "customer" | PreviewModule;

/** The buttons each part of the tour names, with the text they have on their own screen. */
const TOUR_BUTTONS: Record<TourRole, Record<string, string>> = {
  customer: { pay: "cart.pay" },
  merchant: { orders: "merchant.tabs.orders", accept: "merchant.accept", ready: "merchant.markReady" },
  rider: {
    tools: "ui.riderView.demoTools",
    demand: "ui.riderView.highDemandDemo",
    start: "rider.startShift",
    pin: "ui.riderView.autofillPINDemo",
  },
  admin: { audit: "admin.sectionAudit", breakdown: "ui.controlTowerView.orderAuditBreakdown" },
};
const STEPS: TourRole[][] = [["customer"], ["merchant", "rider"], ["admin"]];

/** The way into the demo, on the entry screen and on the contest Home. */
export const GOLD_BUTTON = "flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border border-[#FCE6BC] bg-[linear-gradient(135deg,#F3D49B_0%,#D49642_48%,#B57324_100%)] px-4 py-3 text-lg font-extrabold text-[#1C140A] shadow-md active:scale-[0.99]";

function Part({ role }: { role: TourRole }) {
  const { t } = useTranslation();
  return (
    <p>
      <strong>{t(`nav.${role}`)}.</strong>{" "}
      {t(`tour.${role}`, Object.fromEntries(Object.entries(TOUR_BUTTONS[role]).map(([name, key]) => [name, t(key)])))}
    </p>
  );
}

function Steps({ dot }: { dot: string }) {
  const { t } = useTranslation();
  return (
    <>
      <ol className="space-y-2">
        {STEPS.map((roles, index) => (
          <li key={index} className="flex gap-2">
            <span
              aria-hidden="true"
              className={`flex size-5 shrink-0 items-center justify-center rounded-full font-bold ${dot}`}
            >
              {index + 1}
            </span>
            <div className="min-w-0 space-y-1">{roles.map((one) => <Part key={one} role={one} />)}</div>
          </li>
        ))}
      </ol>
      <p>{t("tour.tip", { enter: t("previewAccess.enter") })}</p>
    </>
  );
}

/**
 * Demo Local, for whoever evaluates the app: one order from the purchase to
 * the audit, in 3 steps. With `role`, only the part of that role (its access
 * screen shows it, so nobody has to remember the whole tour).
 */
export function EvaluatorGuide({ role }: { role?: TourRole }) {
  const { t } = useTranslation();
  return (
    <section
      aria-labelledby="evaluator-guide"
      className="space-y-2 rounded-lg border border-pi-gold-400/60 bg-pi-gold-100 p-3 text-xs text-pi-violet-900"
    >
      <h3 id="evaluator-guide" className="text-sm font-bold">{t("tour.title")}</h3>
      {role ? <Part role={role} /> : <Steps dot="bg-pi-violet-700 text-white" />}
    </section>
  );
}

/**
 * Home at the contest address. Pi Browser signs in by itself, and with that the entry screen goes away:
 * the only other place with the whole tour and the way to the demo.
 */
export function EvaluatorInvite() {
  const { locale, t } = useTranslation();
  return (
    <section aria-labelledby="evaluator-guide" className="space-y-3 rounded-[2rem] border border-pi-gold-400/35 bg-pi-violet-900 p-4 text-sm text-white/85 shadow-md">
      <details className="group">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 [&::-webkit-details-marker]:hidden">
          <h2 id="evaluator-guide" className="min-w-0 flex-1 text-balance break-words text-lg font-extrabold leading-tight text-white">{t("tour.title")}</h2>
          <ChevronDown className="size-5 shrink-0 text-pi-gold-400 transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="space-y-2 pt-2"><Steps dot="bg-pi-gold-400 text-pi-violet-900" /></div>
      </details>
      <p>{t("ui.authLoadingScreen.inTheDemoYouCanPlaceAn")}</p>
      {/* The demo keeps this language, so it is not asked again inside. */}
      <a href="/?demo=1" onClick={() => persistPreference(undefined, locale)} className={GOLD_BUTTON}>
        {t("ui.authLoadingScreen.openDemo")}
        <ChevronRight className="size-5 rtl:-scale-x-100" aria-hidden="true" />
      </a>
    </section>
  );
}
