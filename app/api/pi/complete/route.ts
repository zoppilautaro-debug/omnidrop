import { completePiPayment, getPiPayment } from "@/lib/omnidrop/pi-platform-server";
import { isRecord, readBody, reply, text, type AdminClient, type JsonRecord } from "@/app/api/orders/shared";
import {
  PAYMENTS_TABLE,
  applyQuote,
  insertNewOrder,
  type OrderPaymentInfo,
} from "@/app/api/orders/order-rules";
import {
  PAYMENT_ID_PATTERN,
  TXID_PATTERN,
  openPaymentRequest,
  readPaymentRow,
  sameAmount,
  type PaymentRow,
  type PiActor,
} from "../payments";

/**
 * POST /api/pi/complete — server-side completion of a real Pi payment and
 * creation of the paid orders (Bloque 6B).
 *
 * Body: { paymentId, txid }, from the SDK's onReadyForServerCompletion or
 * from a payment found incomplete at login (onIncompletePaymentFound).
 *
 * The txid must be the blockchain transaction Pi has for the payment. Only
 * after Pi accepts the completion (HTTP 200) are the orders created, from the
 * server-priced copies recorded at approval; each order carries "payment"
 * (paid with Pi) in its payload. The payment reaches the app wallet: the
 * store and rider shares stay informative (no settlement, no escrow).
 * Idempotent: retries give the same answer and never duplicate orders.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** The order with its payment and a note on its first event ("new"). */
function withPayment(order: JsonRecord, info: OrderPaymentInfo): JsonRecord {
  const note = `Pagado con Pi Testnet · pago ${info.paymentId}`;
  const events = Array.isArray(order.events) ? [...order.events] : [];
  const first = isRecord(events[0]) ? events[0] : null;
  if (first) {
    events[0] = { ...first, note: typeof first.note === "string" && first.note ? `${first.note} · ${note}` : note };
  }
  return { ...order, events, payment: info };
}

/**
 * Creates the paid orders one by one: each re-reads its quote (so every
 * store is marked used) with the price locked at approval. An order that
 * already exists for this same payment counts as created (a retry).
 *
 * R3: "retry" when any failure is temporary (database or quote store down):
 * the payment stays pending with its drafts and the next completion call
 * tries again. Only a final refusal (quote used or not matching, id taken by
 * another order) makes it "missing" (manual refund).
 */
async function createPaidOrders(
  client: AdminClient,
  actor: PiActor,
  row: PaymentRow,
  info: OrderPaymentInfo,
): Promise<"created" | "missing" | "retry"> {
  const drafts = row.drafts ?? [];
  if (drafts.length === 0) return "missing";
  let missing = 0;
  let retry = 0;
  for (const draft of drafts) {
    const order = withPayment(draft.order, info);
    const quoted = await applyQuote(client, row.quote_id, order, actor, { ignoreExpiry: true, realPayment: true });
    if ("reason" in quoted) {
      if (quoted.status >= 500) retry += 1;
      else missing += 1;
      continue;
    }
    const outcome = await insertNewOrder(client, actor, quoted.order, draft.secrets, quoted);
    if (outcome.ok) continue;
    if (outcome.reason === "supabase_error" || outcome.reason === "custody_store_unavailable") {
      retry += 1;
      continue;
    }
    const existing = outcome.reason === "already_exists" ? (outcome.current?.payload ?? null) : null;
    const existingPayment = existing && isRecord(existing.payment) ? existing.payment : null;
    if (existingPayment?.paymentId !== info.paymentId) missing += 1;
  }
  if (retry > 0) return "retry";
  return missing === 0 ? "created" : "missing";
}

