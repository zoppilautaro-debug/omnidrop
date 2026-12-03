import { getSupabaseAdminClient } from "@/lib/supabase/server";
import {
  ID_PATTERN,
  RIDER_DEVICE_TTL_SECONDS,
  readBody,
  reply,
  resolveActor,
  signRiderDevice,
  text,
} from "@/app/api/orders/shared";

/**
 * Bloque 7A: /api/rider-device/link — POST with a Pi session (cookie or
 * Bearer) returns a 12 h rider device token for the Android companion,
 * which cannot log in with Pi. A rider gets a token for its own rider id;
 * an admin sends { riderId } and may link any rider. Demo sync is refused.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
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
    riderId = text((await readBody(request))?.riderId) ?? "";
    if (!ID_PATTERN.test(riderId)) return reply(422, { ok: false, reason: "invalid_rider" });
  } else {
    return reply(403, { ok: false, reason: "role_forbidden" });
  }

  const exp = Math.floor(Date.now() / 1000) + RIDER_DEVICE_TTL_SECONDS;
  const token = signRiderDevice({ kind: "rider_device", uid: actor.uid, riderId, exp });
  if (!token) return reply(503, { ok: false, reason: "session_secret_missing" });
  return reply(200, { ok: true, token, riderId, expiresAt: exp * 1000 });
}
