import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/server";

/**
 * Server-only helpers shared by /api/orders, /api/orders/custody and the
 * protected health check (Fase 5 + Bloque 2).
 *
 * Custody secrets (pickup PIN, pickup QR token, delivery PIN) never travel in
 * the shared order: they live hashed in omnidrop_order_secrets and every
 * order sent to a device goes through stripSecrets().
 */

export const NO_STORE = { "Cache-Control": "no-store" };
export const SYNC_TOKEN_HEADER = "x-omnidrop-sync-token";
export const ORDER_STATUSES = ["new", "preparing", "ready", "delivered", "cancelled"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;
export const ROW_COLUMNS = "id,payload,updated_at";
export const SECRETS_TABLE = "omnidrop_order_secrets";
const SECRET_COLUMNS_SELECT = "order_id,pickup_pin_hash,pickup_qr_hash,delivery_pin_hash,pickup_code_id";

export type JsonRecord = Record<string, unknown>;
export type AdminClient = NonNullable<ReturnType<typeof getSupabaseAdminClient>>;

export interface OrderRow {
  id: string;
  payload: JsonRecord | null;
  updated_at: string;
}

export function reply(status: number, body: JsonRecord) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}

/** null when the shared key is right; otherwise the response to send. */
export function rejectWithoutSyncToken(request: Request) {
  const expected = process.env.OMNIDROP_SYNC_TOKEN;
  if (!expected) return reply(503, { ok: false, reason: "sync_disabled" });
  const given = request.headers.get(SYNC_TOKEN_HEADER) ?? "";
  if (!given || !timingSafeEqual(digest(given), digest(expected))) {
    return reply(401, { ok: false, reason: "unauthorized" });
  }
  return null;
}

export function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isStatus(value: unknown): value is OrderStatus {
  return typeof value === "string" && (ORDER_STATUSES as readonly string[]).includes(value);
}

export function finite(value: unknown, min?: number, max?: number): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (min !== undefined && value < min) return null;
  if (max !== undefined && value > max) return null;
  return value;
}

function timestamp(value: unknown): string | null {
  const ms = finite(value, 0);
  return ms === null ? null : new Date(ms).toISOString();
}

