import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { USERS_TABLE, reply, resolveRiderDevice } from "@/app/api/orders/shared";
import { riderOffers } from "../offers";

/**
 * Bloque 7A: /api/rider-device/poll — GET with the rider device token
 * (x-omnidrop-device-token). Returns only order ids and states, never
 * customer data, addresses, phones or amounts: available and assigned (riderOffers).
 *
 * Bloque 7D: also the companion's heartbeat. Each call stamps
 * omnidrop_users.rider_device_seen_at and returns
 *   shift      { active, pausedUntil } from rider_shift (written by Pi Browser):
 *              active = on shift and not paused; the service sends GPS only then.
 *              R8: a shift with no report from Pi Browser for 8 h is not active.
 *              F6.2: a shift ends at its end time (rider_shift.endsAt)
 *              plus 2 min, or when its last open order closes.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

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

  const [offers] = await Promise.all([
    riderOffers(client, riderId, shift),
    // Bloque 7D: heartbeat; a failure here never blocks the poll.
    client.from(USERS_TABLE).update({ rider_device_seen_at: new Date().toISOString() })
      .eq("pi_uid", uid).eq("rider_device_id", did),
    // Private metadata outside the public shared-state allowlist. WebView link checks omit it.
    reportsVersion ? client.from("omnidrop_shared_state").upsert({
      key: `rider_version:${uid}`,
      value: { did, versionCode, versionName: /^\d+\.\d+\.\d+$/.test(versionName) ? versionName : null },
    }, { onConflict: "key" }) : null,
  ]);
  if ("response" in offers) return offers.response;
  return reply(200, { ok: true, riderId, ...offers });
}
