import { isRecord, shiftActive, supabaseFailure, text, type AdminClient, type JsonRecord } from "@/app/api/orders/shared";
import { CLAIMABLE_STATUSES, MAX_OPEN_ORDERS_PER_RIDER } from "@/lib/omnidrop/data";
import { shiftEndPhase } from "@/lib/omnidrop/shift-end";

interface PoolRow {
  id: string;
  created_at: string;
  payload: JsonRecord | null;
}

/**
 * What waits for a rider: one rule for the two ways its phone asks, with the credential of the GPS
 * (/api/rider-device/poll) or with the session of its page (/api/device-alerts). Only ids and states:
 *   shift      { active, pausedUntil }, from omnidrop_users.rider_shift (shiftActive)
 *   available  orders nobody claimed, from the moment the store accepts them (newest first, up to 50).
 *              F6.2: empty in the last 5 min of a shift, so the phone never rings for what the rider can no longer
 *              take; v1.5.1: and with as many open orders as a rider may have
 *   assigned   its orders still open (up to 20)
 */
export async function riderOffers(client: AdminClient, riderId: string, saved: unknown) {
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
  ]);
  if (pool.error) return { response: supabaseFailure(pool.status, pool.error.code) };
  if (mine.error) return { response: supabaseFailure(mine.status, mine.error.code) };

  // Bloque 7A: the payload is read here only to skip claimed orders; it never leaves.
  const available = (pool.data as PoolRow[])
    .filter((row) => row.payload?.claimed !== true && !text(row.payload?.claimedByRiderId))
    .map((row) => ({ id: row.id, createdAt: Date.parse(row.created_at) }));
  const assigned = (mine.data as { id: string; status: string }[]).map((row) => ({ id: row.id, status: row.status }));
  const { endsAt, pausePending } = isRecord(saved) ? saved : ({} as JsonRecord);
  const now = Date.now();
  const shift = shiftActive(saved, now, assigned.length > 0);
  const takesOrders = pausePending !== true && shift.pausedUntil === null && assigned.length < MAX_OPEN_ORDERS_PER_RIDER &&
    shiftEndPhase(typeof endsAt === "number" ? endsAt : null, now) === "open";
  return { shift, available: takesOrders ? available : [], assigned };
}
