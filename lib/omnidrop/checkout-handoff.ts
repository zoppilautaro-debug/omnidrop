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
  /** Once it is paid. */
  orderIds?: string[];
  /** Of the app that sent it. */
  appVersion?: string;
}

type Answer = { ok: boolean; reason: string; open?: boolean; intent?: Intent | null; version?: string; quote?: Record<string, unknown> };

/** What this phone sent, per account, to take it out of the cart once it is paid. */
const SENT_KEY = "omnidrop_checkout_sent:";
/** While the app waits with the screen on, and just back from Pi Browser. */
const WAIT_MS = 4_000;
const RETURN_WAIT_MS = 1_000;
/** Pi Browser did not open: the button is there again. */
const LEAVE_MS = 3_000;
/** Answers to wait for, just back, while the payment is not there yet: taken to pay, or already being paid. */
const PATIENCE = { claimed: 3, paying: 8 } as const;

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

interface Sent {
  id: string;
  items: PurchaseSelection["items"];
  /** The person went to Pi Browser with it: opening the app again looks at the payment first. */
  went?: boolean;
}

function readSent(account: string): Sent | null {
  try {
    const sent = JSON.parse(window.localStorage.getItem(SENT_KEY + account) ?? "null") as Partial<Sent> | null;
    return sent && typeof sent.id === "string" && Array.isArray(sent.items) ? { id: sent.id, items: sent.items, went: sent.went === true } : null;
  } catch {
    return null;
  }
}

function writeSent(account: string, intent: Intent | null, went = false) {
  try {
    if (intent?.selection) window.localStorage.setItem(SENT_KEY + account, JSON.stringify({ id: intent.id, items: intent.selection.items, went } satisfies Sent));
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
  refresh: () => Promise<void>;
  dismiss: () => void;
  /**
   * The way to Pi Browser and back. It is set when leaving, so the first thing seen
   * when the app is in front again is never the cart that was left behind.
   */
  crossing: "leaving" | "returning" | null;
  /** The last question had no answer. */
  offline: boolean;
  leave: () => void;
  stay: () => void;
}

export function useCheckoutHandoff({
  uid,
  account,
  onPaid,
}: {
  /** The signed-in account, from the first moment. */
  uid: string | null;
  /** The signed-in account once its saved cart is loaded; null switches everything off. */
  account: string | null;
  onPaid: (items: PurchaseSelection["items"], orderIds: string[]) => void;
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
  const [offline, setOffline] = useState(false);
  // Android closed the app meanwhile: it opens looking at the payment too.
  const [crossing, setCrossing] = useState<CheckoutHandoff["crossing"]>(() =>
    uid !== null && isNativeApp() && readSent(uid)?.went ? "returning" : null);
  const way = useRef(crossing);
  way.current = crossing;
  /** Answers since the app is back that say it is not paid yet. */
  const waits = useRef(0);

  const refresh = useCallback(async (): Promise<void> => {
    if (account === null) return;
    const mine = (turn.current += 1);
    const sent = isNativeApp() ? readSent(account) : null;
    asking.current = true;
    const answer = await call(null, sent?.id);
    if (mine !== turn.current) return;
    asking.current = false;
    setOffline(answer.reason === "network");
    // Without network nothing is known yet: it is asked again.
    if (answer.reason !== "network") setChecked(true);
    if (!answer.ok) return;
    setOpen(answer.open === true);
    const next = answer.intent ?? null;
    if (sent && (!next || next.state === "closed" || next.state === "paid" || next.state === "verifying")) {
      writeSent(account, null);
      if (next && next.state !== "closed") paid.current(sent.items, next.state === "paid" ? next.orderIds ?? [] : []);
    } else if (isNativeApp() && next?.selection) {
      writeSent(account, next, sent?.id === next.id && sent.went);
    }
    // A payment that ended is shown to the app until it is read; Pi Browser already said it.
    setIntent((current) => (next && next.state !== "closed" ? next : current?.state === "paid" || current?.state === "verifying" ? current : null));
    // Back from Pi Browser: this answer decides what is behind the logo.
    if (way.current === "returning" && document.visibilityState === "visible") {
      waits.current += 1;
      const patience = next?.state === "claimed" || next?.state === "paying" ? PATIENCE[next.state] : 0;
      if (waits.current >= patience) setCrossing(null);
    }
  }, [account]);

  useEffect(() => {
    turn.current += 1;
    asking.current = false;
    setChecked(false);
    setOpen(false);
    setIntent(null);
    if (account === null) return;
    const look = () => {
      const front = document.visibilityState === "visible";
      if (way.current === "leaving" || (!front && isNativeApp() && readSent(account)?.went)) setCrossing("returning");
      if (front) return void refresh();
      // What was asked before leaving says nothing about the payment.
      waits.current = 0;
      turn.current += 1;
      asking.current = false;
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [account, refresh]);

  useEffect(() => {
    if (crossing !== "leaving") return;
    const timer = window.setTimeout(() => {
      if (document.visibilityState === "visible") setCrossing((now) => (now === "leaving" ? null : now));
    }, LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [crossing]);

  const waiting = account !== null &&
    (!checked || crossing === "returning" || (native && (intent?.state === "open" || intent?.state === "claimed" || intent?.state === "paying")));
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible" && !asking.current) void refresh();
    }, crossing === "returning" ? RETURN_WAIT_MS : WAIT_MS);
    return () => window.clearInterval(timer);
  }, [waiting, crossing, refresh]);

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
    crossing,
    offline,
    leave: () => {
      if (account === null || !intent) return;
      writeSent(account, intent, true);
      waits.current = 0;
      setCrossing("leaving");
    },
    stay: () => setCrossing(null),
  };
}
