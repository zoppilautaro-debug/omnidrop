import {
  authorizeStoreOrder,
  decodeOrderItems,
  sameLines,
  type QuoteLine,
  type StoreQuote,
} from "@/lib/omnidrop/pricing";
import { isDemoLocalEnv } from "@/lib/system-config";
import {
  ID_PATTERN,
  ROW_COLUMNS,
  fetchCurrent,
  finite,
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
 * its quote as used for that store. Without its secrets the order could be
 * picked up or delivered with any code, so a failed secret write undoes the
 * creation (the device or the payment retry tries again).
 */
export async function insertNewOrder(
  client: AdminClient,
  actor: Actor,
  order: JsonRecord,
  secrets: CustodySecrets,
  quoted: Extract<QuoteCheck, { order: JsonRecord }> | null,
): Promise<InsertOutcome> {
  const id = order.id as string;
  const { data, error, status } = await client
    .from("omnidrop_orders")
    .insert({
      ...toColumns(stampCreation(order, Date.now()), actor.label),
      customer_uid: actor.kind === "pi" ? actor.uid : null,
    })
    .select(ROW_COLUMNS)
    .single();
  if (error) {
    if (error.code === "23505") {
      return { ok: false, reason: "already_exists", current: await fetchCurrent(client, id) };
    }
    return { ok: false, reason: "supabase_error", status, code: error.code };
  }
  const saved = await storeSecrets(client, id, secrets);
  if (!saved.ok) {
    await client.from("omnidrop_orders").delete().eq("id", id);
    return { ok: false, reason: "custody_store_unavailable" };
  }
  if (quoted && !quoted.uses.some((use) => use.orderId === quoted.use.orderId)) {
    // Mark the quote as used for this store (one order per store and quote).
    const claimed = await claimQuoteUse(client, quoted);
    if (!claimed) {
      // R3: another order took this store's use first: undo this one (its
      // secrets go with it, on delete cascade).
      await client.from("omnidrop_orders").delete().eq("id", id);
      return { ok: false, reason: "quote_used" };
    }
  }
  return { ok: true, row: data as OrderRow, secretRow: saved.row };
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
 */
export async function findPaymentHolding(
  client: AdminClient,
  orderId: string,
): Promise<{ status: string | null; failed: boolean }> {
  const { data, error } = await client
    .from(PAYMENTS_TABLE)
    .select("payment_id,status")
    .in("status", ["approved", "completed"])
    .contains("order_ids", [orderId])
    .limit(1)
    .maybeSingle();
  if (error) return { status: null, failed: true };
  return { status: isRecord(data) && typeof data.status === "string" ? data.status : null, failed: false };
}

/** Payment fields belong to the server: whatever a device sends there is dropped. */
export function withoutPaymentFields(order: JsonRecord): JsonRecord {
  const { payment: _payment, paymentRefund: _paymentRefund, ...rest } = order;
  return rest;
}
