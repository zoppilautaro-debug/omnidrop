import {
  authorizeStoreOrder,
  decodeOrderItems,
  sameLines,
  type QuoteLine,
  type StoreQuote,
} from "@/lib/omnidrop/pricing";
import { isValidCustomerPhone } from "@/lib/omnidrop/data";
import { deliveryLedgerEntries, recordLedgerEntries, refundLedgerEntry } from "@/lib/omnidrop/ledger-server";
import { isDemoLocalEnv } from "@/lib/system-config";
import {
  ID_PATTERN,
  ROW_COLUMNS,
  fetchCurrent,
  fetchSecretRow,
  finite,
  hasSecret,
  isRecord,
  isStatus,
  readSecrets,
  storeSecrets,
  stripSecrets,
  text,
  toColumns,
  type Actor,
  type AdminClient,
  type CustodySecrets,
  type JsonRecord,
  type OrderRow,
  type SecretRow,
} from "./shared";

/**
 * Order rules shared by /api/orders and the Pi payment routes (Bloque 6B):
 * shape checks, the creation rule, the server clock on creation, the quote
 * check that prices an order (Bloque 4C) and the insertion of a new order.
 * Moved here unchanged from app/api/orders/route.ts (a route file may only
 * export its handlers), so /api/pi/approve and /api/pi/complete apply
 * exactly the same rules as POST /api/orders.
 */

const MAX_PAYLOAD_CHARS = 64_000;

/** R11: largest order total (π) and distance (km) the server accepts. */
export const MAX_ORDER_TOTAL_PI = 10_000;
export const MAX_ORDER_DISTANCE_KM = 50;

/**
 * Shape checks shared by POST and PATCH. Returns the order without "mine"
 * and without custody secrets; secrets sent inside the order by an older
 * client are returned apart.
 */
export function validateOrder(
  value: unknown,
): { order: JsonRecord; inlineSecrets: CustodySecrets | null } | { reason: string } {
  if (!isRecord(value)) return { reason: "invalid_order" };
  if (typeof value.id !== "string" || !ID_PATTERN.test(value.id)) return { reason: "invalid_id" };
  if (typeof value.storeId !== "string" || !value.storeId) return { reason: "invalid_store" };
  if (typeof value.customer !== "string" || !value.customer.trim()) return { reason: "invalid_customer" };
  if (typeof value.address !== "string") return { reason: "invalid_address" };
  if (typeof value.items !== "string") return { reason: "invalid_items" };
  // R11: technical caps (founder decision): 10 000 π per order, 50 km.
  if (finite(value.total, 0, MAX_ORDER_TOTAL_PI) === null) return { reason: "invalid_total" };
  if (value.distanceKm !== undefined && value.distanceKm !== null && finite(value.distanceKm, 0, MAX_ORDER_DISTANCE_KM) === null) {
    return { reason: "invalid_distance" };
  }
  if (!isStatus(value.status)) return { reason: "invalid_status" };
  if (finite(value.createdAt, 0) === null) return { reason: "invalid_created_at" };
  // "mine" only means "created on this device"; each device decides it.
  const { mine: _mine, ...rest } = value;
  const order = stripSecrets(rest);
  if (JSON.stringify(order).length > MAX_PAYLOAD_CHARS) return { reason: "order_too_large" };
  return { order, inlineSecrets: readSecrets(value) };
}

/** Store id of every mandado (lib/omnidrop/store.tsx). */
export const COURIER_STORE_ID = "courier-express";

/**
 * Creation rule: only a fresh order. Store orders start "new"; a mandado
 * (isCourier) skips the store and may start "ready" (founder decision,
 * Bloque 2), but never claimed, picked up or delivered.
 */
