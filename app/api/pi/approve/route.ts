import { matchesPaymentMemo, roundPi } from "@/lib/omnidrop/pricing";
import { approvePiPayment, cancelPiPayment, getPiPayment, type PiPaymentDTO } from "@/lib/omnidrop/pi-platform-server";
import {
  ID_PATTERN,
  isRecord,
  overMemoryLimit,
  rateLimitedReply,
  readBody,
  readSecrets,
  recentRowTimes,
  reply,
  text,
  type AdminClient,
} from "@/app/api/orders/shared";
import {
  PAYMENTS_TABLE,
  applyQuote,
  cleanNewOrder,
  creationError,
  findPaymentHolding,
  hasCustodyCodes,
  validateOrder,
} from "@/app/api/orders/order-rules";
import {
  MAX_PAID_ORDERS,
  PAYMENT_ID_PATTERN,
  openPaymentRequest,
  readPaymentRow,
  sameAmount,
  type PaymentDraft,
  type PaymentRow,
} from "../payments";
import { isDemoLocalEnv } from "@/lib/system-config";
import { availabilityFor } from "@/lib/omnidrop/store-availability";
import { readStoreOperations, unavailableStoreResponse } from "@/lib/omnidrop/store-availability-server";

/**
 * POST /api/pi/approve — server-side approval of a real Pi payment (Bloque 6B).
 *
 * Body: { paymentId, quoteId, orders: [{ order, secrets }] }, sent from the
 * SDK's onReadyForServerApproval. Testnet deploy and verified Pi session only.
 *
 * Checks, with the payment read from Pi (never the device's word):
 * - the payer is this session's Pi user and the payment is still open;
 * - its metadata (quoteId, orderIds) and its memo, what the user reads in the wallet,
 *   name exactly these orders;
 * - every order is fresh and matches the quote (alive, own, not used yet), and
 *   the server prices it with the POST /api/orders rules; the sum of those
 *   prices must be the payment amount;
 * - the order ids are free and no other open payment holds the quote.
 * Then it records the payment (omnidrop_payments, with the server-priced
 * orders kept until /api/pi/complete creates them) and approves it at Pi.
 *
 * A refusal once the payment is known also cancels it at Pi, so the user's
 * payment screen closes. Idempotent: the SDK retries approvals.
 *
 * R9: only Pi Testnet payments; when Pi does not answer about another payment
 * the approval waits (503, retried) instead of refusing; abandoned payments
 * (30 min unsigned, as Pi confirms) are closed and their order codes dropped.
 *
 * R10: at most 30 calls per minute per user (memory) and 10 new payments per
 * 10 minutes per user (omnidrop_payments). A limit answers 429 before asking
 * Pi and never cancels the payment: the SDK retries the approval later.
 *
 * HOR-E: a store may close, pause or be suspended after the quote. Until Pi
 * approves the payment (the user signs only after that), all its stores must
 * still take orders; once Pi approved it, retries stay idempotent.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function cancellationConfirmed(paymentId: string, payment: PiPaymentDTO): boolean {
  return payment.identifier === paymentId && payment.transaction === null &&
    (payment.status.cancelled || payment.status.user_cancelled);
}

async function confirmCancellation(paymentId: string): Promise<boolean> {
  const result = await cancelPiPayment(paymentId);
  return result.ok && cancellationConfirmed(paymentId, result.payment);
}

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
): Promise<{ failed: boolean; reason: string | null }> {
  const { data, error } = await client
    .from(PAYMENTS_TABLE)
    .select("payment_id,status")
    .eq("quote_id", quoteId)
    .neq("payment_id", paymentId)
    .in("status", ["approved", "completed"]);
  if (error) return { failed: true, reason: "payments_unavailable" };
  for (const other of (data ?? []) as { payment_id: string; status: string }[]) {
    if (other.status === "completed") return { failed: false, reason: "quote_paid" };
    const live = await getPiPayment(other.payment_id);
    // R9: Pi did not answer: retry later, never refuse (and cancel) the new payment.
    if (!live.ok) return { failed: true, reason: "pi_unreachable" };
    const closed =
      (live.payment.status.cancelled || live.payment.status.user_cancelled || live.payment.transaction === null);
    if (!closed) return { failed: false, reason: "quote_in_payment" };
    // R3: an unsigned open payment is also cancelled at Pi, not only here.
    if (!live.payment.status.cancelled && !live.payment.status.user_cancelled) {
      if (!(await confirmCancellation(other.payment_id))) {
        return { failed: true, reason: "previous_cancel_failed" };
      }
    }
    await client
      .from(PAYMENTS_TABLE)
      .update({ status: "cancelled", drafts: null })
      .eq("payment_id", other.payment_id)
      .eq("status", "approved");
  }
  return { failed: false, reason: null };
}

/** R9: an approved payment still unsigned after this long counts as abandoned. */
const ABANDONED_MS = 30 * 60 * 1000;

