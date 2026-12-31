import { completePiPayment, getPiPayment } from "@/lib/omnidrop/pi-platform-server";
import { isRecord, text, type AdminClient, type JsonRecord } from "@/app/api/orders/shared";
import {
  PAYMENTS_TABLE,
  applyQuote,
  insertNewOrder,
  type OrderPaymentInfo,
} from "@/app/api/orders/order-rules";
import { readPaymentRow, sameAmount, type PaymentRow, type PiActor } from "./payments";

/**
 * Settles one signed Pi payment: completes it at Pi and creates its paid orders. Shared by
 * /api/pi/complete (the phone that paid) and /api/pi/reconcile (nobody came back, or the
 * database failed halfway), so there is one set of rules.
 *
 * The amount, the payer, the network and the txid are those Pi has. Only after Pi accepts the
 * completion are the orders created, from the server-priced copies recorded at approval; each
 * one carries "payment" (paid with Pi) in its payload. The payment reaches the app wallet: the
 * store and rider shares stay informative (no settlement, no escrow).
 * Idempotent: repeating it gives the same answer and never duplicates nor loses an order.
 */

export interface SettleResult {
  status: number;
  body: JsonRecord;
}
const refuse = (status: number, reason: string, more: JsonRecord = {}): SettleResult => ({
  status,
  body: { ok: false, reason, ...more },
});
/** A second payment of a quote already paid: one quote has one live payment, so it is filed under its own. */
const EXTRA = "extra:";
const unavailable = () => refuse(503, "payments_unavailable", { table: PAYMENTS_TABLE });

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
 * already exists for this same payment counts as created (a retry), once
 * its custody codes are saved too (insertNewOrder).
 *
 * R3: "retry" when any failure is temporary (database or quote store down):
 * the payment stays pending with its drafts and the next call tries again.
 * Only a final refusal (quote used or not matching, id taken by another
 * order) makes it "missing" (manual refund).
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
    const outcome = await insertNewOrder(client, actor, quoted.order, draft.secrets, quoted, info.paymentId);
    if (outcome.ok) continue;
    if (outcome.reason === "supabase_error" || outcome.reason === "custody_store_unavailable") retry += 1;
    else missing += 1;
  }
  if (retry > 0) return "retry";
  return missing === 0 ? "created" : "missing";
}

/** txid: the one the phone sent, which must be Pi's; null (reconcile) takes Pi's. */
export async function settlePayment(
  client: AdminClient,
  actor: PiActor,
  paymentId: string,
  sentTxid: string | null,
): Promise<SettleResult> {
  const stored = await readPaymentRow(client, paymentId);
  if (stored.failed) return unavailable();
  const row = stored.row;
  if (row && row.customer_uid !== actor.uid) return refuse(403, "payment_forbidden");
  // Completion retried after it worked: same answer, nothing new.
  if (row && row.status === "completed" && row.order_status !== "pending") {
    return {
      status: 200,
      body: { ok: true, paymentId, txid: row.txid ?? sentTxid, orderIds: row.order_ids, orderStatus: row.order_status },
    };
  }

  const fetched = await getPiPayment(paymentId);
  if (!fetched.ok) return refuse(fetched.status, fetched.reason);
  const payment = fetched.payment;
  if (payment.identifier !== paymentId) return refuse(502, "pi_payment_mismatch");
  if (payment.user_uid !== actor.uid) return refuse(403, "payment_user_mismatch");
  if (payment.status.cancelled || payment.status.user_cancelled) {
    if (row && row.status === "approved") {
      // R9: a cancelled payment creates no order: its order codes are dropped.
      await client
        .from(PAYMENTS_TABLE)
        .update({ status: "cancelled", drafts: null, updated_by: actor.label })
        .eq("payment_id", paymentId)
        .eq("status", "approved");
    }
    return refuse(409, "payment_cancelled");
  }
  // The txid must be the blockchain transaction Pi has for this payment.
  const txid = payment.transaction?.txid;
  if (!txid || (sentTxid !== null && txid !== sentTxid)) return refuse(422, "txid_mismatch");
  // R9: this deploy works on Pi Testnet only.
  if (payment.network !== "Pi Testnet") return refuse(422, "payment_network");
  if (payment.direction !== null && payment.direction !== "user_to_app") return refuse(422, "payment_direction");
  if (row && !sameAmount(payment.amount, row.amount_pi)) return refuse(422, "amount_mismatch");
  if (row && !row.quote_id.startsWith(EXTRA) && text(payment.metadata.quoteId) !== row.quote_id) return refuse(422, "payment_metadata_mismatch");

  // Server-side completion. Without a 200 from Pi there is no order (Pi docs).
  if (!payment.status.developer_completed) {
    const completed = await completePiPayment(paymentId, txid);
    if (!completed.ok) return refuse(completed.status, completed.reason);
    if (!completed.payment.status.developer_completed) return refuse(502, "pi_not_completed");
  }

  const completedAt = new Date().toISOString();
  if (!row) {
    // Approved outside this flow: Pi is settled, but there is no priced order
    // to create. Recorded for a manual refund (founder decision).
    const record = (quoteId: string) =>
      client.from(PAYMENTS_TABLE).insert({
        payment_id: paymentId,
        customer_uid: actor.uid,
        quote_id: quoteId,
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
    let { error } = await record(text(payment.metadata.quoteId) ?? "unknown");
    if (error?.code === "23505") {
      // Recorded meanwhile, or its quote already has another payment: it is never left out of the books.
      const again = await readPaymentRow(client, paymentId);
      if (again.failed) return unavailable();
      error = again.row ? null : (await record(EXTRA + paymentId)).error;
    }
    // R3: not recorded yet: answer 503 so the completion is retried and recorded.
    if (error) return unavailable();
    return { status: 200, body: { ok: true, paymentId, txid, orderIds: [], orderStatus: "missing" } };
  }

  const mark = (more: JsonRecord = {}) =>
    client
      .from(PAYMENTS_TABLE)
      .update({ status: "completed", txid, completed_at: completedAt, updated_by: actor.label, ...more })
      .eq("payment_id", paymentId);
  let marked = await mark();
  // Closed here but signed at Pi, and its quote was paid by another payment: kept apart, for a manual refund.
  if (marked.error?.code === "23505") marked = await mark({ quote_id: EXTRA + paymentId });
  if (marked.error) return unavailable();

  const info: OrderPaymentInfo = { paymentId, txid, amountPi: row.amount_pi, network: payment.network };
  const orderStatus = await createPaidOrders(client, actor, row, info);
  // R3: a temporary failure keeps order_status "pending" (and the drafts). Pi will not report this
  // payment again, so if the phone gives up /api/pi/reconcile finishes it.
  if (orderStatus === "retry") return refuse(503, "orders_pending");
  // The custody codes now live in omnidrop_order_secrets: drop the copies.
  // R9: "missing" keeps the orders (for the manual refund) without the codes.
  const drafts = orderStatus === "created" ? null : (row.drafts ?? []).map((draft) => ({ order: draft.order, secrets: {} }));
  const saved = await client
    .from(PAYMENTS_TABLE)
    .update({ order_status: orderStatus, drafts, updated_by: actor.label })
    .eq("payment_id", paymentId)
    .eq("order_status", "pending");
  if (saved.error) return unavailable();
  return { status: 200, body: { ok: true, paymentId, txid, orderIds: row.order_ids, orderStatus } };
}