export function creationError(order: JsonRecord): string | null {
  const fresh =
    order.claimed !== true &&
    order.pickedUp !== true &&
    !text(order.claimedByRiderId) &&
    !text(order.riderId) &&
    order.deliveredAt === undefined &&
    (!Array.isArray(order.previousRiderAssignments) || order.previousRiderAssignments.length === 0);
  if (!fresh) return "only_new_orders";
  // R4: a mandado is only the courier service, with no products of a store.
  const courier = order.isCourier === true;
  if (courier !== (order.storeId === COURIER_STORE_ID)) return "courier_mismatch";
  if (courier && text(order.items)) return "courier_mismatch";
  if (order.status === "new") return null;
  if (order.status === "ready" && order.isCourier === true) return null;
  return "only_new_orders";
}

/** Longest texts of a new order (the forms allow 160 and 120; a found address may be longer). */
const TEXT_LIMITS = { address: 240, pickupAddress: 240, description: 240, promoLabel: 240 } as const;
const NEW_ORDER_NUMBERS = [
  "distanceKm", "platformCommissionPercent", "platformCommissionPi", "riderFeePi", "piExchangeRate",
  "pi_rate_locked", "promoDiscountPi", "split_merchant_pi", "split_rider_pi", "split_admin_pi",
] as const;
const SUBSIDY_NOTE = /^Envío gratis: la plataforma cubre la tarifa del Rider π [\d.,]{1,12} con su comisión π [\d.,]{1,12}\.$/;

/**
 * Only what a new order may carry, with its first events written by the server: a device cannot
 * bring extra fields, other people's events, messages or very long texts. Payment fields are
 * the server's too. After creationError().
 */
export function cleanNewOrder(sent: JsonRecord): { order: JsonRecord } | { reason: string } {
  const order: JsonRecord = {
    id: sent.id,
    storeId: sent.storeId,
    customer: String(sent.customer).slice(0, 80),
    items: sent.items,
    total: sent.total,
    status: sent.status,
    claimed: false,
    pickedUp: false,
    createdAt: sent.createdAt,
  };
  for (const [key, max] of Object.entries(TEXT_LIMITS)) {
    const value = text(sent[key])?.trim();
    if (!value) continue;
    if (value.length > max) return { reason: "text_too_long" };
    order[key] = value;
  }
  if (order.address === undefined) return { reason: "invalid_address" };
  if (sent.customerPhone !== undefined && sent.customerPhone !== null && sent.customerPhone !== "") {
    if (!isValidCustomerPhone(sent.customerPhone)) return { reason: "invalid_phone" };
    order.customerPhone = sent.customerPhone.trim();
  }
  for (const key of NEW_ORDER_NUMBERS) {
    const value = finite(sent[key]);
    if (value !== null) order[key] = value;
  }
  for (const key of ROUTE_FIELDS) {
    const given: JsonRecord = isRecord(sent[key]) ? (sent[key] as JsonRecord) : {};
    const point = { latitude: finite(given.latitude, -90, 90), longitude: finite(given.longitude, -180, 180) };
    if (point.latitude !== null && point.longitude !== null) order[key] = point;
  }
  if (sent.isCourier === true) order.isCourier = true;
  if (sent.freeDelivery === true) order.freeDelivery = true;

  const timestamp = new Date().toISOString();
  const customer = String(order.customer);
  const first = Array.isArray(sent.events) && isRecord(sent.events[0]) ? sent.events[0].note : null;
  order.events = [
    {
      status: "new",
      actor: customer.startsWith("@") ? customer : "customer",
      timestamp,
      ...(typeof first === "string" && SUBSIDY_NOTE.test(first) ? { note: first } : {}),
    },
    ...(sent.status === "ready" ? [{ status: "ready", actor: "system", timestamp }] : []),
  ];
  return { order };
}

/** Every order needs its customer's PIN and a pickup code: without them nobody could check a delivery. */
export function hasCustodyCodes(secrets: CustodySecrets): boolean {
  return Boolean(secrets.deliveryPin && (secrets.pickupPin || secrets.pickupQrToken));
}

