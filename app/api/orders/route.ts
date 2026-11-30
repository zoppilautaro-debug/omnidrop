import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/server";

/**
 * /api/orders — shared orders for the multi-device test (Fase 5, bloque 2).
 *
 * GET   active and recent orders (last 24 h).
 * POST  { order }                    creates an order.
 * PATCH { order, baseUpdatedAt }     updates it only if nobody changed it
 *                                    since baseUpdatedAt (else 409 + current).
 *
 * Access needs the shared test key (header x-omnidrop-sync-token, server
 * variable OMNIDROP_SYNC_TOKEN). It is NOT production authorization: there is
 * no verified Pi identity on the server yet. The full order (PINs included)
 * travels in "payload" by founder decision for this demo test.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store" };
const SYNC_TOKEN_HEADER = "x-omnidrop-sync-token";
const ORDER_STATUSES = ["new", "preparing", "ready", "delivered", "cancelled"] as const;
type OrderStatus = (typeof ORDER_STATUSES)[number];
const STATUS_RANK: Record<OrderStatus, number> = {
  new: 0,
  preparing: 1,
  ready: 2,
  delivered: 3,
  cancelled: 3,
};
const ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;
const MAX_PAYLOAD_CHARS = 64_000;
const RECENT_MS = 24 * 60 * 60 * 1000;
const LIST_LIMIT = 150;
const ROW_COLUMNS = "id,payload,updated_at";

type JsonRecord = Record<string, unknown>;

interface OrderRow {
  id: string;
  payload: JsonRecord | null;
  updated_at: string;
}

function reply(status: number, body: JsonRecord) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}

/** null when the shared key is right; otherwise the response to send. */
function rejectWithoutSyncToken(request: Request) {
  const expected = process.env.OMNIDROP_SYNC_TOKEN;
  if (!expected) return reply(503, { ok: false, reason: "sync_disabled" });
  const given = request.headers.get(SYNC_TOKEN_HEADER) ?? "";
  if (!given || !timingSafeEqual(digest(given), digest(expected))) {
    return reply(401, { ok: false, reason: "unauthorized" });
  }
  return null;
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStatus(value: unknown): value is OrderStatus {
  return typeof value === "string" && (ORDER_STATUSES as readonly string[]).includes(value);
}

function finite(value: unknown, min?: number, max?: number): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (min !== undefined && value < min) return null;
  if (max !== undefined && value > max) return null;
  return value;
}

function timestamp(value: unknown): string | null {
  const ms = finite(value, 0);
  return ms === null ? null : new Date(ms).toISOString();
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function coordinate(value: unknown, key: "latitude" | "longitude"): number | null {
  if (!isRecord(value)) return null;
  return key === "latitude" ? finite(value.latitude, -90, 90) : finite(value.longitude, -180, 180);
}

/** Shape checks shared by POST and PATCH. Returns the order without "mine". */
function validateOrder(value: unknown): { order: JsonRecord } | { reason: string } {
  if (!isRecord(value)) return { reason: "invalid_order" };
  if (typeof value.id !== "string" || !ID_PATTERN.test(value.id)) return { reason: "invalid_id" };
  if (typeof value.storeId !== "string" || !value.storeId) return { reason: "invalid_store" };
  if (typeof value.customer !== "string" || !value.customer.trim()) return { reason: "invalid_customer" };
  if (typeof value.address !== "string") return { reason: "invalid_address" };
  if (typeof value.items !== "string") return { reason: "invalid_items" };
  if (finite(value.total, 0) === null) return { reason: "invalid_total" };
  if (!isStatus(value.status)) return { reason: "invalid_status" };
  if (finite(value.createdAt, 0) === null) return { reason: "invalid_created_at" };
  // "mine" only means "created on this device"; each device decides it.
  const { mine: _mine, ...order } = value;
  if (JSON.stringify(order).length > MAX_PAYLOAD_CHARS) return { reason: "order_too_large" };
  return { order };
}

/**
 * Server-side transition rules between the stored order and the update:
 * no going back in status, finished orders stay finished, price, store,
 * customer and creation time are fixed, and a rider cannot take an order
 * another rider holds (it must be released first).
 */
function checkTransition(previous: JsonRecord, next: JsonRecord): string | null {
  if (!isStatus(previous.status) || !isStatus(next.status)) return "invalid_status";
  const finished = previous.status === "delivered" || previous.status === "cancelled";
  if (finished && next.status !== previous.status) return "order_finished";
  if (STATUS_RANK[next.status] < STATUS_RANK[previous.status]) return "status_backwards";
  if (next.total !== previous.total) return "price_locked";
  if (next.storeId !== previous.storeId) return "store_locked";
  if (next.customer !== previous.customer) return "customer_locked";
  if (next.createdAt !== previous.createdAt) return "created_at_locked";
  const heldBy = text(previous.claimedByRiderId);
  const claimedBy = text(next.claimedByRiderId);
  if (heldBy && claimedBy && claimedBy !== heldBy) return "rider_conflict";
  return null;
}

/** Columns kept in step with the payload (for queries and the SQL Editor). */
function toColumns(order: JsonRecord) {
  return {
    id: order.id as string,
    store_id: order.storeId as string,
    customer_username: order.customer as string,
    customer_phone: text(order.customerPhone),
    status: order.status as OrderStatus,
    is_courier: order.isCourier === true,
    items: order.items,
    description: text(order.description),
    address: order.address as string,
    pickup_address: text(order.pickupAddress),
    pickup_latitude: coordinate(order.pickupCoordinates, "latitude"),
    pickup_longitude: coordinate(order.pickupCoordinates, "longitude"),
    delivery_latitude: coordinate(order.deliveryCoordinates, "latitude"),
    delivery_longitude: coordinate(order.deliveryCoordinates, "longitude"),
    distance_km: finite(order.distanceKm, 0),
    total_pi: order.total as number,
    promo_discount_pi: finite(order.promoDiscountPi, 0),
    promo_label: text(order.promoLabel),
    free_delivery: order.freeDelivery === true,
    rider_fee_pi: finite(order.riderFeePi, 0),
    platform_commission_percent: finite(order.platformCommissionPercent, 0, 100),
    platform_commission_pi: finite(order.platformCommissionPi),
    pi_rate_locked: finite(order.pi_rate_locked, Number.MIN_VALUE),
    split_merchant_pi: finite(order.split_merchant_pi),
    split_rider_pi: finite(order.split_rider_pi),
    split_admin_pi: finite(order.split_admin_pi),
    claimed_by_rider_id: text(order.claimedByRiderId),
    claimed_at: timestamp(order.claimedAt),
    picked_up: order.pickedUp === true,
    delivered_at: timestamp(order.deliveredAt),
    previous_rider_assignments: Array.isArray(order.previousRiderAssignments)
      ? order.previousRiderAssignments
      : [],
    prep_time_minutes: finite(order.prepTimeMinutes, 0),
    prep_delay_minutes: finite(order.prepDelayMinutes, 0) ?? 0,
    delayed: order.delayed === true,
    events: Array.isArray(order.events) ? order.events : [],
    created_at: timestamp(order.createdAt) ?? new Date().toISOString(),
    payload: order,
  };
}

function toClientRow(row: OrderRow) {
  return { id: row.id, payload: row.payload, updatedAt: row.updated_at };
}

/** Supabase error → response. status 0 means no HTTP answer (DNS/network). */
function supabaseFailure(status: number, code: string | undefined) {
  if (status === 0) return reply(503, { ok: false, reason: "supabase_unavailable" });
  return reply(502, { ok: false, reason: "supabase_error", code: code || `HTTP_${status}` });
}

async function readBody(request: Request): Promise<JsonRecord | null> {
  try {
    const body: unknown = await request.json();
    return isRecord(body) ? body : null;
  } catch {
    return null;
  }
}

async function fetchCurrent(id: string) {
  const client = getSupabaseAdminClient();
  if (!client) return null;
  const { data } = await client.from("omnidrop_orders").select(ROW_COLUMNS).eq("id", id).maybeSingle();
  return (data as OrderRow | null) ?? null;
}

export async function GET(request: Request) {
  const rejected = rejectWithoutSyncToken(request);
  if (rejected) return rejected;
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });

  const since = new Date(Date.now() - RECENT_MS).toISOString();
  const { data, error, status } = await client
    .from("omnidrop_orders")
    .select(ROW_COLUMNS)
    .not("payload", "is", null)
    .or(`status.in.(new,preparing,ready),created_at.gte.${since}`)
    .order("created_at", { ascending: false })
    .limit(LIST_LIMIT);
  if (error) return supabaseFailure(status, error.code);
  return reply(200, { ok: true, orders: (data as OrderRow[]).map(toClientRow) });
}

