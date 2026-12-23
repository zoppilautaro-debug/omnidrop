"use client";

import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/lib/i18n";
import type { Order } from "@/lib/omnidrop/data";
import { useOmnidrop } from "@/lib/omnidrop/store";

/** One Pi payment covers a whole cart: true while orders of this one's cart are still to be read. */
function cartGoesOn({ payment }: Order, orders: readonly Order[]): boolean {
  if (!payment) return false;
  const read = orders.filter((order) => order.payment?.paymentId === payment.paymentId);
  return payment.amountPi - read.reduce((sum, order) => sum + order.total, 0) > 1e-6;
}

/**
 * The orders this device has plus the older ones of the server, which are read
 * by pages, only when asked, and live in memory while the screen is open.
 * `counts`: the orders the screen shows. One tap reads until one of them turns
 * up (the first pages are mostly orders that are already here) or the history ends.
 */
export function useOrderHistory(counts: (order: Order) => boolean, wholeCarts = false) {
  const { orders: synced, cloudSync, loadOrderPage } = useOmnidrop();
  const [older, setOlder] = useState<Order[]>([]);
  const [state, setState] = useState<"ready" | "loading" | "failed" | "complete">("ready");
  const next = useRef<string | null>(null);
  const orders = useMemo(() => {
    if (older.length === 0) return synced;
    const here = new Set(synced.map((order) => order.id));
    return [...synced, ...older.filter((order) => !here.has(order.id))].sort((a, b) => b.createdAt - a.createdAt);
  }, [synced, older]);

  async function loadOlder() {
    setState("loading");
    const known = new Set(orders.map((order) => order.id));
    const found: Order[] = [];
    try {
      let last: Order | undefined;
      do {
        const page = await loadOrderPage(next.current);
        next.current = page.before;
        last = page.orders.at(-1);
        found.push(...page.orders.filter((order) => !known.has(order.id)));
      } while (next.current && (!found.some(counts) || (wholeCarts && last && cartGoesOn(last, [...orders, ...found]))));
      setState(next.current ? "ready" : "complete");
    } catch {
      setState("failed");
    }
    // Also after a failure: the pages that did arrive are not read again.
    setOlder((current) => [...current, ...found]);
  }

  const hasOlder = (cloudSync === "online" || cloudSync === "offline") && state !== "complete";
  return { orders, hasOlder, state, loadOlder };
}

/** The button for the next page. Nothing without cloud sync or when the whole history is here. */
export function OlderOrders({
  history,
  totals = false,
}: {
  history: ReturnType<typeof useOrderHistory>;
  /** The screen adds these orders up: say that the sum is not complete yet. */
  totals?: boolean;
}) {
  const { t } = useTranslation();
  if (!history.hasOlder) return null;
  const loading = history.state === "loading";
  return (
    <div className="flex flex-col gap-1.5">
      {history.state === "failed" && (
        <p role="alert" className="text-sm text-destructive">{t("common.loadFailed")}</p>
      )}
      <Button
        type="button"
        variant="outline"
        disabled={loading}
        className="min-h-11 w-full"
        onClick={() => void history.loadOlder()}
      >
        {t(loading ? "common.wait" : "history.older")}
      </Button>
      {totals && <p className="text-xs text-muted-foreground">{t("history.partial")}</p>}
    </div>
  );
}