/** Server clock for a new order: creation time and the times of its events. */
export function stampCreation(order: JsonRecord, now: number): JsonRecord {
  const nowIso = new Date(now).toISOString();
  const { claimedAt: _claimedAt, deliveredAt: _deliveredAt, ...rest } = order;
  return {
    ...rest,
    createdAt: now,
    events: Array.isArray(order.events)
      ? order.events.map((event) => (isRecord(event) ? { ...event, timestamp: nowIso } : event))
      : [],
  };
}

export const QUOTES_TABLE = "omnidrop_quotes";

export interface QuoteUse {
  orderId: string;
  /** Store of the order, or "courier" for a mandado. */
  storeId: string;
}

export type QuoteCheck =
  | { order: JsonRecord; quoteId: string; uses: QuoteUse[]; use: QuoteUse }
  | { status: number; reason: string };

function encodeLines(lines: readonly QuoteLine[]): string {
  return lines.map((line) => `${line.productId}:${line.qty}:${line.price}`).join(";");
}

/** Validates an order against its quote and returns it with the server's amounts. */
export async function applyQuote(
  client: AdminClient,
  quoteId: string,
  order: JsonRecord,
  actor: Actor,
  options: { ignoreExpiry?: boolean; realPayment?: boolean } = {},
): Promise<QuoteCheck> {
  if (!ID_PATTERN.test(quoteId)) return { status: 422, reason: "invalid_quote" };
  const { data, error } = await client
    .from(QUOTES_TABLE)
    .select("id,customer_uid,payload,expires_at,used_order_ids")
    .eq("id", quoteId)
    .maybeSingle();
  if (error) return { status: 503, reason: "quotes_unavailable" };
  if (!data) return { status: 422, reason: "quote_not_found" };
  const quote = data as {
    customer_uid: string | null;
    payload: JsonRecord;
    expires_at: string;
    used_order_ids: unknown;
  };
  // Bloque 6B: an order paid with Pi keeps the price locked when its payment was approved.
  if (!options.ignoreExpiry && Date.parse(quote.expires_at) <= Date.now()) {
    return { status: 409, reason: "quote_expired" };
  }
  if (actor.kind === "pi" && quote.customer_uid && quote.customer_uid !== actor.uid) {
    return { status: 403, reason: "quote_forbidden" };
  }
  const uses: QuoteUse[] = (Array.isArray(quote.used_order_ids) ? quote.used_order_ids : [])
    .filter(isRecord)
    .map((use) => ({ orderId: String(use.orderId), storeId: String(use.storeId) }));
  const payload = quote.payload;
  // The order goes to the points that were priced, whatever the device sends now.
  const route: JsonRecord = {
    ...(payload.pickupCoordinates ? { pickupCoordinates: payload.pickupCoordinates } : {}),
    ...(payload.deliveryCoordinates ? { deliveryCoordinates: payload.deliveryCoordinates } : {}),
  };
  const orderId = order.id as string;
  const courier = payload.mode === "courier";
  const use: QuoteUse = { orderId, storeId: courier ? "courier" : (order.storeId as string) };
  const earlier = uses.find((item) => item.storeId === use.storeId);
  if (earlier && earlier.orderId !== orderId) return { status: 409, reason: "quote_used" };
  const rate = finite(payload.piExchangeRate, Number.MIN_VALUE);
  if (rate === null) return { status: 422, reason: "quote_invalid" };

  if (courier) {
    const fee = finite(payload.riderFeePi, 0);
    const distanceKm = finite(payload.distanceKm, 0);
    if (order.isCourier !== true || fee === null || distanceKm === null) {
      return { status: 422, reason: "quote_mismatch" };
    }
    // $OMNI coupon, kept on the device: ignored for a Pi session outside the local demo (R5, R6).
    const freeDelivery = order.freeDelivery === true && !(!isDemoLocalEnv() && actor.kind === "pi");
    return {
      quoteId,
      uses,
      use,
      order: {
        ...order,
        ...route,
        freeDelivery: freeDelivery || undefined,
        distanceKm,
        riderFeePi: fee,
        total: freeDelivery ? 0 : fee,
        split_merchant_pi: 0,
        split_rider_pi: fee,
        split_admin_pi: 0,
        pi_rate_locked: rate,
      },
    };
  }

  const store = (Array.isArray(payload.stores) ? payload.stores : []).find(
    (item): item is StoreQuote => isRecord(item) && item.storeId === order.storeId,
  );
  const lines = typeof order.items === "string" ? decodeOrderItems(order.items) : null;
  if (!store || !lines || !Array.isArray(store.lines) || !sameLines(lines, store.lines)) {
    return { status: 422, reason: "quote_mismatch" };
  }
  // R3: on a real Pi payment the device's $OMNI benefits (free-delivery coupon,
  // merchant commission discount) cannot be verified: only the quote counts
  // (approved free-delivery promotion, quoted commission).
  const amounts = authorizeStoreOrder(
    store,
    options.realPayment
      ? { freeDelivery: false, commissionPercent: null }
      : {
          freeDelivery: order.freeDelivery === true,
          commissionPercent: finite(order.platformCommissionPercent, 0, 100),
        },
  );
  const { freeDelivery: _freeDelivery, promoDiscountPi: _promo, ...rest } = order;
  const { freeDelivery, promoDiscountPi, ...money } = amounts;
  return {
    quoteId,
    uses,
    use,
    order: {
      ...rest,
      ...route,
      ...money,
      items: encodeLines(store.lines),
      riderFeePi: store.riderFeePi,
      pi_rate_locked: rate,
      ...(promoDiscountPi > 0 ? { promoDiscountPi } : {}),
      ...(freeDelivery ? { freeDelivery: true } : {}),
    },
  };
}

