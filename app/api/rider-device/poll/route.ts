import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { reply, resolveRiderDevice, supabaseFailure, text, type JsonRecord } from "@/app/api/orders/shared";

/**
 * Bloque 7A: /api/rider-device/poll — GET with the rider device token
 * (x-omnidrop-device-token). Returns only order ids and states, never
 * customer data, addresses, phones or amounts:
 *   available  ready orders nobody claimed (newest first, up to 50)
 *   assigned   this rider's orders still open (up to 20)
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
  const { riderId } = auth.device;

  const [pool, mine] = await Promise.all([
    client
      .from("omnidrop_orders")
      .select("id,created_at,payload")
      .eq("status", "ready")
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
  if (pool.error) return supabaseFailure(pool.status, pool.error.code);
  if (mine.error) return supabaseFailure(mine.status, mine.error.code);

  // Bloque 7A: the payload is read here only to skip claimed orders; it never leaves.
  const available = (pool.data as PoolRow[])
    .filter((row) => row.payload?.claimed !== true && !text(row.payload?.claimedByRiderId))
    .map((row) => ({ id: row.id, createdAt: Date.parse(row.created_at) }));
  const assigned = (mine.data as { id: string; status: string }[]).map((row) => ({ id: row.id, status: row.status }));
  return reply(200, { ok: true, riderId, available, assigned });
}
