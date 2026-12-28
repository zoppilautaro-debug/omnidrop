import { getSupabaseAdminClient } from "@/lib/supabase/server";
import {
  ID_PATTERN,
  USERS_TABLE,
  isMissingColumn,
  isRecord,
  readBody,
  reply,
  resolveActor,
  shiftActive,
  supabaseFailure,
  type Actor,
  type AdminClient,
} from "@/app/api/orders/shared";
import { MAX_SHIFT_MS } from "@/lib/omnidrop/shift-end";

/**
 * Bloque 7C: /api/rider-device/status — GET with a Pi session. A rider asks
 * about its own rider id; an admin sends ?riderId=. Response:
 *   { ok, riderId, linked, lastSeenAt, online, schemaUpdateRequired? }
 * linked      the caller has a phone linked (omnidrop_users.rider_device_id)
 * lastSeenAt  ms of the phone's last sign of life: a position sent by a phone
 *             (updated_by "device:") or, Bloque 7D, its heartbeat
 *             (rider_device_seen_at, stamped by /api/rider-device/poll)
 * online      lastSeenAt within the last 120 s; R8: while the shift is active
 *             (and 2 min after it started) a recent GPS position of the phone
 *             is also required
 * gpsFresh    R8: the phone sent a position within the last 120 s
 * shiftActive R8: on shift, not paused, reported by Pi Browser in the last 8 h
 * appAlive    Bloque 2a: the phone's heartbeat (rider_device_seen_at) within
 *             the last 120 s, whatever its GPS does ("online" is unchanged
 *             and still gates the shift start)
 * shiftState  Bloque 2a, derived (nothing stored): offline | starting |
 *             available | on_delivery | paused | degraded
 *             starting    on shift, inside the 2 min grace, no phone GPS yet
 *             available   on shift, recent phone GPS, no open order
 *             on_delivery on shift, recent phone GPS, holding an open order
 *             degraded    on shift, no recent phone GPS (app closed or no signal)
 * R8: an admin asking about a rider reads that rider's account (its phone,
 * heartbeat, GPS and shift); a demo rider without a Pi account falls back to
 * the admin's own phone, as before.
 *
 * Bloque 7D: POST { online, pausedUntil } with a Pi session (rider or admin)
 * stores the caller's shift as omnidrop_users.rider_shift, which the companion
 * reads through /api/rider-device/poll to send GPS only while on shift.
 * F6.2: endsAt (ms, end of the shift). The server ends the shift by itself
 * after it (see shiftActive), and never lets it go past 8 h from this report.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const ONLINE_WINDOW_MS = 120 * 1000;
/** R8: time the GPS gets to start after the shift begins before "app activa" needs it. */
const GPS_GRACE_MS = 2 * 60 * 1000;

/** R8: the Pi account of a rider id (an admin's question), or null. */
async function riderAccount(client: AdminClient, riderId: string): Promise<string | null> {
  const { data, error } = await client
    .from(USERS_TABLE)
    .select("pi_uid")
    .eq("role", "rider")
    .eq("actor_id", riderId)
    .limit(1);
  if (error || !Array.isArray(data) || data.length === 0) return null;
  return (data[0] as { pi_uid: string }).pi_uid;
}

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
  const own = actor.kind === "pi" ? actor.uid : "";
  const uid = actor.kind === "pi" && actor.role === "admin" ? ((await riderAccount(client, riderId)) ?? own) : own;

  const [version, device, location, open] = await Promise.all([
    client.from("omnidrop_shared_state").select("value").eq("key", `rider_version:${uid}`).maybeSingle(),
    client
      .from(USERS_TABLE)
      .select("rider_device_id,rider_device_seen_at,rider_device_linked_at,rider_shift")
      .eq("pi_uid", uid)
      .maybeSingle(),
    client
      .from("omnidrop_rider_locations")
      .select("updated_at,updated_by")
      .eq("rider_id", riderId)
      .maybeSingle(),
    // Bloque 2a: an open order of this rider means "on_delivery".
    client
      .from("omnidrop_orders")
      .select("id")
      .eq("claimed_by_rider_id", riderId)
      .in("status", ["new", "preparing", "ready"])
      .limit(1),
  ]);
  const schemaUpdateRequired = isMissingColumn(device.error?.code);
  if (device.error && !schemaUpdateRequired) return supabaseFailure(device.status, device.error.code);
  if (location.error) return supabaseFailure(location.status, location.error.code);

  const user = device.data as {
    rider_device_id: string | null;
    rider_device_linked_at: string | null;
    rider_device_seen_at: string | null;
    rider_shift: unknown;
  } | null;
  const row = location.data as { updated_at: string; updated_by: string | null } | null;
  const now = Date.now();
  // R8: only a position sent by this account's phone counts.
  const gps = row?.updated_by === `device:${uid}` ? Date.parse(row.updated_at) : NaN;
  const beat = user?.rider_device_seen_at ? Date.parse(user.rider_device_seen_at) : NaN;
  const linkedAt = Date.parse(user?.rider_device_linked_at ?? "");
  const seen = [gps, beat].filter((at) => Number.isFinite(at) && (!Number.isFinite(linkedAt) || at >= linkedAt));
  const info = version.data?.value;
  const lastSeenAt = seen.length > 0 ? Math.max(...seen) : null;
  const gpsFresh = seen.includes(gps) && now - gps <= ONLINE_WINDOW_MS;
  const delivering = !open.error && Array.isArray(open.data) && open.data.length > 0;
  const shift = shiftActive(user?.rider_shift, now, delivering);
  const reported = user?.rider_shift;
  const reportedAt = isRecord(reported) ? Number(reported.updatedAt) : Number.NaN;
  const starting = Number.isFinite(reportedAt) && now - reportedAt <= GPS_GRACE_MS;
  const alive = lastSeenAt !== null && now - lastSeenAt <= ONLINE_WINDOW_MS;
  const appAlive = Number.isFinite(beat) && now - beat <= ONLINE_WINDOW_MS;
  const shiftState = !shift.active
    ? shift.pausedUntil !== null
      ? "paused"
      : "offline"
    : gpsFresh
      ? delivering
        ? "on_delivery"
        : "available"
      : starting
        ? "starting"
        : "degraded";
  return reply(200, {
    ok: true,
    riderId,
    linked: Boolean(user?.rider_device_id),
    ...(user?.rider_device_id && isRecord(info) && info.did === user.rider_device_id
      ? { versionCode: info.versionCode, versionName: info.versionName } : {}),
    lastSeenAt,
    online: alive && (!shift.active || gpsFresh || starting),
    gpsFresh,
    ...(gpsFresh ? { gpsAt: gps } : {}),
    shiftActive: shift.active,
    appAlive,
    shiftState,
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
  const reportedAt = Date.now();
  const latestEnd = reportedAt + MAX_SHIFT_MS;
  const endsAt = !body.online
    ? null
    : typeof body.endsAt === "number" && Number.isFinite(body.endsAt)
      ? Math.min(body.endsAt, latestEnd)
      : latestEnd;
  const shift = {
    online: body.online, pausedUntil, endsAt,
    ...(body.online && body.pausePending === true ? { pausePending: true } : {}),
    riderId: scope.riderId, updatedAt: reportedAt,
  };

  const { error, status } = await client
    .from(USERS_TABLE)
    .update({ rider_shift: shift })
    .eq("pi_uid", actor.kind === "pi" ? actor.uid : "");
  if (isMissingColumn(error?.code)) return reply(503, { ok: false, reason: "schema_update_required" });
  if (error) return supabaseFailure(status, error.code);
  return reply(200, { ok: true, shift });
}