/** Admin and moderator sessions may change any order. */
export function isManager(actor: Actor): boolean {
  return actor.kind === "pi" && (actor.role === "admin" || actor.role === "moderator");
}

// ---------------------------------------------------------------------------
// R7: what a rider reads of an order it does not hold
// ---------------------------------------------------------------------------

/** R7: coordinates rounded to 2 decimals (about 1 km), for the map before claiming. */
function approximate(value: unknown): JsonRecord | undefined {
  if (!isRecord(value)) return undefined;
  const { latitude, longitude } = value;
  if (typeof latitude !== "number" || typeof longitude !== "number") return undefined;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return undefined;
  return { latitude: Math.round(latitude * 100) / 100, longitude: Math.round(longitude * 100) / 100 };
}

/**
 * R7: a rider that does not hold the order gets a summary: store, products,
 * amounts, distance and the approximate zone; never the customer, the exact
 * address, the phone, the errand details or the customer's name in the events.
 * The paged history is for its earnings: a finished order comes as that summary too.
 * The hidden texts are keys of the catalog: each rider reads them in its language.
 */
export function forReader(actor: Actor, row: OrderRow, history = false): OrderRow {
  const order = row.payload;
  if (!order || actor.kind !== "pi" || actor.role !== "rider") return row;
  const closed = history && (order.status === "delivered" || order.status === "cancelled");
  if (!closed && actor.actorId && text(order.claimedByRiderId) === actor.actorId) return row;
  const summary: JsonRecord = { ...order, customer: "nav.customer", address: "rider.hidden.address" };
  delete summary.customerPhone;
  delete summary.chatMessages;
  delete summary.payment;
  if (text(order.pickupAddress)) summary.pickupAddress = "rider.hidden.pickup";
  if (text(order.description)) summary.description = "rider.hidden.detail";
  for (const key of ROUTE_FIELDS) {
    const zone = approximate(order[key]);
    if (zone) summary[key] = zone;
    else delete summary[key];
  }
  if (Array.isArray(order.events)) {
    summary.events = order.events.map((event) =>
      isRecord(event) && typeof event.actor === "string" && event.actor.startsWith("@")
        ? { ...event, actor: "customer" }
        : event,
    );
  }
  return { ...row, payload: summary };
}

const ROUTE_FIELDS = ["deliveryCoordinates", "pickupCoordinates"] as const;

// ---------------------------------------------------------------------------
// Bloque 6B: creating an order (POST /api/orders and paid orders)
// ---------------------------------------------------------------------------

