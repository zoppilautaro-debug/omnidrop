import { roundPi } from "@/lib/omnidrop/pricing";
import { approvePiPayment, cancelPiPayment, getPiPayment } from "@/lib/omnidrop/pi-platform-server";
import {
  ID_PATTERN,
  isRecord,
  readBody,
  readSecrets,
  reply,
  text,
  type AdminClient,
} from "@/app/api/orders/shared";
import {
  PAYMENTS_TABLE,
  applyQuote,
  creationError,
  validateOrder,
  withoutPaymentFields,
} from "@/app/api/orders/order-rules";
import {
  MAX_PAID_ORDERS,
  PAYMENT_ID_PATTERN,
  openPaymentRequest,
  readPaymentRow,
  sameAmount,
  type PaymentDraft,
} from "../payments";

/**
 * POST /api/pi/approve — server-side approval of a real Pi payment (Bloque 6B).
 *
 * Body: { paymentId, quoteId, orders: [{ order, secrets }] }, sent from the
 * SDK's onReadyForServerApproval. Testnet deploy and verified Pi session only.
 *
 * Checks, with the payment read from Pi (never the device's word):
 * - the payer is this session's Pi user and the payment is still open;
 * - its metadata (quoteId, orderIds) matches the request;
 * - every order is fresh and matches the quote (alive, own, not used yet), and
 *   the server prices it with the POST /api/orders rules; the sum of those
 *   prices must be the payment amount;
 * - the order ids are free and no other open payment holds the quote.
 * Then it records the payment (omnidrop_payments, with the server-priced
 * orders kept until /api/pi/complete creates them) and approves it at Pi.
 *
 * A refusal once the payment is known also cancels it at Pi, so the user's
 * payment screen closes. Idempotent: the SDK retries approvals.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Other payments on the same quote: a completed one means the quote is paid;
 * an open one that the user already signed blocks a second payment. Pi
 * cancels an unsigned open payment when a new one starts (SDK docs), so those
 * are closed here too.
 */
async function quoteHolder(
  client: AdminClient,
  quoteId: string,
  paymentId: string,
): Promise<{ failed: true } | { failed: false; reason: string | null }> {
  const { data, error } = await client
    .from(PAYMENTS_TABLE)
    .select("payment_id,status")
    .eq("quote_id", quoteId)
    .neq("payment_id", paymentId)
    .in("status", ["approved", "completed"]);
  if (error) return { failed: true };
  for (const other of (data ?? []) as { payment_id: string; status: string }[]) {
    if (other.status === "completed") return { failed: false, reason: "quote_paid" };
    const live = await getPiPayment(other.payment_id);
    const closed =
      live.ok &&
      (live.payment.status.cancelled || live.payment.status.user_cancelled || live.payment.transaction === null);
    if (!closed) return { failed: false, reason: "quote_in_payment" };
    // R3: an unsigned open payment is also cancelled at Pi, not only here.
    if (live.ok && !live.payment.status.cancelled && !live.payment.status.user_cancelled) {
      await cancelPiPayment(other.payment_id);
    }
    await client
      .from(PAYMENTS_TABLE)
      .update({ status: "cancelled" })
      .eq("payment_id", other.payment_id)
      .eq("status", "approved");
  }
  return { failed: false, reason: null };
}

