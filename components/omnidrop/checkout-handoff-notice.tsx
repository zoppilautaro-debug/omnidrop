"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { BACK_BUTTON, BrandCover, BrandEnd } from "@/components/omnidrop/splash-screen";
import { useTranslation } from "@/lib/i18n";
import type { CheckoutHandoff } from "@/lib/omnidrop/checkout-handoff";
import { ANDROID_APPS } from "@/lib/omnidrop/android-apps";
import { HANDOFF_PARAM, NATIVE_RETURN, openApp, piBrowserLink } from "@/lib/omnidrop/native-app";

/** Etapa 2B, in the app: where to finish the purchase sent to Pi Browser, and how it ended. */
export function CheckoutHandoffNotice({
  handoff,
  onOrders,
  className = "",
}: {
  handoff: CheckoutHandoff;
  onOrders: () => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const { intent, native } = handoff;
  if (!intent || !native) return null;
  const { state } = intent;

  const message = state === "paid"
    ? t("handoff.paid")
    : state === "verifying"
      ? t("ui.cartSheet.paymentReceivedWeReVerifyingYourOrder", { value1: intent.paymentId ?? "" })
      : t(state === "paying" ? "handoff.paying" : state === "open" ? "handoff.saved" : "handoff.inPi");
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
        {state === "open" && (
          <Button type="button" variant="outline" disabled={busy} onClick={() => void cancel()} className="h-auto min-h-11 flex-1 whitespace-normal border-pi-violet-700 bg-white text-pi-violet-900">
            {t("ui.appHeader.cancel")}
          </Button>
        )}
        {state === "paid" || state === "verifying" ? (
          <Button type="button" onClick={onOrders} className={action}>{t("customer.tabs.orders")}</Button>
        ) : (
          <a href={piBrowserLink(`/?${HANDOFF_PARAM}=1`)} onClick={handoff.leave} className={action}>{t("nativeApp.continue")}</a>
        )}
      </div>
    </section>
  );
}

/** Time to read how it ended before going back to the app. */
const RETURN_MS = 700;
/** Pi Browser is in front again: if the app sent it with another purchase, its page takes over before the store shows. */
const STORE_MS = 800;

/**
 * Etapa 2B, in Pi Browser: the payment screen before it knows the purchase (no message)
 * and once it ended. It covers the store. Pi Browser may refuse to leave without a tap:
 * the button is always there. Coming back to Pi Browser later shows the store again.
 */
export function CheckoutEnd({ message, canReturn, onLeft }: { message: string | null; canReturn: boolean; onLeft: () => void }) {
  const { t } = useTranslation();
  const left = useRef(onLeft);
  left.current = onLeft;
  /** Gone to the app: only the logo stays here, never an old message. */
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (message === null) return;
    let tried = false;
    let hidden = false;
    let timer = 0;
    const look = () => {
      window.clearTimeout(timer);
      if (document.visibilityState !== "visible") {
        hidden = tried;
        setGone(tried);
      } else if (hidden) timer = window.setTimeout(() => left.current(), STORE_MS);
      // Not while the Pi wallet still covers the page.
      else if (!tried) timer = window.setTimeout(() => {
        tried = true;
        if (canReturn) openApp(NATIVE_RETURN);
      }, RETURN_MS);
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [message, canReturn]);

  return (
    <div data-checkout-end onClick={() => gone && left.current()}>
      {message === null || gone ? <BrandCover /> : (
        <BrandEnd message={message}>
          {canReturn ? (
            <a href={NATIVE_RETURN} className={BACK_BUTTON}>{t("handoff.back", { app: ANDROID_APPS.customer.name })}</a>
          ) : (
            <p className="max-w-sm text-sm text-white/85">{t("nativeApp.linkDone", { app: ANDROID_APPS.customer.name })}</p>
          )}
        </BrandEnd>
      )}
    </div>
  );
}