export async function POST(request: Request) {
  const opened = await openPaymentRequest(request);
  if ("response" in opened) return opened.response;
  const { client, actor } = opened;

  const body = await readBody(request);
  const paymentId = text(body?.paymentId);
  const txid = text(body?.txid);
  if (!paymentId || !PAYMENT_ID_PATTERN.test(paymentId)) return reply(422, { ok: false, reason: "invalid_payment" });
  if (!txid || !TXID_PATTERN.test(txid)) return reply(422, { ok: false, reason: "invalid_txid" });

  const stored = await readPaymentRow(client, paymentId);
  if (stored.failed) return reply(503, { ok: false, reason: "payments_unavailable", table: PAYMENTS_TABLE });
  const row = stored.row;
  if (row && row.customer_uid !== actor.uid) return reply(403, { ok: false, reason: "payment_forbidden" });
  // Completion retried after it worked: same answer, nothing new.
  if (row && row.status === "completed" && row.order_status !== "pending") {
    return reply(200, {
      ok: true,
      paymentId,
      txid: row.txid ?? txid,
      orderIds: row.order_ids,
      orderStatus: row.order_status,
    });
  }

  const fetched = await getPiPayment(paymentId);
  if (!fetched.ok) return reply(fetched.status, { ok: false, reason: fetched.reason });
  const payment = fetched.payment;
  if (payment.user_uid !== actor.uid) return reply(403, { ok: false, reason: "payment_user_mismatch" });
  if (payment.status.cancelled || payment.status.user_cancelled) {
    if (row && row.status === "approved") {
      // R9: a cancelled payment creates no order: its order codes are dropped.
      await client
        .from(PAYMENTS_TABLE)
        .update({ status: "cancelled", drafts: null, updated_by: actor.label })
        .eq("payment_id", paymentId);
    }
    return reply(409, { ok: false, reason: "payment_cancelled" });
  }
  // The txid must be the blockchain transaction Pi has for this payment.
  if (!payment.transaction || payment.transaction.txid !== txid) {
    return reply(422, { ok: false, reason: "txid_mismatch" });
  }
  if (row && !sameAmount(payment.amount, row.amount_pi)) return reply(422, { ok: false, reason: "amount_mismatch" });

  // Server-side completion. Without a 200 from Pi there is no order (Pi docs).
  if (!payment.status.developer_completed) {
    const completed = await completePiPayment(paymentId, txid);
    if (!completed.ok) return reply(completed.status, { ok: false, reason: completed.reason });
    if (!completed.payment.status.developer_completed) {
      return reply(502, { ok: false, reason: "pi_not_completed" });
    }
  }

  const completedAt = new Date().toISOString();
  if (!row) {
    // Approved outside this flow: Pi is settled, but there is no priced order
    // to create. Recorded for a manual refund (founder decision).
    const recorded = await client.from(PAYMENTS_TABLE).insert({
      payment_id: paymentId,
      customer_uid: actor.uid,
      quote_id: text(payment.metadata.quoteId) ?? "unknown",
      amount_pi: payment.amount,
      order_ids: [],
      drafts: null,
      status: "completed",
      order_status: "missing",
      txid,
      network: payment.network,
      completed_at: completedAt,
      updated_by: actor.label,
    });
    // R3: not recorded yet: answer 503 so the completion is retried and recorded.
    if (recorded.error && recorded.error.code !== "23505") {
      return reply(503, { ok: false, reason: "payments_unavailable", table: PAYMENTS_TABLE });
    }
    return reply(200, { ok: true, paymentId, txid, orderIds: [], orderStatus: "missing" });
  }

  const marked = await client
    .from(PAYMENTS_TABLE)
    .update({ status: "completed", txid, completed_at: completedAt, updated_by: actor.label })
    .eq("payment_id", paymentId);
  if (marked.error) return reply(503, { ok: false, reason: "payments_unavailable", table: PAYMENTS_TABLE });

  const info: OrderPaymentInfo = { paymentId, txid, amountPi: row.amount_pi, network: payment.network };
  const orderStatus = await createPaidOrders(client, actor, row, info);
  // R3: a temporary failure keeps order_status "pending" (and the drafts), so
  // the next completion call (Pi SDK or incomplete payment at login) retries.
  if (orderStatus === "retry") return reply(503, { ok: false, reason: "orders_pending" });
  // The custody codes now live in omnidrop_order_secrets: drop the copies.
  // R9: "missing" keeps the orders (for the manual refund) without the codes.
  const drafts = orderStatus === "created" ? null : (row.drafts ?? []).map((draft) => ({ order: draft.order, secrets: {} }));
  const saved = await client
    .from(PAYMENTS_TABLE)
    .update({ order_status: orderStatus, drafts, updated_by: actor.label })
    .eq("payment_id", paymentId);
  if (saved.error) return reply(503, { ok: false, reason: "payments_unavailable", table: PAYMENTS_TABLE });
  return reply(200, { ok: true, paymentId, txid, orderIds: row.order_ids, orderStatus });
}
