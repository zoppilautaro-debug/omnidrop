import { NextResponse } from "next/server";
import { ACTIVE_CITY } from "@/lib/omnidrop/cities";
import { distanceBetweenKm } from "@/lib/omnidrop/data";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import {
  RIDER_DEVICE_HEADER,
  USERS_TABLE,
  isStaff,
  resolveActor,
  resolveRiderDevice,
  type Actor,
  type AdminClient,
} from "@/app/api/orders/shared";

/**
 * /api/rider-location — rider GPS for the multi-device test (Fase 5, bloque 2).
 *
 * GET   latest position of riders seen in the last 10 minutes.
 * POST  { riderId, orderId?, latitude, longitude, accuracyM?, headingDeg?, speedKmh? }
 *       saves the rider's latest position (one row per rider).
 *
 * Callers (Bloque 3): the demo sync key (x-omnidrop-sync-token, as in the
 * ?sync= test: any rider) or a verified Pi session. With a Pi session a
 * rider only sends and reads its own position (the rider id linked to the
 * account) and staff (admin, moderator, support) reads all; other roles are
 * refused. The caller is recorded in updated_by.
 *
 * Bloque 7A: POST also takes a rider device token (x-omnidrop-device-token,
 * only for its own rider id; updated_by "device:<uid>"), an admin session
 * may write for any rider, and a customer session reads only the riders
 * holding its own ready orders, once picked up: the way to the store stays
 * private.
 *
 * Bloque 2a (one source of truth, no SQL change):
 * - while the rider's real account has a linked phone with a recent heartbeat
 *   (rider_device_seen_at within 120 s), the phone is the only writer: a
 *   Pi Browser or demo write gets 200 { ok, ignored: "device_is_source" } and
 *   changes nothing (the web then stops sending);
 * - optional fixAgeMs (age of the reading when sent): older than 20 s gets
 *   200 { ok, ignored: "stale_fix" }, so an old reading never looks fresh;
 *   a phone without it (APK v1.1) is accepted as before;
 * - a position far from the active city gets 200 { ok, ignored: "out_of_area" };
 * - a phone write without orderId is tagged with the rider's open order
 *   ("ready", held by it: the R7 rule) instead of clearing the tag;
 * - GET adds source ("device" | "pi" | "demo", from updated_by, never the uid)
 *   and serverTime (ms), so screens measure ages on the server clock.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store" };
const ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;
const ACTIVE_WINDOW_MS = 10 * 60 * 1000;
const LOCATION_COLUMNS = "rider_id,order_id,latitude,longitude,accuracy_m,updated_at,updated_by";
/** Bloque 2a: a phone heartbeat this recent makes the phone the only writer. */
const DEVICE_SOURCE_WINDOW_MS = 120 * 1000;
/** Bloque 2a: readings older than this when sent are not stored. */
const MAX_FIX_AGE_MS = 20 * 1000;
/** A rider may leave the coverage area for a while: positions count up to twice its radius. */
const AREA_MARGIN = 2;

type JsonRecord = Record<string, unknown>;

interface LocationRow {
  rider_id: string;
  order_id: string | null;
  latitude: number;
  longitude: number;
  accuracy_m: number | null;
  updated_at: string;
  updated_by?: string | null;
}

function reply(status: number, body: JsonRecord) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

/** Pi session: the rider id this account may act as; null for any (demo / staff reading / admin). */
function riderScope(actor: Actor): { riderId: string | null } | { reason: string } {
  if (actor.kind === "demo_sync") return { riderId: null };
  // Bloque 7A: admin runs the Rider console (custody already allowed in Bloque 6C).
  if (actor.role === "admin") return { riderId: null };
  if (actor.role === "rider") return actor.actorId ? { riderId: actor.actorId } : { reason: "role_not_linked" };
  return { reason: "role_forbidden" };
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finite(value: unknown, min: number, max: number): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return value >= min && value <= max ? value : null;
}

