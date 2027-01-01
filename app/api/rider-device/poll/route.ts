import { getSupabaseAdminClient } from "@/lib/supabase/server";
import {
  USERS_TABLE,
  reply,
  resolveRiderDevice,
  shiftActive,
  supabaseFailure,
  text,
  type JsonRecord,
} from "@/app/api/orders/shared";
import { CLAIMABLE_STATUSES, MAX_OPEN_ORDERS_PER_RIDER } from "@/lib/omnidrop/data";
import { shiftEndPhase } from "@/lib/omnidrop/shift-end";

/**
 * Bloque 7A: /api/rider-device/poll — GET with the rider device token
 * (x-omnidrop-device-token). Returns only order ids and states, never
 * customer data, addresses, phones or amounts:
 *   available  orders nobody claimed, from the moment the store accepts them
 *              (newest first, up to 50)
 *   assigned   this rider's orders still open (up to 20)
 *
 * Bloque 7D: also the companion's heartbeat. Each call stamps
 * omnidrop_users.rider_device_seen_at and returns
 *   shift      { active, pausedUntil } from rider_shift (written by Pi Browser):
 *              active = on shift and not paused; the service sends GPS only then.
 *              R8: a shift with no report from Pi Browser for 8 h is not active.
 *              F6.2: a shift ends at its end time (rider_shift.endsAt)
 *              plus 2 min, or when its last open order closes.
 * F6.2: in the last 5 min of a shift (and after it) "available" is
 * empty, so the phone never rings for orders the rider can no longer take.
 * v1.5.1: nor with as many open orders as a rider may have (the alarm rings until it is answered).
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface PoolRow {
  id: string;
  created_at: string;
  payload: JsonRecord | null;
}

export async function GET(request: Request) {
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });
  const auth = await resolveRiderDevice(request, client);
  if ("response" in auth) return auth.response;
  const { riderId, uid, shift, did } = auth.device;
  const params = new URL(request.url).searchParams;
  const versionCode = Number(params.get("versionCode"));
  const versionName = params.get("versionName") ?? "";
  const reportsVersion = Number.isSafeInteger(versionCode) && versionCode > 0;

  const [pool, mine] = await Promise.all([
    client
      .from("omnidrop_orders")
      .select("id,created_at,payload")
      .in("status", CLAIMABLE_STATUSES)
      .is("claimed_by_rider_id", null)
      .order("created_at", { ascending: false })
      .limit(50),
    client
      .from("omnidrop_orders")
      .select("id,status")
      .eq("claimed_by_rider_id", riderId)
      .in("status", ["new", "preparing", "ready"])
      .order("updated_at", { ascending: false })
      .limit(20),
    // Bloque 7D: heartbeat; a failure here never blocks the poll.
    client.from(USERS_TABLE).update({ rider_device_seen_at: new Date().toISOString() })
      .eq("pi_uid", uid).eq("rider_device_id", did),
    // Private metadata outside the public shared-state allowlist. WebView link checks omit it.
    reportsVersion ? client.from("omnidrop_shared_state").upsert({
      key: `rider_version:${uid}`,
      value: { did, versionCode, versionName: /^\d+\.\d+\.\d+$/.test(versionName) ? versionName : null },
    }, { onConflict: "key" }) : null,
  ]);
  if (pool.error) return supabaseFailure(pool.status, pool.error.code);
  if (mine.error) return supabaseFailure(mine.status, mine.error.code);

  // Bloque 7A: the payload is read here only to skip claimed orders; it never leaves.
  const available = (pool.data as PoolRow[])
    .filter((row) => row.payload?.claimed !== true && !text(row.payload?.claimedByRiderId))
    .map((row) => ({ id: row.id, createdAt: Date.parse(row.created_at) }));
  const assigned = (mine.data as { id: string; status: string }[]).map((row) => ({ id: row.id, status: row.status }));
  const endsAt = shift && typeof shift === "object" ? (shift as JsonRecord).endsAt : null;
  const now = Date.now();
  const state = shiftActive(shift, now, assigned.length > 0);
  const pending = (shift as JsonRecord | null)?.pausePending === true;
  const takesOrders = !pending && state.pausedUntil === null && assigned.length < MAX_OPEN_ORDERS_PER_RIDER &&
    shiftEndPhase(typeof endsAt === "number" ? endsAt : null, now) === "open";
  return reply(200, {
    ok: true,
    riderId,
    shift: state,
    available: takesOrders ? available : [],
    assigned,
  });
}
