import { getSupabaseAdminClient } from "@/lib/supabase/server";
import {
  ID_PATTERN,
  USERS_TABLE,
  isMissingColumn,
  readBody,
  reply,
  resolveActor,
  supabaseFailure,
  type Actor,
} from "@/app/api/orders/shared";

/**
 * Bloque 7C: /api/rider-device/status — GET with a Pi session. A rider asks
 * about its own rider id; an admin sends ?riderId=. Response:
 *   { ok, riderId, linked, lastSeenAt, online, schemaUpdateRequired? }
 * linked      the caller has a phone linked (omnidrop_users.rider_device_id)
 * lastSeenAt  ms of the phone's last sign of life: a position sent by a phone
 *             (updated_by "device:") or, Bloque 7D, its heartbeat
 *             (rider_device_seen_at, stamped by /api/rider-device/poll)
 * online      lastSeenAt within the last 120 s
 *
 * Bloque 7D: POST { online, pausedUntil } with a Pi session (rider or admin)
 * stores the caller's shift as omnidrop_users.rider_shift, which the companion
 * reads through /api/rider-device/poll to send GPS only while on shift.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const ONLINE_WINDOW_MS = 120 * 1000;

/** The rider id this Pi session may ask about, or an error response. */
function callerRider(actor: Actor, requested: string): { riderId: string } | { response: Response } {
  if (actor.kind !== "pi") return { response: reply(403, { ok: false, reason: "pi_session_required" }) };
  if (actor.role === "rider") {
    if (!actor.actorId) return { response: reply(403, { ok: false, reason: "role_not_linked" }) };
    return { riderId: actor.actorId };
  }
  if (actor.role === "admin") {
    if (!ID_PATTERN.test(requested)) return { response: reply(422, { ok: false, reason: "invalid_rider" }) };
    return { riderId: requested };
  }
  return { response: reply(403, { ok: false, reason: "role_forbidden" }) };
}

export async function GET(request: Request) {
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });
  const auth = await resolveActor(request, client);
  if ("response" in auth) return auth.response;
  const actor = auth.actor;
  const scope = callerRider(actor, new URL(request.url).searchParams.get("riderId") ?? "");
  if ("response" in scope) return scope.response;
  const { riderId } = scope;
  const uid = actor.kind === "pi" ? actor.uid : "";

  const [device, location] = await Promise.all([
    client.from(USERS_TABLE).select("rider_device_id,rider_device_seen_at").eq("pi_uid", uid).maybeSingle(),
    client
      .from("omnidrop_rider_locations")
      .select("updated_at,updated_by")
      .eq("rider_id", riderId)
      .maybeSingle(),
  ]);
  const schemaUpdateRequired = isMissingColumn(device.error?.code);
  if (device.error && !schemaUpdateRequired) return supabaseFailure(device.status, device.error.code);
  if (location.error) return supabaseFailure(location.status, location.error.code);

  const user = device.data as { rider_device_id: string | null; rider_device_seen_at: string | null } | null;
  const row = location.data as { updated_at: string; updated_by: string | null } | null;
  const gps = row?.updated_by?.startsWith("device:") ? Date.parse(row.updated_at) : NaN;
  const beat = user?.rider_device_seen_at ? Date.parse(user.rider_device_seen_at) : NaN;
  const seen = [gps, beat].filter(Number.isFinite);
  const lastSeenAt = seen.length > 0 ? Math.max(...seen) : null;
  return reply(200, {
    ok: true,
    riderId,
    linked: Boolean(user?.rider_device_id),
    lastSeenAt,
    online: lastSeenAt !== null && Date.now() - lastSeenAt <= ONLINE_WINDOW_MS,
    ...(schemaUpdateRequired ? { schemaUpdateRequired: true } : {}),
  });
}

export async function POST(request: Request) {
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });
  const auth = await resolveActor(request, client);
  if ("response" in auth) return auth.response;
  const actor = auth.actor;
  const body = await readBody(request);
  const scope = callerRider(actor, typeof body?.riderId === "string" ? body.riderId : "");
  if ("response" in scope) return scope.response;
  if (typeof body?.online !== "boolean") return reply(422, { ok: false, reason: "invalid_body" });
  const pausedUntil =
    body.online && typeof body.pausedUntil === "number" && Number.isFinite(body.pausedUntil)
      ? body.pausedUntil
      : null;
  const shift = { online: body.online, pausedUntil, riderId: scope.riderId, updatedAt: Date.now() };

  const { error, status } = await client
    .from(USERS_TABLE)
    .update({ rider_shift: shift })
    .eq("pi_uid", actor.kind === "pi" ? actor.uid : "");
  if (isMissingColumn(error?.code)) return reply(503, { ok: false, reason: "schema_update_required" });
  if (error) return supabaseFailure(status, error.code);
  return reply(200, { ok: true, shift });
}
