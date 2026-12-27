"use client";

import { useEffect, useState } from "react";
import { Clock } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import type { Order } from "@/lib/omnidrop/data";
import { waitingFor } from "@/lib/omnidrop/sync-rules";

/** The time, read again every `everyMs`, for whoever counts minutes on the screen. */
export function useNow(everyMs = 20_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(timer);
  }, [everyMs]);
  return now;
}

/** Tells the customer that nobody has taken the order after a few minutes. */
export function WaitingNotice({ order }: { order: Order }) {
  const { t } = useTranslation();
  const who = waitingFor(order, useNow());
  if (!who) return null;
  return (
    <p role="status" className="flex items-start gap-2 rounded-xl bg-pi-gold-100 px-3 py-2 text-sm text-pi-violet-900">
      <Clock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      {t(`customer.wait.${who}`)}
    </p>
  );
}