/**
 * R9: closes this customer's abandoned payments (approved here more than
 * 30 min ago) and drops their order codes. Only when Pi answers that the
 * payment is cancelled or still unsigned; if Pi does not answer it is kept.
 * A failed cancellation defers approval until Pi confirms it.
 */
async function closeAbandoned(client: AdminClient, customerUid: string, paymentId: string) {
  const { data, error } = await client
    .from(PAYMENTS_TABLE)
    .select("payment_id")
    .eq("customer_uid", customerUid)
    .eq("status", "approved")
    .neq("payment_id", paymentId)
    .lt("created_at", new Date(Date.now() - ABANDONED_MS).toISOString())
    .limit(10);
  if (error) return true;
  for (const other of (data ?? []) as { payment_id: string }[]) {
    const live = await getPiPayment(other.payment_id);
    if (!live.ok) continue;
    const status = live.payment.status;
    const cancelled = status.cancelled || status.user_cancelled;
    if (!cancelled && live.payment.transaction !== null) continue;
    if (!cancelled && !(await confirmCancellation(other.payment_id))) return false;
    await client
      .from(PAYMENTS_TABLE)
      .update({ status: "cancelled", drafts: null })
      .eq("payment_id", other.payment_id)
      .eq("status", "approved");
  }
  return true;
}

// HOR-E only applies before approval. Unlike R9 abandonment, even an unsigned
// developer approval may belong to a concurrent SDK request we must recover.
function hasPaymentProgress(payment: PiPaymentDTO): boolean {
  return payment.status.developer_approved || payment.transaction !== null ||
    payment.status.transaction_verified || payment.status.developer_completed;
}

const uncertainCancellation = () => reply(503, { ok: false, reason: "store_cancel_unconfirmed" });

async function cancelForStore(payment: PiPaymentDTO): Promise<PiPaymentDTO | null> {
  const id = payment.identifier;
  const matches = (other: PiPaymentDTO) => other.identifier === id && other.user_uid === payment.user_uid;
  const result = await cancelPiPayment(id);
  const observed = result.ok && matches(result.payment) ? result.payment : null;
  if (observed && cancellationConfirmed(id, observed) && !hasPaymentProgress(observed)) return observed;

  // A timeout, conflict or ambiguous DTO cannot tell us who won the race.
  // Never let a stale GET erase evidence of approval or a transaction.
  const live = await getPiPayment(id);
  if (!live.ok || !matches(live.payment)) return null;
  if (observed && hasPaymentProgress(observed) && !hasPaymentProgress(live.payment)) return null;
  return live.payment;
}

// A single conditional write clears the drafts. Zero rows is a conflict, not
// success: let the next request read the winner's state before proceeding.
async function saveStoreCancellation(client: AdminClient, paymentId: string): Promise<Response | null> {
  const { data, error } = await client
    .from(PAYMENTS_TABLE)
    .update({ status: "cancelled", drafts: null })
    .eq("payment_id", paymentId)
    .eq("status", "approved")
    .eq("order_status", "pending")
    .is("txid", null)
    .select("payment_id")
    .single();
  if (error || data?.payment_id !== paymentId) {
    return reply(503, { ok: false, reason: "store_cancel_write_failed" });
  }
  return null;
}

