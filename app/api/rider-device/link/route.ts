import { randomUUID } from "node:crypto";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import {
  ID_PATTERN,
  USERS_TABLE,
  isMissingColumn,
  readBody,
  reply,
  resolveActor,
  signRiderDevice,
  supabaseFailure,
  text,
} from "@/app/api/orders/shared";

/**
 * Bloque 7A: /api/rider-device/link — POST with a Pi session (cookie or
 * Bearer) returns a rider device token for the Android companion, which
 * cannot log in with Pi. A rider gets a token for its own rider id; an admin
 * sends { riderId } and may link any rider. Demo sync is refused.
 *
 * Bloque 7C: the token is persistent. Its random did is stored as the
 * caller's omnidrop_users.rider_device_id, so linking again revokes the
 * previous phone. Response: { ok, token, riderId, expiresAt: null }.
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

  const did = randomUUID();
  const token = signRiderDevice({ kind: "rider_device", uid: actor.uid, riderId, did });
  if (!token) return reply(503, { ok: false, reason: "session_secret_missing" });
  // Bloque 7C: replacing the stored did revokes any phone linked before.
  const { error, status } = await client
    .from(USERS_TABLE)
    .update({ rider_device_id: did, rider_device_linked_at: new Date().toISOString(), rider_device_seen_at: null })
    .eq("pi_uid", actor.uid);
  if (isMissingColumn(error?.code)) return reply(503, { ok: false, reason: "schema_update_required" });
  if (error) return supabaseFailure(status, error.code);
  return reply(200, { ok: true, token, riderId, expiresAt: null });
}
