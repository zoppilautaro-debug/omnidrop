import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { MAX_SHIFT_MS, SHIFT_END_GRACE_MS } from "@/lib/omnidrop/shift-end";
import { isDemoLocalEnv } from "@/lib/system-config";

/**
 * Server-only helpers shared by /api/orders, /api/orders/custody,
 * /api/rider-location, /api/session and the protected health check
 * (Fase 5 + Bloques 2 y 3).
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
/** customer_uid: Pi uid of the customer who created the order (Bloque 4B; null for demo sync). */
export const ROW_COLUMNS = "id,payload,updated_at,customer_uid";
export const SECRETS_TABLE = "omnidrop_order_secrets";
const SECRET_COLUMNS_SELECT = "order_id,pickup_pin_hash,pickup_qr_hash,delivery_pin_hash,pickup_code_id";

export type JsonRecord = Record<string, unknown>;
export type AdminClient = NonNullable<ReturnType<typeof getSupabaseAdminClient>>;

export interface OrderRow {
  id: string;
  payload: JsonRecord | null;
  updated_at: string;
  customer_uid?: string | null;
}

export function reply(status: number, body: JsonRecord) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}

/**
 * Demo sync (shared test key) is allowed while OMNIDROP_SYNC_TOKEN is set on
 * the server, unless OMNIDROP_DEMO_SYNC=off turns it off. R6: only on a
 * demo_local build; on Pi Testnet and Mainnet it is always off.
 */
export function demoSyncAllowed(): boolean {
  return (
    isDemoLocalEnv() && Boolean(process.env.OMNIDROP_SYNC_TOKEN) && process.env.OMNIDROP_DEMO_SYNC !== "off"
  );
}