/** Return the latest Pi state so a concurrent approval is never sent twice. */
async function blockedByStore(
  client: AdminClient,
  payment: PiPaymentDTO,
  storeIds: Iterable<string>,
  recorded: boolean,
): Promise<Response | PiPaymentDTO> {
  let current = payment;
  let blockedId: string | undefined;
  if (!payment.status.cancelled && !payment.status.user_cancelled) {
    if (hasPaymentProgress(payment)) return payment;
    const shared = await readStoreOperations(client);
    if (!shared) return reply(503, unavailableStoreResponse);
    const now = Date.now();
    blockedId = Array.from(storeIds).find((id) =>
      !availabilityFor(shared.hours, id, now, shared.actorStatuses[id] !== false).canAcceptOrders);
    if (blockedId === undefined) return payment;
    const result = await cancelForStore(payment);
    if (!result) return uncertainCancellation();
    current = result;
  }

  // Also repair a failed local write on retry, even if the store reopened.
  if (hasPaymentProgress(current)) {
    return current.status.cancelled || current.status.user_cancelled ? uncertainCancellation() : current;
  }
  if (!cancellationConfirmed(payment.identifier, current)) return uncertainCancellation();
  if (recorded) {
    const failure = await saveStoreCancellation(client, payment.identifier);
    if (failure) return failure;
  }
  return blockedId === undefined
    ? reply(409, { ok: false, reason: "payment_cancelled" })
    : reply(422, { ok: false, reason: "store_paused", detail: blockedId });
}