function round(value: number | null, decimals: number): number | null {
  if (value === null) return null;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function supabaseFailure(status: number, code: string | undefined) {
  if (status === 0) return reply(503, { ok: false, reason: "supabase_unavailable" });
  return reply(502, { ok: false, reason: "supabase_error", code: code || `HTTP_${status}` });
}

function toClientLocation(row: LocationRow) {
  return {
    riderId: row.rider_id,
    orderId: row.order_id,
    latitude: row.latitude,
    longitude: row.longitude,
    accuracyM: row.accuracy_m,
    updatedAt: row.updated_at,
    // Bloque 2a: who sent it, without the account id.
    source: row.updated_by?.startsWith("device:") ? "device" : row.updated_by?.startsWith("pi:") ? "pi" : "demo",
  };
}

/** Bloque 2a: whether the real rider account behind this rider id has a phone signalling now. */
async function deviceIsSource(client: AdminClient, riderId: string): Promise<boolean> {
  const { data, error } = await client
    .from(USERS_TABLE)
    .select("rider_device_id,rider_device_seen_at")
    .eq("role", "rider")
    .eq("actor_id", riderId)
    .limit(1);
  // Without the 7C/7D columns (or on any error) the rule is skipped: as before.
  if (error || !Array.isArray(data) || data.length === 0) return false;
  const user = data[0] as { rider_device_id: string | null; rider_device_seen_at: string | null };
  const seen = user.rider_device_seen_at ? Date.parse(user.rider_device_seen_at) : Number.NaN;
  return Boolean(user.rider_device_id) && Number.isFinite(seen) && Date.now() - seen <= DEVICE_SOURCE_WINDOW_MS;
}

/** Bloque 2a: the rider's open order (R7: "ready" and held by it), newest first. */
async function openOrderOf(client: AdminClient, riderId: string): Promise<string | null> {
  const { data, error } = await client
    .from("omnidrop_orders")
    .select("id")
    .eq("status", "ready")
    .eq("claimed_by_rider_id", riderId)
    .order("updated_at", { ascending: false })
    .limit(1);
  if (error || !Array.isArray(data) || data.length === 0) return null;
  return (data[0] as { id: string }).id;
}

/** Bloque 7A: riders holding the customer's own ready orders, only once picked up (PIN checked). */
async function customerRiders(client: AdminClient, uid: string) {
  const { data, error, status } = await client
    .from("omnidrop_orders")
    .select("claimed_by_rider_id")
    .eq("customer_uid", uid)
    .eq("status", "ready")
    .eq("picked_up", true)
    .not("claimed_by_rider_id", "is", null)
    .limit(20);
  if (error) return { response: supabaseFailure(status, error.code) };
  const ids = (data as { claimed_by_rider_id: string | null }[]).map((row) => row.claimed_by_rider_id);
  return { riderIds: [...new Set(ids.filter((id): id is string => Boolean(id)))] };
}

export async function GET(request: Request) {
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });
  const auth = await resolveActor(request, client);
  if ("response" in auth) return auth.response;
  let riderIds: string[] | null = null;
  if (auth.actor.kind === "pi" && auth.actor.role === "customer") {
    const found = await customerRiders(client, auth.actor.uid);
    if ("response" in found) return found.response;
    if (found.riderIds.length === 0) return reply(200, { ok: true, locations: [] });
    riderIds = found.riderIds;
  }
  const scope = isStaff(auth.actor) || riderIds ? { riderId: null } : riderScope(auth.actor);
  if ("reason" in scope) return reply(403, { ok: false, reason: scope.reason });

  const since = new Date(Date.now() - ACTIVE_WINDOW_MS).toISOString();
  let query = client
    .from("omnidrop_rider_locations")
    .select(LOCATION_COLUMNS)
    .gte("updated_at", since);
  if (scope.riderId) query = query.eq("rider_id", scope.riderId);
  if (riderIds) query = query.in("rider_id", riderIds);
  const { data, error, status } = await query.order("updated_at", { ascending: false }).limit(100);
  if (error) return supabaseFailure(status, error.code);
  const locations = (data as LocationRow[]).map(toClientLocation);
  // Bloque 7A: a customer never sees which order (maybe another customer's) the rider carries.
  return reply(200, {
    ok: true,
    serverTime: Date.now(),
    locations: riderIds ? locations.map((location) => ({ ...location, orderId: null })) : locations,
  });
}

/** R7: whether the order is open ("ready") and held by this rider. */
async function holdsOrder(client: AdminClient, riderId: string, orderId: string): Promise<boolean> {
  const { data, error } = await client
    .from("omnidrop_orders")
    .select("status,claimed_by_rider_id")
    .eq("id", orderId)
    .maybeSingle();
  if (error || !data) return false;
  const row = data as { status: string | null; claimed_by_rider_id: string | null };
  return row.status === "ready" && row.claimed_by_rider_id === riderId;
}