export async function POST(request: Request) {
  const opened = await openPaymentRequest(request);
  if ("response" in opened) return opened.response;
  const { client, actor } = opened;

  const body = await readBody(request);
  const paymentId = text(body?.paymentId);
  const quoteId = text(body?.quoteId);
  if (!paymentId || !PAYMENT_ID_PATTERN.test(paymentId)) return reply(422, { ok: false, reason: "invalid_payment" });
  if (!quoteId || !ID_PATTERN.test(quoteId)) return reply(422, { ok: false, reason: "invalid_quote" });

  // Approval retried by the SDK: the payment is already recorded here.
  const known = await readPaymentRow(client, paymentId);
  if (known.failed) return reply(503, { ok: false, reason: "payments_unavailable", table: PAYMENTS_TABLE });
  if (known.row) {
    const row = known.row;
    if (row.customer_uid !== actor.uid) return reply(403, { ok: false, reason: "payment_forbidden" });
    if (row.quote_id !== quoteId) return reply(422, { ok: false, reason: "payment_metadata_mismatch" });
    if (row.status === "cancelled") return reply(409, { ok: false, reason: "payment_cancelled" });
    const live = await getPiPayment(paymentId);
    if (!live.ok) return reply(live.status, { ok: false, reason: live.reason });
    if (!live.payment.status.developer_approved) {
      const approved = await approvePiPayment(paymentId);
      if (!approved.ok) return reply(approved.status, { ok: false, reason: approved.reason });
    }
    return reply(200, { ok: true, paymentId, amountPi: row.amount_pi, orderIds: row.order_ids });
  }

  // The payment as Pi knows it: payer and amount come from Pi, not the device.
  const fetched = await getPiPayment(paymentId);
  if (!fetched.ok) return reply(fetched.status, { ok: false, reason: fetched.reason });
  const payment = fetched.payment;
  if (payment.user_uid !== actor.uid) return reply(403, { ok: false, reason: "payment_user_mismatch" });
  if (payment.status.cancelled || payment.status.user_cancelled) {
    return reply(409, { ok: false, reason: "payment_cancelled" });
  }

  // From here a refusal also cancels the payment at Pi, so its screen closes.
  // Server trouble (5xx) does not: the SDK retries the approval later.
  const refuse = async (status: number, reason: string) => {
    if (status < 500) await cancelPiPayment(paymentId);
    return reply(status, { ok: false, reason });
  };

  if (payment.direction !== null && payment.direction !== "user_to_app") return refuse(422, "payment_direction");
  if (text(payment.metadata.quoteId) !== quoteId) return refuse(422, "payment_metadata_mismatch");

  const rawOrders: unknown[] = Array.isArray(body?.orders) ? (body?.orders as unknown[]) : [];
  if (rawOrders.length === 0 || rawOrders.length > MAX_PAID_ORDERS) return refuse(422, "invalid_orders");

  // Every order as POST /api/orders would take it, priced by the server.
  const drafts: PaymentDraft[] = [];
  const orderIds: string[] = [];
  // R3: one order per store in a payment (a quote has one use per store, so a
  // second one could never be created and would end as a paid "missing").
  const storeIds = new Set<string>();
  let expectedPi = 0;
  for (const raw of rawOrders) {
    if (!isRecord(raw)) return refuse(422, "invalid_orders");
    const checked = validateOrder(raw.order);
    if ("reason" in checked) return refuse(422, checked.reason);
    const creation = creationError(checked.order);
    if (creation) return refuse(422, creation);
    // Mandados keep the simulated balance in this block (founder decision).
    if (checked.order.isCourier === true) return refuse(422, "courier_not_supported");
    const sentSecrets = readSecrets(raw.secrets);
    if (sentSecrets === null || checked.inlineSecrets === null) return refuse(422, "invalid_secrets");
    const id = checked.order.id as string;
    if (orderIds.includes(id)) return refuse(422, "duplicate_order");
    const storeId = String(checked.order.storeId);
    if (storeIds.has(storeId)) return refuse(422, "duplicate_store");
    storeIds.add(storeId);
    const order = withoutPaymentFields({ ...checked.order, customer: `@${actor.username}` });
    const quoted = await applyQuote(client, quoteId, order, actor, { realPayment: true });
    if ("reason" in quoted) return refuse(quoted.status, quoted.reason);
    const total = quoted.order.total;
    if (typeof total !== "number" || !Number.isFinite(total) || total < 0) return refuse(422, "invalid_total");
    expectedPi += total;
    orderIds.push(id);
    drafts.push({ order: quoted.order, secrets: { ...checked.inlineSecrets, ...sentSecrets } });
  }
  expectedPi = roundPi(expectedPi);
  if (expectedPi <= 0 || !sameAmount(payment.amount, expectedPi)) return refuse(422, "amount_mismatch");
  const metadataIds = payment.metadata.orderIds;
  if (
    metadataIds !== undefined &&
    (!Array.isArray(metadataIds) ||
      metadataIds.length !== orderIds.length ||
      metadataIds.some((id) => typeof id !== "string" || !orderIds.includes(id)))
  ) {
    return refuse(422, "payment_metadata_mismatch");
  }

  // Order ids are made on the device: they must still be free.
  const taken = await client.from("omnidrop_orders").select("id").in("id", orderIds).limit(1);
  if (taken.error) return reply(503, { ok: false, reason: "orders_unavailable" });
  if ((taken.data ?? []).length > 0) return refuse(409, "order_id_taken");

  const holder = await quoteHolder(client, quoteId, paymentId);
  if (holder.failed) return reply(503, { ok: false, reason: "payments_unavailable", table: PAYMENTS_TABLE });
  if (holder.reason) return refuse(409, holder.reason);

  const { error } = await client.from(PAYMENTS_TABLE).insert({
    payment_id: paymentId,
    customer_uid: actor.uid,
    quote_id: quoteId,
    amount_pi: expectedPi,
    order_ids: orderIds,
    drafts,
    status: "approved",
    network: payment.network,
    updated_by: actor.label,
  });
  if (error && error.code !== "23505") {
    return reply(503, { ok: false, reason: "payments_unavailable", table: PAYMENTS_TABLE });
  }
  if (error) {
    // 23505: either the same approval arrived twice at once (this payment is
    // recorded) or, R3, another live payment took this quote first (unique
    // index omnidrop_payments_live_quote_idx): that one wins.
    const again = await readPaymentRow(client, paymentId);
    if (again.failed) return reply(503, { ok: false, reason: "payments_unavailable", table: PAYMENTS_TABLE });
    if (!again.row) return refuse(409, "quote_in_payment");
  }

  if (!payment.status.developer_approved) {
    const approved = await approvePiPayment(paymentId);
    // The SDK retries the approval; the recorded payment makes it idempotent.
    if (!approved.ok) return reply(approved.status, { ok: false, reason: approved.reason });
  }
  return reply(200, { ok: true, paymentId, amountPi: expectedPi, orderIds });
}
