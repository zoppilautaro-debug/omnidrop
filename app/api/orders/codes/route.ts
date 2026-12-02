import { getSupabaseAdminClient } from "@/lib/supabase/server";
import {
  ID_PATTERN,
  SECRETS_TABLE,
  fetchCurrent,
  reply,
  resolveActor,
  text,
  type Actor,
  type OrderRow,
} from "../shared";

/**
 * GET /api/orders/codes?orderId=...&role=merchant|customer — custody codes
 * for the side that shows them (Bloque 4B).
 *
 * - merchant side: pickup PIN + pickup QR token (never the delivery PIN).
 * - customer side: delivery PIN (never the pickup codes), plus the pickup
 *   codes of a mandado, where the customer is the sender who hands it over.
 * - riders never get codes: they type what the store or customer shows.
 *
 * Callers:
 * - demo sync key (only while demo sync is on): the side comes from ?role=
 *   (role=rider or anything else → 403), as in the ?sync= test.
 * - verified Pi session: merchant linked to the order's store (actor_id) gets
 *   the merchant side; the customer who created the order (customer_uid)
 *   gets the customer side; admin and moderator get the side they ask for.
 *   Anyone else (rider, support, other users) → 403.
 *
 * Orders created before Bloque 4B only have hashes: their codes cannot be
 * recovered (404 codes_unavailable).
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Side = "merchant" | "customer";

interface PlainCodes {
  pickup_pin: string | null;
  pickup_qr_token: string | null;
  delivery_pin: string | null;
}

/** Which side of the codes this caller may read, or null. */
function allowedSide(actor: Actor, requested: string | null, row: OrderRow): Side | null {
  const order = row.payload ?? {};
  if (actor.kind === "demo_sync") {
    return requested === "merchant" || requested === "customer" ? requested : null;
  }
  if (actor.role === "admin" || actor.role === "moderator") {
    return requested === "merchant" || requested === "customer" ? requested : null;
  }
  if (actor.role === "merchant") {
    if (requested !== null && requested !== "merchant") return null;
    return actor.actorId && order.storeId === actor.actorId ? "merchant" : null;
  }
  if (actor.role === "customer") {
    if (requested !== null && requested !== "customer") return null;
    return row.customer_uid && row.customer_uid === actor.uid ? "customer" : null;
  }
  return null;
}

export async function GET(request: Request) {
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });
  const auth = await resolveActor(request, client);
  if ("response" in auth) return auth.response;
  const { actor } = auth;

  const url = new URL(request.url);
  const orderId = text(url.searchParams.get("orderId"));
  const requested = text(url.searchParams.get("role"));
  if (!orderId || !ID_PATTERN.test(orderId)) return reply(422, { ok: false, reason: "invalid_id" });
  if (requested === "rider" || (actor.kind === "pi" && actor.role === "rider")) {
    return reply(403, { ok: false, reason: "role_forbidden" });
  }

  const current = await fetchCurrent(client, orderId);
  if (!current?.payload) return reply(404, { ok: false, reason: "not_found" });
  const side = allowedSide(actor, requested, current);
  if (!side) return reply(403, { ok: false, reason: "role_forbidden" });

  const { data, error } = await client
    .from(SECRETS_TABLE)
    .select("pickup_pin,pickup_qr_token,delivery_pin")
    .eq("order_id", orderId)
    .maybeSingle();
  if (error) return reply(503, { ok: false, reason: "custody_store_unavailable", table: SECRETS_TABLE });
  const codes = (data as PlainCodes | null) ?? null;

  const isCourier = current.payload.isCourier === true;
  const withPickup = side === "merchant" || isCourier;
  const withDelivery = side === "customer";
  const result = {
    ...(withPickup && codes?.pickup_pin ? { pickupPin: codes.pickup_pin } : {}),
    ...(withPickup && codes?.pickup_qr_token ? { pickupQrToken: codes.pickup_qr_token } : {}),
    ...(withDelivery && codes?.delivery_pin ? { deliveryPin: codes.delivery_pin } : {}),
  };
  if (Object.keys(result).length === 0) return reply(404, { ok: false, reason: "codes_unavailable" });
  return reply(200, { ok: true, orderId, side, ...result });
}