export async function POST(request: Request) {
  const rejected = rejectWithoutSyncToken(request);
  if (rejected) return rejected;
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });

  const body = await readBody(request);
  const checked = validateOrder(body?.order);
  if ("reason" in checked) return reply(422, { ok: false, reason: checked.reason });

  const { data, error, status } = await client
    .from("omnidrop_orders")
    .insert(toColumns(checked.order))
    .select(ROW_COLUMNS)
    .single();
  if (error) {
    if (error.code === "23505") {
      // Already created (by this or another device): return the stored one.
      const current = await fetchCurrent(checked.order.id as string);
      return reply(409, { ok: false, reason: "already_exists", order: current && toClientRow(current) });
    }
    return supabaseFailure(status, error.code);
  }
  return reply(201, { ok: true, order: toClientRow(data as OrderRow) });
}

export async function PATCH(request: Request) {
  const rejected = rejectWithoutSyncToken(request);
  if (rejected) return rejected;
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });

  const body = await readBody(request);
  const checked = validateOrder(body?.order);
  if ("reason" in checked) return reply(422, { ok: false, reason: checked.reason });
  const baseUpdatedAt = text(body?.baseUpdatedAt);
  if (!baseUpdatedAt) return reply(422, { ok: false, reason: "missing_base_version" });

  const id = checked.order.id as string;
  const current = await fetchCurrent(id);
  if (!current) {
    const probe = await client.from("omnidrop_orders").select("id").limit(1);
    if (probe.error) return supabaseFailure(probe.status, probe.error.code);
    return reply(404, { ok: false, reason: "not_found" });
  }
  if (current.updated_at !== baseUpdatedAt) {
    return reply(409, { ok: false, reason: "conflict", order: toClientRow(current) });
  }
  const transitionError = current.payload ? checkTransition(current.payload, checked.order) : null;
  if (transitionError) {
    return reply(422, { ok: false, reason: transitionError, order: toClientRow(current) });
  }

  // Compare-and-set: only writes if updated_at is still the version read.
  const { id: _id, created_at: _createdAt, ...columns } = toColumns(checked.order);
  const { data, error, status } = await client
    .from("omnidrop_orders")
    .update(columns)
    .eq("id", id)
    .eq("updated_at", baseUpdatedAt)
    .select(ROW_COLUMNS)
    .maybeSingle();
  if (error) return supabaseFailure(status, error.code);
  if (!data) {
    const latest = await fetchCurrent(id);
    return reply(409, { ok: false, reason: "conflict", order: latest && toClientRow(latest) });
  }
  return reply(200, { ok: true, order: toClientRow(data as OrderRow) });
}