export type InsertOutcome =
  | { ok: true; row: OrderRow; secretRow: SecretRow | null }
  | { ok: false; reason: "already_exists"; current: OrderRow | null }
  | { ok: false; reason: "custody_store_unavailable" }
  | { ok: false; reason: "quote_used" }
  | { ok: false; reason: "supabase_error"; status: number; code: string | undefined };

/**
 * Inserts a new order (server clock), stores its custody secrets and marks
 * its quote as used for that store. Without its secrets the order could not be
 * delivered, so a failed secret write undoes the creation (the device tries again).
 *
 * paidWith: the Pi payment that paid it. A paid order is never deleted: whatever is
 * missing (its codes) is completed by the next try, which finds it already created.
 */
export async function insertNewOrder(
  client: AdminClient,
  actor: Actor,
  order: JsonRecord,
  secrets: CustodySecrets,
  quoted: Extract<QuoteCheck, { order: JsonRecord }> | null,
  paidWith: string | null = null,
): Promise<InsertOutcome> {
  const id = order.id as string;
  const inserted = await client
    .from("omnidrop_orders")
    .insert({
      ...toColumns(stampCreation(order, Date.now()), actor.label),
      customer_uid: actor.kind === "pi" ? actor.uid : null,
    })
    .select(ROW_COLUMNS)
    .single();
  let row = inserted.data as OrderRow | null;
  let codes = secrets;
  if (inserted.error) {
    const { code } = inserted.error;
    if (code !== "23505") return { ok: false, reason: "supabase_error", status: inserted.status, code };
    row = await fetchCurrent(client, id);
    if (!paidWith) return { ok: false, reason: "already_exists", current: row };
    // It exists and could not be read: not an answer yet.
    if (!row) return { ok: false, reason: "supabase_error", status: 503, code: undefined };
    const payment = row.payload?.payment;
    if (!isRecord(payment) || payment.paymentId !== paidWith) {
      return { ok: false, reason: "already_exists", current: row };
    }
    // An earlier try created it: only the codes it still lacks (the store may have issued its own).
    const stored = await fetchSecretRow(client, id);
    if (stored.failed) return { ok: false, reason: "custody_store_unavailable" };
    const hasPickup = hasSecret(stored.row, "pickupPin") || hasSecret(stored.row, "pickupQrToken");
    codes = {
      ...(hasPickup ? {} : { pickupPin: secrets.pickupPin, pickupQrToken: secrets.pickupQrToken }),
      ...(hasSecret(stored.row, "deliveryPin") ? {} : { deliveryPin: secrets.deliveryPin }),
    };
  }
  const saved = await storeSecrets(client, id, codes);
  if (!saved.ok) {
    if (!paidWith) await client.from("omnidrop_orders").delete().eq("id", id);
    return { ok: false, reason: "custody_store_unavailable" };
  }
  if (quoted && !quoted.uses.some((use) => use.orderId === quoted.use.orderId)) {
    // Mark the quote as used for this store (one order per store and quote).
    const claimed = await claimQuoteUse(client, quoted);
    if (!claimed && !paidWith) {
      // R3: another order took this store's use first: undo this one (its
      // secrets go with it, on delete cascade).
      await client.from("omnidrop_orders").delete().eq("id", id);
      return { ok: false, reason: "quote_used" };
    }
  }
  return { ok: true, row: row as OrderRow, secretRow: saved.row };
}

/**
 * R3: reserves the quote's use for this store atomically in the database
 * (omnidrop_quote_use). Until that function exists (SQL not run yet) it falls
 * back to the previous read-then-write update, so nothing breaks meanwhile.
 * false: another order already holds this store's use.
 */
