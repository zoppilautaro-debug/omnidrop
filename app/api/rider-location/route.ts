import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { isStaff, resolveActor, type Actor } from "@/app/api/orders/shared";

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
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store" };
const ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;
const ACTIVE_WINDOW_MS = 10 * 60 * 1000;
const LOCATION_COLUMNS = "rider_id,order_id,latitude,longitude,accuracy_m,updated_at";

type JsonRecord = Record<string, unknown>;

interface LocationRow {
  rider_id: string;
  order_id: string | null;
  latitude: number;
  longitude: number;
  accuracy_m: number | null;
  updated_at: string;
}

function reply(status: number, body: JsonRecord) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

/** Pi session: the rider id this account may act as; null for any (demo / staff reading). */
function riderScope(actor: Actor): { riderId: string | null } | { reason: string } {
  if (actor.kind === "demo_sync") return { riderId: null };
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
  };
}

export async function GET(request: Request) {
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });
  const auth = await resolveActor(request, client);
  if ("response" in auth) return auth.response;
  const scope = isStaff(auth.actor) ? { riderId: null } : riderScope(auth.actor);
  if ("reason" in scope) return reply(403, { ok: false, reason: scope.reason });

  const since = new Date(Date.now() - ACTIVE_WINDOW_MS).toISOString();
  let query = client
    .from("omnidrop_rider_locations")
    .select(LOCATION_COLUMNS)
    .gte("updated_at", since);
  if (scope.riderId) query = query.eq("rider_id", scope.riderId);
  const { data, error, status } = await query.order("updated_at", { ascending: false }).limit(100);
  if (error) return supabaseFailure(status, error.code);
  return reply(200, { ok: true, locations: (data as LocationRow[]).map(toClientLocation) });
}

export async function POST(request: Request) {
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });
  const auth = await resolveActor(request, client);
  if ("response" in auth) return auth.response;
  const scope = riderScope(auth.actor);
  if ("reason" in scope) return reply(403, { ok: false, reason: scope.reason });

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
  const orderId =
    typeof body.orderId === "string" && ID_PATTERN.test(body.orderId) ? body.orderId : null;
  const latitude = finite(body.latitude, -90, 90);
  const longitude = finite(body.longitude, -180, 180);
  if (latitude === null || longitude === null) {
    return reply(422, { ok: false, reason: "invalid_coordinates" });
  }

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
    updated_by: auth.actor.label,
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
