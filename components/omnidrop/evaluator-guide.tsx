"use client";

import { useTranslation } from "@/lib/i18n";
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

/**
 * Demo Local, for whoever evaluates the app: one order from the purchase to
 * the audit, in 3 steps. With `role`, only the part of that role (its access
 * screen shows it, so nobody has to remember the whole tour).
 */
export function EvaluatorGuide({ role }: { role?: TourRole }) {
  const { t } = useTranslation();
  const part = (one: TourRole) => (
    <p key={one}>
      <strong>{t(`nav.${one}`)}.</strong>{" "}
      {t(`tour.${one}`, Object.fromEntries(Object.entries(TOUR_BUTTONS[one]).map(([name, key]) => [name, t(key)])))}
    </p>
  );
  return (
    <section
      aria-labelledby="evaluator-guide"
      className="space-y-2 rounded-lg border border-pi-gold-400/60 bg-pi-gold-100 p-3 text-xs text-pi-violet-900"
    >
      <h3 id="evaluator-guide" className="text-sm font-bold">{t("tour.title")}</h3>
      {role ? part(role) : (
        <>
          <ol className="space-y-2">
            {STEPS.map((roles, index) => (
              <li key={index} className="flex gap-2">
                <span
                  aria-hidden="true"
                  className="flex size-5 shrink-0 items-center justify-center rounded-full bg-pi-violet-700 font-bold text-white"
                >
                  {index + 1}
                </span>
                <div className="min-w-0 space-y-1">{roles.map(part)}</div>
              </li>
            ))}
          </ol>
          <p>{t("tour.tip", { enter: t("previewAccess.enter") })}</p>
        </>
      )}
    </section>
  );
}