export function text(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function coordinate(value: unknown, key: "latitude" | "longitude"): number | null {
  if (!isRecord(value)) return null;
  return key === "latitude" ? finite(value.latitude, -90, 90) : finite(value.longitude, -180, 180);
}

// ---------------------------------------------------------------------------
// Custody secrets
// ---------------------------------------------------------------------------

export const SECRET_FIELDS = ["pickupPin", "pickupQrToken", "deliveryPin"] as const;
export type SecretField = (typeof SECRET_FIELDS)[number];
export type CustodySecrets = Partial<Record<SecretField, string>>;

export interface SecretRow {
  order_id: string;
  pickup_pin_hash: string | null;
  pickup_qr_hash: string | null;
  delivery_pin_hash: string | null;
  /** Last 8 characters of the pickup QR token: lets a device tell whether its code is the current one. Not a secret. */
  pickup_code_id: string | null;
}

const SECRET_HASH_COLUMN = {
  pickupPin: "pickup_pin_hash",
  pickupQrToken: "pickup_qr_hash",
  deliveryPin: "delivery_pin_hash",
} as const satisfies Record<SecretField, keyof SecretRow>;

const PIN_PATTERN = /^\d{4}$/;
const QR_PATTERN = /^[A-Za-z0-9_-]{8,200}$/;

/** The order without custody secrets: the only shape that leaves the server. */
export function stripSecrets(order: JsonRecord): JsonRecord {
  const { pickupPin: _pickupPin, pickupQrToken: _pickupQrToken, deliveryPin: _deliveryPin, ...rest } = order;
  return rest;
}

/**
 * Reads the secrets a device sends (only the allowed fields). Returns null
 * when a value has the wrong shape; missing or empty values are skipped.
 */
export function readSecrets(value: unknown, allowed: readonly SecretField[] = SECRET_FIELDS): CustodySecrets | null {
  if (value === undefined || value === null) return {};
  if (!isRecord(value)) return null;
  const secrets: CustodySecrets = {};
  for (const field of allowed) {
    const item = value[field];
    if (item === undefined || item === null || item === "") continue;
    if (typeof item !== "string") return null;
    const valid = field === "pickupQrToken" ? QR_PATTERN.test(item) : PIN_PATTERN.test(item);
    if (!valid) return null;
    secrets[field] = item;
  }
  return secrets;
}

/**
 * SHA-256 of "orderId:field:value" in hex. supabase/schema.sql uses the same
 * formula to migrate PINs that were stored in payload before Bloque 2.
 * A 4-digit PIN hash is not strong on its own: the real protection is that
 * the secrets table is reachable only by the server (RLS, no realtime).
 */
export function hashSecret(orderId: string, field: SecretField, value: string): string {
  return createHash("sha256").update(`${orderId}:${field}:${value}`).digest("hex");
}

/** Columns to write for the given secrets (only the ones present). */
export function secretColumns(orderId: string, secrets: CustodySecrets) {
  const columns: Partial<Omit<SecretRow, "order_id">> = {};
  for (const field of SECRET_FIELDS) {
    const value = secrets[field];
    if (value) columns[SECRET_HASH_COLUMN[field]] = hashSecret(orderId, field, value);
  }
  if (secrets.pickupQrToken) columns.pickup_code_id = secrets.pickupQrToken.slice(-8);
  return columns;
}

/** "absent": the order has no such secret. "match"/"mismatch" otherwise. */
export function checkSecret(
  row: SecretRow | null,
  orderId: string,
  field: SecretField,
  given: string,
): "absent" | "match" | "mismatch" {
  const stored = row?.[SECRET_HASH_COLUMN[field]];
  if (!stored) return "absent";
  const expected = Buffer.from(stored, "hex");
  const actual = Buffer.from(hashSecret(orderId, field, given), "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual) ? "match" : "mismatch";
}

export function hasSecret(row: SecretRow | null, field: SecretField): boolean {
  return Boolean(row?.[SECRET_HASH_COLUMN[field]]);
}

/** What a device may know about custody: whether codes exist, never their values. */
function custodyFlags(row: SecretRow | null) {
  return {
    pickupCodeId: row?.pickup_code_id ?? null,
    deliveryPin: hasSecret(row, "deliveryPin"),
  };
}

export async function fetchSecretRow(
  client: AdminClient,
  orderId: string,
): Promise<{ row: SecretRow | null; failed: boolean }> {
  const { data, error } = await client
    .from(SECRETS_TABLE)
    .select(SECRET_COLUMNS_SELECT)
    .eq("order_id", orderId)
    .maybeSingle();
  if (error) return { row: null, failed: true };
  return { row: (data as SecretRow | null) ?? null, failed: false };
}

/** Secrets of several orders. An unreadable table gives an empty map. */
export async function fetchSecretRows(client: AdminClient, orderIds: string[]): Promise<Map<string, SecretRow>> {
  if (orderIds.length === 0) return new Map();
  const { data, error } = await client.from(SECRETS_TABLE).select(SECRET_COLUMNS_SELECT).in("order_id", orderIds);
  if (error || !Array.isArray(data)) return new Map();
  return new Map((data as SecretRow[]).map((row) => [row.order_id, row]));
}

/** Writes (insert or replace) the given secrets of one order. */
export async function storeSecrets(client: AdminClient, orderId: string, secrets: CustodySecrets) {
  const columns = secretColumns(orderId, secrets);
  if (Object.keys(columns).length === 0) return { ok: true as const, row: null };
  const { data, error } = await client
    .from(SECRETS_TABLE)
    .upsert({ order_id: orderId, ...columns }, { onConflict: "order_id" })
    .select(SECRET_COLUMNS_SELECT)
    .single();
  if (error) return { ok: false as const, row: null };
  return { ok: true as const, row: data as SecretRow };
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

/** Columns kept in step with the payload (for queries and the SQL Editor). */
export function toColumns(order: JsonRecord) {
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
    // Defensive: the stored payload never carries custody secrets.
    payload: stripSecrets(order),
  };
}

/** The row a device receives: payload without secrets plus custody flags. */
export function toClientRow(row: OrderRow, secrets: SecretRow | null) {
  return {
    id: row.id,
    payload: row.payload ? stripSecrets(row.payload) : null,
    updatedAt: row.updated_at,
    custody: custodyFlags(secrets),
  };
}

/** Supabase error → response. status 0 means no HTTP answer (DNS/network). */
export function supabaseFailure(status: number, code: string | undefined) {
  if (status === 0) return reply(503, { ok: false, reason: "supabase_unavailable" });
  return reply(502, { ok: false, reason: "supabase_error", code: code || `HTTP_${status}` });
}

export async function readBody(request: Request): Promise<JsonRecord | null> {
  try {
    const body: unknown = await request.json();
    return isRecord(body) ? body : null;
  } catch {
    return null;
  }
}

export async function fetchCurrent(client: AdminClient, id: string) {
  const { data } = await client.from("omnidrop_orders").select(ROW_COLUMNS).eq("id", id).maybeSingle();
  return (data as OrderRow | null) ?? null;
}