export async function POST(request: Request) {
  const opened = await openPaymentRequest(request);
  if ("response" in opened) return opened.response;
  const { client, actor } = opened;
  const limits = !isDemoLocalEnv();
  if (limits && overMemoryLimit(`approve:${actor.uid}`, 30, 60_000)) return rateLimitedReply(60);

  const body = await readBody(request);
  const paymentId = text(body?.paymentId);
  const quoteId = text(body?.quoteId);
  if (!paymentId || !PAYMENT_ID_PATTERN.test(paymentId)) return reply(422, { ok: false, reason: "invalid_payment" });
  if (!quoteId || !ID_PATTERN.test(quoteId)) return reply(422, { ok: false, reason: "invalid_quote" });

  // Approval retried by the SDK: the payment is already recorded here.
  const retryRecorded = async (row: PaymentRow) => {
    if (row.customer_uid !== actor.uid) return reply(403, { ok: false, reason: "payment_forbidden" });
    if (row.quote_id !== quoteId) return reply(422, { ok: false, reason: "payment_metadata_mismatch" });
    if (row.status === "cancelled") return reply(409, { ok: false, reason: "payment_cancelled" });
    const live = await getPiPayment(paymentId);
    if (!live.ok) return reply(live.status, { ok: false, reason: live.reason });
    if (live.payment.identifier !== paymentId || live.payment.user_uid !== actor.uid) {
      return reply(502, { ok: false, reason: "pi_payment_mismatch" });
    }
    if ((row.status === "completed" || row.txid !== null) && !hasPaymentProgress(live.payment)) {
      return uncertainCancellation();
    }
    const stores = (row.drafts ?? []).map((draft) => String(draft.order.storeId));
    const checked = await blockedByStore(client, live.payment, stores, true);
    if (checked instanceof Response) return checked;
    if (!hasPaymentProgress(checked)) {
      const approved = await approvePiPayment(paymentId);
      if (!approved.ok) return reply(approved.status, { ok: false, reason: approved.reason });
    }
    return reply(200, { ok: true, paymentId, amountPi: row.amount_pi, orderIds: row.order_ids });
  };
  const known = await readPaymentRow(client, paymentId);
  if (known.failed) return reply(503, { ok: false, reason: "payments_unavailable", table: PAYMENTS_TABLE });
  if (known.row) return retryRecorded(known.row);

  // R10: a new payment, counted before asking Pi (no cancel on a limit).
  if (limits) {
    const times = await recentRowTimes(client, PAYMENTS_TABLE, actor.uid, Date.now() - 10 * 60_000, 10);
    if (times && times.length >= 10) return rateLimitedReply(600);
  }

  // The payment as Pi knows it: payer and amount come from Pi, not the device.
  const fetched = await getPiPayment(paymentId);
  if (!fetched.ok) return reply(fetched.status, { ok: false, reason: fetched.reason });
  const payment = fetched.payment;
  if (payment.identifier !== paymentId) return reply(502, { ok: false, reason: "pi_payment_mismatch" });
  if (payment.user_uid !== actor.uid) return reply(403, { ok: false, reason: "payment_user_mismatch" });
  if (payment.status.cancelled || payment.status.user_cancelled) {
    return reply(409, { ok: false, reason: "payment_cancelled" });
  }

  // From here a refusal also cancels the payment at Pi, so its screen closes.
  // Server trouble (5xx) does not: the SDK retries the approval later.
  const refuse = async (status: number, reason: string) => {
    if (status < 500 && !hasPaymentProgress(payment)) await cancelPiPayment(paymentId);
    return reply(status, { ok: false, reason });
  };

  // R9: this deploy works on Pi Testnet only.
  if (payment.network !== "Pi Testnet") return refuse(422, "payment_network");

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
    const secrets = { ...checked.inlineSecrets, ...sentSecrets };
    if (!hasCustodyCodes(secrets)) return refuse(422, "invalid_secrets");
    const id = checked.order.id as string;
    if (orderIds.includes(id)) return refuse(422, "duplicate_order");
    const storeId = String(checked.order.storeId);
    if (storeIds.has(storeId)) return refuse(422, "duplicate_store");
    storeIds.add(storeId);
    const cleaned = cleanNewOrder({ ...checked.order, customer: `@${actor.username}` });
    if ("reason" in cleaned) return refuse(422, cleaned.reason);
    const quoted = await applyQuote(client, quoteId, cleaned.order, actor, { realPayment: true });
    if ("reason" in quoted) return refuse(quoted.status, quoted.reason);
    const total = quoted.order.total;
    if (typeof total !== "number" || !Number.isFinite(total) || total < 0) return refuse(422, "invalid_total");
    expectedPi += total;
    orderIds.push(id);
    drafts.push({ order: quoted.order, secrets });
  }
  expectedPi = roundPi(expectedPi);
  if (expectedPi <= 0 || !sameAmount(payment.amount, expectedPi)) return refuse(422, "amount_mismatch");
  const metadataIds = payment.metadata.orderIds;
  if (
    !Array.isArray(metadataIds) ||
    metadataIds.length !== orderIds.length ||
    !orderIds.every((id) => metadataIds.includes(id))
  ) {
    return refuse(422, "payment_metadata_mismatch");
  }
  if (!matchesPaymentMemo(payment.memo, orderIds)) return refuse(422, "payment_memo_mismatch");

  // Order ids are made on the device: they must still be free.
  const taken = await client.from("omnidrop_orders").select("id").in("id", orderIds).limit(1);
  if (taken.error) return reply(503, { ok: false, reason: "orders_unavailable" });
  if ((taken.data ?? []).length > 0) return refuse(409, "order_id_taken");

  const holder = await quoteHolder(client, quoteId, paymentId);
  if (holder.failed) return reply(503, { ok: false, reason: holder.reason, table: PAYMENTS_TABLE });
  if (holder.reason) return refuse(409, holder.reason);
  if (!(await closeAbandoned(client, actor.uid, paymentId))) {
    return reply(503, { ok: false, reason: "previous_cancel_failed" });
  }
  // Nor may another live payment already be paying for one of these orders.
  for (const id of orderIds) {
    const holding = await findPaymentHolding(client, id, paymentId);
    if (holding.failed) return reply(503, { ok: false, reason: "payments_unavailable", table: PAYMENTS_TABLE });
    if (holding.status) return refuse(409, "order_id_taken");
  }

  // HOR-E: the last check before recording and approving. A payment Pi already
  // approved may be signed, so it is not refused here.
  const checked = await blockedByStore(client, payment, storeIds, false);
  if (checked instanceof Response) return checked;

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
    if (again.row) return retryRecorded(again.row);
    if (hasPaymentProgress(checked)) return reply(503, { ok: false, reason: "quote_in_payment" });
    return refuse(409, "quote_in_payment");
  }

  if (!hasPaymentProgress(checked)) {
    const approved = await approvePiPayment(paymentId);
    // The SDK retries the approval; the recorded payment makes it idempotent.
    if (!approved.ok) return reply(approved.status, { ok: false, reason: approved.reason });
  }
  return reply(200, { ok: true, paymentId, amountPi: expectedPi, orderIds });
}
