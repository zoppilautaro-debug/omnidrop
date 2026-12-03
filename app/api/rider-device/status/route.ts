import { getSupabaseAdminClient } from "@/lib/supabase/server";
import {
  ID_PATTERN,
  USERS_TABLE,
  isMissingColumn,
  reply,
  resolveActor,
  supabaseFailure,
} from "@/app/api/orders/shared";

/**
 * Bloque 7C: /api/rider-device/status — GET with a Pi session. A rider asks
 * about its own rider id; an admin sends ?riderId=. Response:
 *   { ok, riderId, linked, lastSeenAt, online, schemaUpdateRequired? }
 * linked      the caller has a phone linked (omnidrop_users.rider_device_id)
 * lastSeenAt  ms of the rider's last position sent by a phone (updated_by "device:")
 * online      lastSeenAt within the last 120 s
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const ONLINE_WINDOW_MS = 120 * 1000;

export async function GET(request: Request) {
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });
  const auth = await resolveActor(request, client);
  if ("response" in auth) return auth.response;
  const actor = auth.actor;
  if (actor.kind !== "pi") return reply(403, { ok: false, reason: "pi_session_required" });

  let riderId: string;
  if (actor.role === "rider") {
    if (!actor.actorId) return reply(403, { ok: false, reason: "role_not_linked" });
    riderId = actor.actorId;
  } else if (actor.role === "admin") {
    riderId = new URL(request.url).searchParams.get("riderId") ?? "";
    if (!ID_PATTERN.test(riderId)) return reply(422, { ok: false, reason: "invalid_rider" });
  } else {
    return reply(403, { ok: false, reason: "role_forbidden" });
  }

  const [device, location] = await Promise.all([
    client.from(USERS_TABLE).select("rider_device_id").eq("pi_uid", actor.uid).maybeSingle(),
    client
      .from("omnidrop_rider_locations")
      .select("updated_at,updated_by")
      .eq("rider_id", riderId)
      .maybeSingle(),
  ]);
  const schemaUpdateRequired = isMissingColumn(device.error?.code);
  if (device.error && !schemaUpdateRequired) return supabaseFailure(device.status, device.error.code);
  if (location.error) return supabaseFailure(location.status, location.error.code);

  const row = location.data as { updated_at: string; updated_by: string | null } | null;
  const seen = row?.updated_by?.startsWith("device:") ? Date.parse(row.updated_at) : NaN;
  const lastSeenAt = Number.isFinite(seen) ? seen : null;
  return reply(200, {
    ok: true,
    riderId,
    linked: Boolean((device.data as { rider_device_id: string | null } | null)?.rider_device_id),
    lastSeenAt,
    online: lastSeenAt !== null && Date.now() - lastSeenAt <= ONLINE_WINDOW_MS,
    ...(schemaUpdateRequired ? { schemaUpdateRequired: true } : {}),
  });
}
