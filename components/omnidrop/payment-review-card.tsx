"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/lib/i18n";
import { formatLocale } from "@/lib/i18n/languages";
import { formatPi } from "@/lib/omnidrop/data";
import { sessionAuthHeaders } from "@/lib/omnidrop/session-client";

/**
 * Propietario, Pi Testnet: opening /admin finishes the signed payments that never got their
 * order (/api/pi/reconcile) and lists the ones only a person can solve, to give them back by
 * hand from the app wallet. It moves no money.
 */

interface Payment {
  ref: string;
  paymentId: string;
  username: string;
  amountPi: number;
  orderIds: string[];
  at: string;
  kind: "no_order" | "cancelled" | "retrying";
}

const KINDS = { no_order: "noOrder", cancelled: "cancelled", retrying: "retrying" } as const;

async function callReconcile(body: Record<string, unknown>) {
  const response = await fetch("/api/pi/reconcile", {
    method: "POST",
    headers: { "content-type": "application/json", ...sessionAuthHeaders() },
    credentials: "same-origin",
    cache: "no-store",
    body: JSON.stringify({ scope: "all", ...body }),
  });
  if (!response.ok) throw new Error(`HTTP_${response.status}`);
  return (await response.json()) as { settled?: number; review?: Payment[] };
}

export function PaymentReviewCard() {
  const { t, locale } = useTranslation();
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const [settled, setSettled] = useState(0);
  const [review, setReview] = useState<Payment[] | null>(null);
  /** A payment leaves the list with a second tap, never with one by mistake. */
  const [sure, setSure] = useState<string | null>(null);
  const started = useRef(false);

  const load = useCallback(async () => {
    setBusy(true);
    setFailed(false);
    try {
      const answer = await callReconcile({});
      setSettled((count) => count + (answer.settled ?? 0));
      setReview(answer.review ?? []);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void load();
  }, [load]);

  async function markRefunded(ref: string) {
    if (sure !== ref) return setSure(ref);
    setBusy(true);
    setFailed(false);
    try {
      await callReconcile({ refunded: ref });
      setReview((items) => (items ?? []).filter((item) => item.ref !== ref));
      setSure(null);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border border-border bg-card p-4" aria-live="polite">
      <h2 className="text-base font-bold">{t("tower.payments.title")}</h2>
      {settled > 0 && (
        <p className="mt-2 text-sm font-semibold text-green-800">✅ {t("tower.payments.recovered", { count: settled })}</p>
      )}
      {review?.length === 0 && !failed && (
        <p className="mt-2 text-sm text-muted-foreground">{t("tower.payments.clear")}</p>
      )}
      {failed && <p role="alert" className="mt-2 text-sm font-semibold text-red-700">{t("common.loadFailed")}</p>}
      <ul className="mt-2 space-y-3">
        {review?.map((item) => (
          <li key={item.ref} className="rounded-xl border border-border p-3 text-sm">
            <p className="flex flex-wrap justify-between gap-x-3 font-semibold">
              <span dir="ltr">{item.username && `@${item.username}`}</span>
              <span dir="ltr">π {formatPi(item.amountPi)}</span>
            </p>
            <p className="mt-1">{t(`tower.payments.${KINDS[item.kind]}`)}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {new Date(item.at).toLocaleString(formatLocale(locale), { dateStyle: "short", timeStyle: "short" })}
              {item.orderIds.length > 0 && <span dir="ltr"> · {item.orderIds.join(", ")}</span>}
            </p>
            <p dir="ltr" className="mt-1 select-all break-all font-mono text-xs">{item.paymentId}</p>
            {item.kind !== "retrying" && (
              <Button
                type="button"
                variant="outline"
                className="mt-2 min-h-11 w-full whitespace-normal"
                disabled={busy}
                onClick={() => void markRefunded(item.ref)}
              >
                {t(sure === item.ref ? "tower.payments.sure" : "tower.payments.refunded")}
              </Button>
            )}
          </li>
        ))}
      </ul>
      <Button type="button" className="mt-3 min-h-11 w-full" onClick={() => void load()} disabled={busy}>
        {t(busy ? "ui.merchantView.checking" : "tower.db.check")}
      </Button>
    </section>
  );
}