/** null when the shared key is right; otherwise the response to send. */
export function rejectWithoutSyncToken(request: Request) {
  const expected = process.env.OMNIDROP_SYNC_TOKEN;
  if (!expected || !demoSyncAllowed()) return reply(503, { ok: false, reason: "sync_disabled" });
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

/**
 * Plain codes (Bloque 4B, founder decision): kept next to the hashes so the
 * store can recover its pickup code and the customer its delivery PIN
 * through /api/orders/codes. Server only (RLS, no realtime); never sent
 * in an order and never to a rider.
 */
const SECRET_PLAIN_COLUMN = {
  pickupPin: "pickup_pin",
  pickupQrToken: "pickup_qr_token",
  deliveryPin: "delivery_pin",
} as const satisfies Record<SecretField, string>;

type SecretColumns = Partial<
  Omit<SecretRow, "order_id"> & Record<(typeof SECRET_PLAIN_COLUMN)[SecretField], string>
>;

/** Columns to write for the given secrets (only the ones present): hash + plain code. */
export function secretColumns(orderId: string, secrets: CustodySecrets) {
  const columns: SecretColumns = {};
  for (const field of SECRET_FIELDS) {
    const value = secrets[field];
    if (!value) continue;
    columns[SECRET_HASH_COLUMN[field]] = hashSecret(orderId, field, value);
    columns[SECRET_PLAIN_COLUMN[field]] = value;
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

/**
 * Columns kept in step with the payload (for queries and the SQL Editor).
 * updatedBy records who wrote it: "demo_sync" or "pi:<uid>" (Bloque 3).
 */
/** R11: minutes as a whole number (0 … 100 000), null when not a number. */
function wholeMinutes(value: unknown): number | null {
  const minutes = finite(value, 0, 100_000);
  return minutes === null ? null : Math.round(minutes);
}

export function toColumns(order: JsonRecord, updatedBy = "demo_sync") {
  return {
    updated_by: updatedBy,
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
    // R11: whole minutes (the columns are integer; 12.5 used to end in a 502).
    prep_time_minutes: wholeMinutes(order.prepTimeMinutes),
    prep_delay_minutes: wholeMinutes(order.prepDelayMinutes) ?? 0,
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
  // R11: Postgres refused a value (format, size or a table check): bad data, not a server fault.
  if (code && (code.startsWith("22") || code === "23514")) return reply(422, { ok: false, reason: "invalid_value", code });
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

// ---------------------------------------------------------------------------
// Bloque 3: who is calling — demo sync key or verified Pi session
// ---------------------------------------------------------------------------

export const USER_ROLES = ["customer", "merchant", "rider", "admin", "moderator", "support"] as const;
export type UserRole = (typeof USER_ROLES)[number];
const STAFF_ROLES: readonly UserRole[] = ["admin", "moderator", "support"];
export const USERS_TABLE = "omnidrop_users";
export const USER_COLUMNS = "pi_uid,username,role,actor_id,verification_status";

export interface PiUserRow {
  pi_uid: string;
  username: string;
  role: UserRole;
  /** Store id (merchant) or rider id (rider) this user operates as. */
  actor_id: string | null;
  verification_status: "pi_verified" | "suspended";
  /** R10: sessions signed before this moment are closed (all devices). */
  session_valid_after?: string | null;
}

export type Actor =
  | { kind: "demo_sync"; label: "demo_sync" }
  | {
      kind: "pi";
      /** "pi:<uid>", written to updated_by. */
      label: string;
      uid: string;
      username: string;
      role: UserRole;
      actorId: string | null;
      /** v1.5.2: a session of the Android apps (30 days): it never decides what /admin does. */
      app?: boolean;
    };

export function isStaff(actor: Actor): boolean {
  return actor.kind === "pi" && STAFF_ROLES.includes(actor.role);
}

export const SESSION_COOKIE = "omnidrop_session";
export const SESSION_TTL_SECONDS = 12 * 60 * 60;
/**
 * Etapa 2A: OmniDrop for Android is confirmed once in Pi Browser and stays signed
 * in. The role, suspension and "sign out on every device" are read on each call.
 * v1.5.2: also the team, and the 30 days start again while the app is used (GET /api/session).
 */
export const APP_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
/** What only /admin uses: it opens with a session of Pi Browser (12 h), never with one of the apps. */
const PANEL_PATHS = ["/api/admin/", "/api/applications", "/api/health/", "/api/pi/reconcile"];

/**
 * HMAC key for session cookies: OMNIDROP_SESSION_SECRET. Only the local demo may
 * do without it (SUPABASE_SERVICE_ROLE_KEY or, last, OMNIDROP_SYNC_TOKEN); elsewhere
 * no session is signed nor accepted, instead of signing with a key that opens other doors.
 * Rotating the source secret signs everyone out (they log in again).
 */
function sessionKey(label = "omnidrop-session-v1"): Buffer | null {
  const base =
    process.env.OMNIDROP_SESSION_SECRET ||
    (isDemoLocalEnv() ? process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.OMNIDROP_SYNC_TOKEN : undefined);
  if (!base) return null;
  // Bloque 7A: another label gives another key (rider device tokens).
  return createHmac("sha256", label).update(base).digest();
}

/** "<claims base64url>.<HMAC-SHA256 base64url>", or null without a key. */
function signWith(key: Buffer | null, claims: object): string | null {
  if (!key) return null;
  const body = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
  const mac = createHmac("sha256", key).update(body).digest("base64url");
  return `${body}.${mac}`;
}

/**
 * Claims of a value signed with this key and not expired; null otherwise.
 * Bloque 7C: with requireExp false a missing exp is accepted (device tokens);
 * an exp that is present must still be in the future.
 */
function readSigned(value: string | null, key: Buffer | null, requireExp = true): JsonRecord | null {
  if (!value || value.length > 2048 || !key) return null;
  const parts = value.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [body, mac] = parts;
  const expected = createHmac("sha256", key).update(body).digest();
  const given = Buffer.from(mac, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const claims: unknown = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!isRecord(claims)) return null;
    if (!requireExp && claims.exp === undefined) return claims;
    if (typeof claims.exp !== "number" || claims.exp * 1000 <= Date.now()) return null;
    return claims;
  } catch {
    return null;
  }
}

export interface SessionClaims {
  uid: string;
  username: string;
  /** Expiry, seconds since epoch. */
  exp: number;
  /** R10: when it was signed, ms since epoch (older sessions have none). */
  iat?: number;
  /** Etapa 2A: a session of OmniDrop for Android, given by /api/device-link. */
  app?: true;
}

export function signSession(claims: SessionClaims): string | null {
  return signWith(sessionKey(), claims);
}

export function verifySession(value: string | null): SessionClaims | null {
  const claims = readSigned(value, sessionKey());
  if (!claims || typeof claims.uid !== "string" || typeof claims.username !== "string") return null;
  return {
    uid: claims.uid,
    username: claims.username,
    exp: claims.exp as number,
    ...(typeof claims.iat === "number" ? { iat: claims.iat } : {}),
    ...(claims.app === true ? { app: true as const } : {}),
  };
}

// ---------------------------------------------------------------------------
// Bloque 7A: rider device credential (Android companion, no Pi login there)
// ---------------------------------------------------------------------------

export const RIDER_DEVICE_HEADER = "x-omnidrop-device-token";

/**
 * Bloque 7C: persistent (no exp). did must match omnidrop_users.rider_device_id;
 * linking another phone replaces it, which revokes this token.
 */
export interface RiderDeviceClaims {
  kind: "rider_device";
  uid: string;
  riderId: string;
  did: string;
}

/** Bloque 7C: undefined column (Postgres / PostgREST schema cache) = the 7C SQL was not run. */
export function isMissingColumn(code: string | undefined): boolean {
  return code === "42703" || code === "PGRST204";
}

/**
 * Bloque 7D: on shift and not inside a pause (rider_shift, written by Pi
 * Browser). R8: a shift whose last report (updatedAt) is older than 8 hours,
 * the longest a shift lasts, counts as finished: a closed Pi Browser never
 * leaves the GPS on forever. F6.2: it is over 2 min after its end (endsAt),
 * unless the rider still holds an open order: then the GPS goes on until the
 * delivery, without new orders.
 */
export function shiftActive(
  shift: unknown,
  now = Date.now(),
  hasOpenOrder = false,
): { active: boolean; pausedUntil: number | null } {
  if (!isRecord(shift) || shift.online !== true) return { active: false, pausedUntil: null };
  const reportedAt = typeof shift.updatedAt === "number" ? shift.updatedAt : Number.NaN;
  if (!Number.isFinite(reportedAt) || now - reportedAt > MAX_SHIFT_MS) return { active: false, pausedUntil: null };
  const endsAt = typeof shift.endsAt === "number" ? shift.endsAt : Number.NaN;
  // A break through closing must never wake GPS during the normal end grace period.
  const grace = shift.pausedUntil === endsAt ? 0 : SHIFT_END_GRACE_MS;
  if (Number.isFinite(endsAt) && now >= endsAt + grace && !hasOpenOrder) {
    return { active: false, pausedUntil: null };
  }
  const until = typeof shift.pausedUntil === "number" && shift.pausedUntil > now ? shift.pausedUntil : null;
  return { active: until === null, pausedUntil: until };
}

/** Bloque 7A: own HMAC key, so a device token never passes as a session and vice versa. */
const riderDeviceKey = () => sessionKey("omnidrop-rider-device-v1");

export function signRiderDevice(claims: RiderDeviceClaims): string | null {
  return signWith(riderDeviceKey(), claims);
}

export function verifyRiderDevice(value: string | null): RiderDeviceClaims | null {
  const claims = readSigned(value, riderDeviceKey(), false);
  if (
    !claims ||
    claims.kind !== "rider_device" ||
    typeof claims.uid !== "string" ||
    typeof claims.riderId !== "string" ||
    !ID_PATTERN.test(claims.riderId) ||
    typeof claims.did !== "string" ||
    !ID_PATTERN.test(claims.did)
  ) {
    return null;
  }
  return { kind: "rider_device", uid: claims.uid, riderId: claims.riderId, did: claims.did };
}

/**
 * Bloque 7A: the device token of a request (RIDER_DEVICE_HEADER). The account
 * is read fresh: it must exist, not be suspended and still be the rider of
 * that rider id, or an admin (who may link any rider).
 * Bloque 7C: and its rider_device_id must still be this token's did.
 */
export async function resolveRiderDevice(
  request: Request,
  client: AdminClient,
): Promise<{ device: { uid: string; riderId: string; did: string; shift: unknown } } | { response: Response }> {
  const claims = verifyRiderDevice(request.headers.get(RIDER_DEVICE_HEADER));
  if (!claims) return { response: reply(401, { ok: false, reason: "invalid_device_token" }) };
  // Bloque 7C/7D: rider_device_id and rider_shift are read here, not in USER_COLUMNS, so other routes work before the 7C SQL.
  const { data, error } = await client
    .from(USERS_TABLE)
    .select(`${USER_COLUMNS},rider_device_id,rider_shift`)
    .eq("pi_uid", claims.uid)
    .maybeSingle();
  if (isMissingColumn(error?.code)) return { response: reply(503, { ok: false, reason: "schema_update_required" }) };
  if (error) return { response: reply(503, { ok: false, reason: "users_store_unavailable", table: USERS_TABLE }) };
  const user = data as (PiUserRow & { rider_device_id: string | null; rider_shift: unknown }) | null;
  if (!user) return { response: reply(401, { ok: false, reason: "unknown_user" }) };
  if (user.verification_status === "suspended") return { response: reply(403, { ok: false, reason: "suspended" }) };
  const allowed = user.role === "admin" || (user.role === "rider" && user.actor_id === claims.riderId);
  if (!allowed) return { response: reply(403, { ok: false, reason: "role_forbidden" }) };
  if (user.rider_device_id !== claims.did) return { response: reply(401, { ok: false, reason: "device_revoked" }) };
  // Bloque 7D: rider_shift (set by Pi Browser) tells the companion when to send GPS.
  return { device: { uid: claims.uid, riderId: claims.riderId, did: claims.did, shift: user.rider_shift } };
}

export function readSessionCookie(request: Request): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0 || part.slice(0, index).trim() !== SESSION_COOKIE) continue;
    try {
      return decodeURIComponent(part.slice(index + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Bloque 6A-fix3: the signed session sent as "Authorization: Bearer <token>"
 * (the same value as the cookie). The app sends it when the browser blocks
 * the session cookie, as Pi Browser's embedded WebView does.
 */
export function readBearerSession(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match ? match[1] : null;
}

/**
 * Bloque 6A-fix3: the session cookie is SameSite=None on the HTTPS deploy, so
 * a browser would also attach it to requests started by other sites. Those
 * are ignored: the app only calls its own API from its own pages. (Other
 * sites cannot set the Authorization header, so the Bearer copy needs no
 * such check.)
 */
export function isCrossSiteRequest(request: Request): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite) return fetchSite === "cross-site";
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "")
    .split(",")[0]
    .trim();
  try {
    return !host || new URL(origin).host !== host;
  } catch {
    return true;
  }
}

/**
 * The verified session of a request: the httpOnly cookie (requests from the
 * app's own pages) or its Bearer copy. Both go through the same HMAC check
 * (verifySession).
 */
export function verifyRequestSession(request: Request): SessionClaims | null {
  const fromCookie = isCrossSiteRequest(request) ? null : verifySession(readSessionCookie(request));
  return fromCookie ?? verifySession(readBearerSession(request));
}

/**
 * httpOnly; maxAge 0 deletes it. Bloque 6A-fix3: on the HTTPS deploy
 * (production) SameSite=None with Secure, because Pi Browser opens the app
 * embedded and drops a SameSite=Lax cookie there. Local development
 * (http://localhost) keeps SameSite=Lax without Secure.
 */
export function sessionCookieOptions(maxAge: number) {
  const https = process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    sameSite: https ? ("none" as const) : ("lax" as const),
    secure: https,
    path: "/",
    maxAge,
  };
}

export async function readPiUser(
  client: AdminClient,
  uid: string,
): Promise<{ user: PiUserRow | null; failed: boolean }> {
  // R10: with session_valid_after; without it while the R10 SQL was not run.
  if (Date.now() - sessionColumnMissingAt > 5 * 60_000) {
    const { data, error } = await client
      .from(USERS_TABLE)
      .select(`${USER_COLUMNS},session_valid_after`)
      .eq("pi_uid", uid)
      .maybeSingle();
    if (!error) return { user: (data as PiUserRow | null) ?? null, failed: false };
    if (!isMissingColumn(error.code)) return { user: null, failed: true };
    sessionColumnMissingAt = Date.now();
  }
  const { data, error } = await client.from(USERS_TABLE).select(USER_COLUMNS).eq("pi_uid", uid).maybeSingle();
  if (error) return { user: null, failed: true };
  return { user: (data as PiUserRow | null) ?? null, failed: false };
}

/** R10: when this server copy last found the R10 SQL missing (checked again after 5 min). */
let sessionColumnMissingAt = 0;

/** R10: the session was signed before "Cerrar sesión en todos los dispositivos". */
export function sessionRevoked(claims: SessionClaims, user: PiUserRow): boolean {
  const after = user.session_valid_after ? Date.parse(user.session_valid_after) : NaN;
  return Number.isFinite(after) && (claims.iat ?? 0) <= after;
}

// ---------------------------------------------------------------------------
// R10: rate limits (never in demo_local)

/** Calls per key, in this server copy only (Vercel runs several copies). */
const recentCalls = new Map<string, number[]>();

/** R10: true when key already made max calls in the last windowMs (memory). */
export function overMemoryLimit(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (recentCalls.get(key) ?? []).filter((at) => at > now - windowMs);
  const limited = recent.length >= max;
  if (!limited) recent.push(now);
  recentCalls.set(key, recent);
  if (recentCalls.size > 5000) {
    for (const [other, calls] of recentCalls) {
      if (!calls.some((at) => at > now - 60 * 60 * 1000)) recentCalls.delete(other);
    }
  }
  return limited;
}

/**
 * R10: creation times (ms) of this customer's rows in a table since sinceMs,
 * at most max of them; null when the database cannot say (the call goes on).
 */
export async function recentRowTimes(
  client: AdminClient,
  table: string,
  customerUid: string,
  sinceMs: number,
  max: number,
): Promise<number[] | null> {
  const { data, error } = await client
    .from(table)
    .select("created_at")
    .eq("customer_uid", customerUid)
    .gte("created_at", new Date(sinceMs).toISOString())
    .limit(max);
  if (error) return null;
  return ((data ?? []) as { created_at: string }[]).map((row) => Date.parse(row.created_at));
}

/** R10: the caller's IP as Vercel passes it. */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || "unknown";
}

/** R10: 429 with the seconds to wait. */
export function rateLimitedReply(retryAfterSeconds: number) {
  const response = reply(429, { ok: false, reason: "rate_limited", retryAfterSeconds });
  response.headers.set("Retry-After", String(retryAfterSeconds));
  return response;
}

/**
 * Who is calling:
 * - a request with the demo sync header is "demo_sync" (only while demo
 *   sync is allowed; a wrong key is 401). The app sends it with ?sync=.
 * - otherwise a valid Pi session is "pi:<uid>": the httpOnly cookie or, when
 *   the browser blocks it, its Bearer copy (Bloque 6A-fix3). The role is read
 *   fresh from omnidrop_users on every request (suspended → 403).
 *   v1.5.2: in PANEL_PATHS a session of the apps has no role at all: a phone
 *   that stays signed in for weeks does not open /admin.
 * - nothing valid → 401.
 */
export async function resolveActor(
  request: Request,
  client: AdminClient,
): Promise<{ actor: Actor } | { response: Response }> {
  if (request.headers.has(SYNC_TOKEN_HEADER)) {
    const rejected = rejectWithoutSyncToken(request);
    return rejected ? { response: rejected } : { actor: { kind: "demo_sync", label: "demo_sync" } };
  }
  const claims = verifyRequestSession(request);
  if (!claims) return { response: reply(401, { ok: false, reason: "unauthorized" }) };
  const { user, failed } = await readPiUser(client, claims.uid);
  if (failed) return { response: reply(503, { ok: false, reason: "users_store_unavailable", table: USERS_TABLE }) };
  if (!user) return { response: reply(401, { ok: false, reason: "unknown_user" }) };
  if (user.verification_status === "suspended") return { response: reply(403, { ok: false, reason: "suspended" }) };
  if (sessionRevoked(claims, user)) return { response: reply(401, { ok: false, reason: "session_revoked" }) };
  const app = claims.app === true;
  const { pathname } = new URL(request.url);
  return {
    actor: {
      kind: "pi",
      label: `pi:${user.pi_uid}`,
      uid: user.pi_uid,
      username: user.username,
      role: app && PANEL_PATHS.some((path) => pathname.startsWith(path)) ? "customer" : user.role,
      actorId: user.actor_id,
      app,
    },
  };
}
