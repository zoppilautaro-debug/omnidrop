"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Coordinates } from "@/lib/omnidrop/data";
import { isNativeApp, nativeVersion } from "@/lib/omnidrop/native-app";
import { sessionAuthHeaders } from "@/lib/omnidrop/session-client";
import type { QuoteRequestResult } from "@/lib/omnidrop/store";

/**
 * Etapa 2B: a cart put together in OmniDrop for Android and paid in Pi Browser
 * (/api/checkout-intents). The app sends the selection and waits; Pi Browser finds
 * it by the account, so nothing travels in the link. Prices and the payment are the
 * ones of always.
 */

export interface PurchaseSelection {
  items: { productId: string; qty: number }[];
  address: string;
  deliveryCoordinates: Coordinates;
  customerPhone?: string;
  promotionId?: string;
}

export interface PendingPurchase {
  id: string;
  version: string;
  selection: PurchaseSelection;
}

type State = "open" | "claimed" | "paying" | "paid" | "verifying" | "closed";
interface Intent {
  id: string;
  state: State;
  version: string;
  selection?: PurchaseSelection;
  paymentId?: string;
  /** Of the app that sent it. */
  appVersion?: string;
}

type Answer = { ok: boolean; reason: string; open?: boolean; intent?: Intent | null; version?: string; quote?: Record<string, unknown> };

/** What this phone sent, per account, to take it out of the cart once it is paid. */
const SENT_KEY = "omnidrop_checkout_sent:";
/** While the app waits with the screen on. */
const WAIT_MS = 4_000;