/** Bloque 7A: who writes a position — the device token when sent, otherwise demo sync or Pi session. */
async function resolveWriter(
  request: Request,
  client: AdminClient,
): Promise<{ scope: { riderId: string | null }; updatedBy: string } | { response: Response }> {
  if (request.headers.has(RIDER_DEVICE_HEADER)) {
    const auth = await resolveRiderDevice(request, client);
    if ("response" in auth) return auth;
    return { scope: { riderId: auth.device.riderId }, updatedBy: `device:${auth.device.uid}` };
  }
  const auth = await resolveActor(request, client);
  if ("response" in auth) return auth;
  const scope = riderScope(auth.actor);
  if ("reason" in scope) return { response: reply(403, { ok: false, reason: scope.reason }) };
  return { scope, updatedBy: auth.actor.label };
}

export async function POST(request: Request) {
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });
  const writer = await resolveWriter(request, client);
  if ("response" in writer) return writer.response;
  const { scope, updatedBy } = writer;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  if (!isRecord(body)) return reply(422, { ok: false, reason: "invalid_body" });

  const riderId = typeof body.riderId === "string" ? body.riderId : "";
  if (!ID_PATTERN.test(riderId)) return reply(422, { ok: false, reason: "invalid_rider" });
  if (scope.riderId && scope.riderId !== riderId) return reply(403, { ok: false, reason: "rider_mismatch" });
  const latitude = finite(body.latitude, -90, 90);
  const longitude = finite(body.longitude, -180, 180);
  if (latitude === null || longitude === null) {
    return reply(422, { ok: false, reason: "invalid_coordinates" });
  }
  // A position far from the city is not a delivery: it is not stored nor shown (200: the phone keeps going).
  if (distanceBetweenKm(ACTIVE_CITY.center, { latitude, longitude }) > ACTIVE_CITY.maxRadiusKm * AREA_MARGIN) {
    return reply(200, { ok: true, ignored: "out_of_area" });
  }
  const fromDevice = updatedBy.startsWith("device:");
  // Bloque 2a: the phone is the only writer while it signals.
  if (!fromDevice && (await deviceIsSource(client, riderId))) {
    return reply(200, { ok: true, ignored: "device_is_source" });
  }
  // Bloque 2a: an old reading is never stored as if it were fresh.
  const fixAgeMs = finite(body.fixAgeMs, 0, Number.MAX_SAFE_INTEGER);
  if (fixAgeMs !== null && fixAgeMs > MAX_FIX_AGE_MS) {
    return reply(200, { ok: true, ignored: "stale_fix" });
  }
  const sentOrderId =
    typeof body.orderId === "string" && ID_PATTERN.test(body.orderId) ? body.orderId : null;
  // R7: only an open order this rider holds tags the position; otherwise it is
  // saved without an order (the GPS never stops for a wrong tag). Bloque 2a: a
  // phone that sends no orderId at all gets the rider's open order.
  const orderId = sentOrderId
    ? (await holdsOrder(client, riderId, sentOrderId)) ? sentOrderId : null
    : fromDevice && body.orderId === undefined
      ? await openOrderOf(client, riderId)
      : null;

  const row = {
    rider_id: riderId,
    order_id: orderId,
    latitude,
    longitude,
    accuracy_m: round(finite(body.accuracyM, 0, 999_999), 2),
    heading_deg: round(finite(body.headingDeg, 0, 359.99), 2),
    speed_kmh: round(finite(body.speedKmh, 0, 9_999), 2),
    // Set here too so an unchanged position still refreshes "last seen".
    updated_at: new Date().toISOString(),
    updated_by: updatedBy,
  };

  let result = await client
    .from("omnidrop_rider_locations")
    .upsert(row, { onConflict: "rider_id" })
    .select(LOCATION_COLUMNS)
    .single();
  if (result.error?.code === "23503") {
    // The order is not in Supabase yet: keep the position without linking it.
    result = await client
      .from("omnidrop_rider_locations")
      .upsert({ ...row, order_id: null }, { onConflict: "rider_id" })
      .select(LOCATION_COLUMNS)
      .single();
  }
  if (result.error) return supabaseFailure(result.status, result.error.code);
  return reply(200, { ok: true, location: toClientLocation(result.data as LocationRow) });
}