async function claimQuoteUse(
  client: AdminClient,
  quoted: Extract<QuoteCheck, { order: JsonRecord }>,
): Promise<boolean> {
  const { data, error } = await client.rpc("omnidrop_quote_use", {
    p_quote_id: quoted.quoteId,
    p_order_id: quoted.use.orderId,
    p_store_id: quoted.use.storeId,
  });
  if (!error) return data === true;
  if (error.code === "PGRST202" || error.code === "42883") {
    await client
      .from(QUOTES_TABLE)
      .update({ used_order_ids: [...quoted.uses, quoted.use] })
      .eq("id", quoted.quoteId);
  }
  // Any other error: the order was already checked against the quote; keep it.
  return true;
}

// ---------------------------------------------------------------------------
// Bloque 6B: real Pi payments (omnidrop_payments)
// ---------------------------------------------------------------------------

export const PAYMENTS_TABLE = "omnidrop_payments";

/** What a paid order carries in its payload. Written by the server only. */
export interface OrderPaymentInfo {
  paymentId: string;
  txid: string;
  amountPi: number;
  network: string | null;
}

/** The completed Pi payment that covers an order (failed: table unreadable). */
export async function findCompletedPayment(
  client: AdminClient,
  orderId: string,
): Promise<{ payment: OrderPaymentInfo | null; failed: boolean }> {
  const { data, error } = await client
    .from(PAYMENTS_TABLE)
    .select("payment_id,txid,amount_pi,network")
    .eq("status", "completed")
    .contains("order_ids", [orderId])
    .limit(1)
    .maybeSingle();
  if (error) return { payment: null, failed: true };
  if (!isRecord(data) || typeof data.payment_id !== "string" || typeof data.txid !== "string") {
    return { payment: null, failed: false };
  }
  return {
    payment: {
      paymentId: data.payment_id,
      txid: data.txid,
      amountPi: Number(data.amount_pi),
      network: typeof data.network === "string" ? data.network : null,
    },
    failed: false,
  };
}

/**
 * R3: the live payment (approved or completed) that lists this order id, if
 * any. Such an order is created only by /api/pi/complete, never by POST.
 * except: a payment that does not count (the one being approved).
 */
export async function findPaymentHolding(
  client: AdminClient,
  orderId: string,
  except = "",
): Promise<{ status: string | null; failed: boolean }> {
  const { data, error } = await client
    .from(PAYMENTS_TABLE)
    .select("payment_id,status")
    .in("status", ["approved", "completed"])
    .neq("payment_id", except)
    .contains("order_ids", [orderId])
    .limit(1)
    .maybeSingle();
  if (error) return { status: null, failed: true };
  return { status: isRecord(data) && typeof data.status === "string" ? data.status : null, failed: false };
}

/** Payment fields belong to the server: whatever a device sends there is dropped. */
export function withoutPaymentFields(order: JsonRecord): JsonRecord {
  const { payment: _payment, paymentRefund: _paymentRefund, ledgerPending: _ledgerPending, ...rest } = order;
  return rest;
}

/**
 * Writes in the ledger what a delivered or cancelled order leaves. The order is closed with
 * ledgerPending in that same write, and the mark goes away only once its entries are in: if they
 * fail, whoever reads the order next tries again (GET /api/orders). Their ids are fixed, so
 * trying again never duplicates one. Returns the order as it is now.
 */
export async function settleLedger(client: AdminClient, row: OrderRow, recordedBy: string): Promise<OrderRow> {
  const order = row.payload;
  if (order?.ledgerPending !== true) return row;
  const refund = order.status === "cancelled" ? refundLedgerEntry(order, row.customer_uid, recordedBy) : null;
  const entries = order.status === "delivered"
    ? deliveryLedgerEntries(order, row.customer_uid, finite(order.deliveredAt) ?? Date.now(), recordedBy)
    : refund ? [refund] : [];
  if (!(await recordLedgerEntries(client, entries))) return row;
  const { ledgerPending: _written, ...payload } = order;
  const { data } = await client
    .from("omnidrop_orders")
    .update({ payload })
    .eq("id", row.id)
    .eq("updated_at", row.updated_at)
    .select(ROW_COLUMNS)
    .maybeSingle();
  return (data as OrderRow | null) ?? row;
}