async function call(body: Record<string, unknown> | null, id?: string): Promise<Answer> {
  try {
    const response = await fetch(`/api/checkout-intents${id ? `?id=${encodeURIComponent(id)}` : ""}`, {
      method: body ? "POST" : "GET",
      headers: { ...(body && { "content-type": "application/json" }), ...sessionAuthHeaders() },
      ...(body && { body: JSON.stringify(body) }),
      credentials: "include",
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    const data = (await response.json()) as Partial<Answer>;
    return { ...data, ok: response.ok, reason: typeof data.reason === "string" ? data.reason : "" };
  } catch {
    return { ok: false, reason: "network" };
  }
}

function readSent(account: string): { id: string; items: PurchaseSelection["items"] } | null {
  try {
    const sent = JSON.parse(window.localStorage.getItem(SENT_KEY + account) ?? "null") as { id?: unknown; items?: unknown } | null;
    return sent && typeof sent.id === "string" && Array.isArray(sent.items) ? { id: sent.id, items: sent.items } : null;
  } catch {
    return null;
  }
}

function writeSent(account: string, intent: Intent | null) {
  try {
    if (intent?.selection) window.localStorage.setItem(SENT_KEY + account, JSON.stringify({ id: intent.id, items: intent.selection.items }));
    else window.localStorage.removeItem(SENT_KEY + account);
  } catch {
    // Without storage the purchase is still found on the server by the account.
  }
}

/** Null when it was cancelled; otherwise why not. */
export async function cancelPurchase(id: string): Promise<string | null> {
  const answer = await call({ action: "cancel", id });
  return answer.ok ? null : answer.reason;
}

/**
 * The quote this purchase is paid with: the one it already has or, when the
 * server asks for it, a new one. The server decides, so two tabs share it.
 */
export async function takeToPay(
  purchase: PendingPurchase,
  newQuote: () => Promise<QuoteRequestResult>,
): Promise<QuoteRequestResult | { reason: string }> {
  const claim = (quoteId?: string) =>
    call({ action: "claim", id: purchase.id, version: purchase.version, ...(quoteId && { quoteId }) });
  let answer = await claim();
  if (answer.reason === "quote_required") {
    const quoted = await newQuote();
    if (quoted.status !== "ok") return quoted;
    answer = await claim(quoted.quoteId);
  }
  const quote = answer.quote;
  if (
    !answer.ok || typeof answer.version !== "string" || typeof quote?.id !== "string" || typeof quote.expiresAt !== "number" ||
    typeof quote.piExchangeRate !== "number" || typeof quote.totalPi !== "number"
  ) {
    return { reason: answer.reason };
  }
  // The same screen can try again after a cancelled payment.
  purchase.version = answer.version;
  return { status: "ok", quoteId: quote.id, expiresAt: quote.expiresAt, piExchangeRate: quote.piExchangeRate, totalPi: quote.totalPi };
}

export interface CheckoutHandoff {
  native: boolean;
  /** The app may send its cart (Android, and switched on for this account). */
  canSend: boolean;
  /** The server already said whether it is switched on and what is pending. */
  checked: boolean;
  intent: Intent | null;
  send: (selection: PurchaseSelection) => Promise<boolean>;
  cancel: () => Promise<boolean>;
  /** The purchase as the server has it now; null when there is none, or no answer. */
  refresh: () => Promise<Intent | null>;
  dismiss: () => void;
}

export function useCheckoutHandoff({
  account,
  onPaid,
}: {
  /** The signed-in account once its saved cart is loaded; null switches everything off. */
  account: string | null;
  onPaid: (items: PurchaseSelection["items"]) => void;
}): CheckoutHandoff {
  const native = account !== null && isNativeApp();
  const [open, setOpen] = useState(false);
  const [checked, setChecked] = useState(false);
  const asking = useRef(false);
  const [intent, setIntent] = useState<Intent | null>(null);
  const paid = useRef(onPaid);
  paid.current = onPaid;
  /** Only the last answer counts: an old one never brings a closed purchase back. */
  const turn = useRef(0);

  const refresh = useCallback(async (): Promise<Intent | null> => {
    if (account === null) return null;
    const mine = (turn.current += 1);
    const sent = isNativeApp() ? readSent(account) : null;
    asking.current = true;
    const answer = await call(null, sent?.id);
    if (mine !== turn.current) return null;
    asking.current = false;
    // Without network nothing is known yet: it is asked again.
    if (answer.reason !== "network") setChecked(true);
    if (!answer.ok) return null;
    setOpen(answer.open === true);
    const next = answer.intent ?? null;
    if (sent && (!next || next.state === "closed" || next.state === "paid" || next.state === "verifying")) {
      writeSent(account, null);
      if (next && next.state !== "closed") paid.current(sent.items);
    } else if (isNativeApp() && next?.selection) {
      writeSent(account, next);
    }
    // A payment that ended is shown to the app until it is read; Pi Browser already said it.
    setIntent((current) => (next && next.state !== "closed" ? next : current?.state === "paid" || current?.state === "verifying" ? current : null));
    return next;
  }, [account]);

  useEffect(() => {
    turn.current += 1;
    asking.current = false;
    setChecked(false);
    setOpen(false);
    setIntent(null);
    if (account === null) return;
    const look = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [account, refresh]);

  const waiting = account !== null &&
    (!checked || (native && (intent?.state === "open" || intent?.state === "claimed" || intent?.state === "paying")));
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible" && !asking.current) void refresh();
    }, WAIT_MS);
    return () => window.clearInterval(timer);
  }, [waiting, refresh]);

  return {
    native,
    canSend: native && (open || intent !== null),
    checked,
    intent,
    refresh,
    send: async (selection) => {
      if (account === null) return false;
      turn.current += 1;
      asking.current = false;
      const answer = await call({ action: "create", ...selection, appVersion: nativeVersion() });
      if (!answer.ok || !answer.intent) {
        // Already open in Pi Browser, or paid: the notice says which.
        await refresh();
        return false;
      }
      turn.current += 1;
      writeSent(account, answer.intent);
      setIntent(answer.intent);
      return true;
    },
    cancel: async () => {
      if (!intent) return true;
      turn.current += 1;
      asking.current = false;
      const reason = await cancelPurchase(intent.id);
      await refresh();
      return reason === null;
    },
    dismiss: () => setIntent(null),
  };
}
