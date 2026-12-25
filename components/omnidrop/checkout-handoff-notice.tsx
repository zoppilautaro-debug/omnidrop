"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/lib/i18n";
import type { CheckoutHandoff, PendingPurchase } from "@/lib/omnidrop/checkout-handoff";
import { piBrowserLink } from "@/lib/omnidrop/native-app";

/**
 * Etapa 2B: the purchase that goes from the app to Pi Browser. The app says where to
 * finish it and how it ended; Pi Browser offers to review it.
 */
export function CheckoutHandoffNotice({
  handoff,
  onReview,
  onOrders,
  className = "",
}: {
  handoff: CheckoutHandoff;
  onReview: (purchase: PendingPurchase) => void;
  onOrders: () => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const { intent, native } = handoff;
  if (!intent) return null;
  const { id, state, version, selection } = intent;
  const ended = state === "paid" || state === "verifying";
  // Pi Browser has its own messages about the payment it has just made.
  if (!native && (ended || !selection)) return null;

  const message = state === "paid"
    ? t("handoff.paid")
    : state === "verifying"
      ? t("ui.cartSheet.paymentReceivedWeReVerifyingYourOrder", { value1: intent.paymentId ?? "" })
      : state === "paying"
        ? t("handoff.paying")
        : t(native ? (state === "open" ? "handoff.saved" : "handoff.inPi") : "handoff.ready");
  const cancel = async () => {
    setBusy(true);
    setFailed(!(await handoff.cancel()));
    setBusy(false);
  };
  const action = "flex h-auto min-h-11 flex-[2] items-center justify-center whitespace-normal rounded-lg bg-pi-violet-700 px-3 py-2 text-center text-sm font-semibold text-white hover:bg-pi-violet-600";
  return (
    <section role="status" className={`rounded-xl border-2 border-pi-gold-400 bg-pi-gold-100 px-3 py-2.5 text-sm text-pi-violet-900 ${className}`}>
      <p className="font-semibold">{message}</p>
      {failed && <p role="alert" className="mt-1">{t("handoff.failed")}</p>}
      <div className="mt-2 flex gap-2">
        {(!native || state === "open") && (
          <Button type="button" variant="outline" disabled={busy} onClick={() => void cancel()} className="h-auto min-h-11 flex-1 whitespace-normal border-pi-violet-700 bg-white text-pi-violet-900">
            {t("ui.appHeader.cancel")}
          </Button>
        )}
        {ended ? (
          <Button type="button" onClick={onOrders} className={action}>{t("customer.tabs.orders")}</Button>
        ) : native ? (
          <a href={piBrowserLink()} className={action}>{t("nativeApp.continue")}</a>
        ) : selection && (
          <Button type="button" disabled={busy} onClick={() => onReview({ id, version, selection })} className={action}>
            {t("handoff.review")}
          </Button>
        )}
      </div>
    </section>
  );
}
