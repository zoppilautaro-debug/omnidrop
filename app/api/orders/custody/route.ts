import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { deliveryLedgerEntries, recordLedgerEntries } from "@/lib/omnidrop/ledger-server";
import { affordableBonusPi } from "@/lib/omnidrop/pricing";
import {
  ID_PATTERN,
  ROW_COLUMNS,
  SECRETS_TABLE,
  checkSecret,
  fetchCurrent,
  fetchSecretRow,
  finite,
  hasSecret,
  readBody,
  reply,
  resolveActor,
  supabaseFailure,
  text,
  toClientRow,
  toColumns,
  type JsonRecord,
  type OrderRow,
  type Actor,
  type SecretRow,
} from "../shared";

/**
 * POST /api/orders/custody — pickup and delivery checked on the server (Bloque 2).
 *
 * { orderId, action: "pickup", riderId, pin?, qrToken? }
 * { orderId, action: "deliver", riderId, pin?, performanceBonusPi? }
 *
 * The PIN or QR the rider typed is compared with the hash stored in
 * omnidrop_order_secrets. Wrong code → 403 (order unchanged). Wrong state
 * (not ready, not claimed by this rider, already picked up…) → 409 with the
 * current order. On success the order advances with the server time.
 *
 * Callers (Bloque 3): the demo sync key ("demo_sync", any riderId, as in the
 * ?sync= test) or a verified Pi session ("pi:<uid>"), which must have the
 * rider role linked to that same riderId. The caller is recorded in
 * omnidrop_orders.updated_by.
 *
 * Attempt limit (Bloque 3): 5 tries per order and kind (pickup / delivery);
 * the 6th within 15 minutes of the last try → 429. A correct code resets it.
 *
 * Ledger (Bloque 5): a delivery records once, in omnidrop_ledger, what is
 * owed to the store, the rider and OmniDrop, and the $OMNI credits.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_WRITE_ATTEMPTS = 3;
const MAX_CODE_ATTEMPTS = 5;
const LOCK_SECONDS = 15 * 60;
/** R4: highest punctuality bonus of the rider levels (platinum, rider-view.tsx). */
const MAX_BONUS_PI = 0.2;

type CustodyAction = "pickup" | "deliver";

function stateError(order: JsonRecord, action: CustodyAction, riderId: string): string | null {
  if (order.status !== "ready" || order.claimed !== true) return "not_ready_for_custody";
  if (text(order.riderId) !== riderId) return "rider_mismatch";
  const holder = text(order.claimedByRiderId);
  if (holder && holder !== riderId) return "rider_mismatch";
  if (action === "pickup" && order.pickedUp === true) return "already_picked_up";
  if (action === "deliver" && order.pickedUp !== true) return "not_picked_up";
  return null;
}

/**
 * Pickup: at least one credential, and every credential sent must exist on
 * the order and match (same rule as the local demo). Delivery: an order with
 * a delivery PIN needs that PIN; older orders without one keep the old rule.
 */
function credentialsValid(
  secrets: SecretRow | null,
  orderId: string,
  action: CustodyAction,
  pin: string,
  qrToken: string,
): boolean {
  if (action === "pickup") {
    if (!pin && !qrToken) return false;
    if (pin && checkSecret(secrets, orderId, "pickupPin", pin) !== "match") return false;
    if (qrToken && checkSecret(secrets, orderId, "pickupQrToken", qrToken) !== "match") return false;
    return true;
  }
  if (!hasSecret(secrets, "deliveryPin")) return true;
  return Boolean(pin) && checkSecret(secrets, orderId, "deliveryPin", pin) === "match";
}

function advance(
  order: JsonRecord,
  action: CustodyAction,
  riderId: string,
  now: number,
  bonusPi: number,
  withDeliveryPin: boolean,
): JsonRecord {
  const events = Array.isArray(order.events) ? order.events : [];
  const timestamp = new Date(now).toISOString();
  if (action === "pickup") {
    return {
      ...order,
      pickedUp: true,
      events: [
        ...events,
        { status: "picked_up", actor: `rider_${riderId}`, timestamp, note: "Pickup verified by the server." },
      ],
    };
  }
  return {
    ...order,
    status: "delivered",
    deliveredAt: now,
    riderPerformanceBonusPi: affordableBonusPi(order, bonusPi),
    events: [
      ...events,
      {
        status: "delivered",
        actor: `rider_${riderId}`,
        timestamp,
        note: withDeliveryPin
          ? "Delivery verified by the server with the customer PIN."
          : "Delivered without PIN (order created before delivery PINs).",
      },
    ],
  };
}

/**
 * A Pi session may only act as the rider its account is linked to.
 * Bloque 6C: the admin (founder) runs the Rider console on Pi Testnet for any
 * rider; the pickup code and the delivery PIN are still checked as always.
 */
function roleError(actor: Actor, riderId: string): string | null {
  if (actor.kind === "demo_sync") return null;
  if (actor.role === "admin") return null;
  if (actor.role !== "rider") return "role_forbidden";
  if (!actor.actorId) return "role_not_linked";
  return actor.actorId === riderId ? null : "rider_mismatch";
}

export async function POST(request: Request) {
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });
  const auth = await resolveActor(request, client);
  if ("response" in auth) return auth.response;
  const { actor } = auth;

  const body = await readBody(request);
  const orderId = text(body?.orderId);
  const action = body?.action;
  const riderId = text(body?.riderId);
  if (!orderId || !ID_PATTERN.test(orderId)) return reply(422, { ok: false, reason: "invalid_id" });
  if (action !== "pickup" && action !== "deliver") return reply(422, { ok: false, reason: "invalid_action" });
  if (!riderId || riderId.length > 80) return reply(422, { ok: false, reason: "invalid_rider" });
  const forbidden = roleError(actor, riderId);
  if (forbidden) return reply(403, { ok: false, reason: forbidden });
  const pin = typeof body?.pin === "string" ? body.pin.trim() : "";
  const qrToken = typeof body?.qrToken === "string" ? body.qrToken.trim() : "";
  if (pin.length > 16 || qrToken.length > 200) return reply(422, { ok: false, reason: "invalid_credentials" });
  // R4: the punctuality bonus goes from 0 to platinum (0.2 π); more is cut, never refused.
  const bonusPi = Math.min(MAX_BONUS_PI, finite(body?.performanceBonusPi, 0) ?? 0);

  const stored = await fetchSecretRow(client, orderId);
  // Fail closed: without the secrets table a delivery would need no PIN.
  if (stored.failed) return reply(503, { ok: false, reason: "custody_store_unavailable", table: SECRETS_TABLE });

  let current = await fetchCurrent(client, orderId);
  if (!current?.payload) return reply(404, { ok: false, reason: "not_found" });
  const problem = stateError(current.payload, action, riderId);
  if (problem) return reply(409, { ok: false, reason: problem, order: toClientRow(current, stored.row) });

  // Attempt limit: every code check reserves one try first (atomic in the
  // database), so parallel requests cannot go past the limit.
  const codeChecked = action === "pickup" || hasSecret(stored.row, "deliveryPin");
  const kind = action === "pickup" ? "pickup" : "delivery";
  let attempt = 0;
  if (codeChecked) {
    const { data, error } = await client.rpc("omnidrop_custody_attempt", { p_order_id: orderId, p_kind: kind });
    if (error || typeof data !== "number") {
      return reply(503, { ok: false, reason: "attempt_limit_unavailable" });
    }
    attempt = data;
    if (attempt === 0) {
      const locked = reply(429, { ok: false, reason: "too_many_attempts", retryAfterSeconds: LOCK_SECONDS });
      locked.headers.set("Retry-After", String(LOCK_SECONDS));
      return locked;
    }
  }
  if (!credentialsValid(stored.row, orderId, action, pin, qrToken)) {
    return reply(403, {
      ok: false,
      reason: "invalid_credentials",
      ...(attempt > 0 ? { attemptsLeft: Math.max(0, MAX_CODE_ATTEMPTS - attempt) } : {}),
    });
  }
  if (codeChecked) {
    // Right code: the counter starts again.
    await client
      .from(SECRETS_TABLE)
      .update(kind === "pickup" ? { pickup_attempts: 0 } : { delivery_attempts: 0 })
      .eq("order_id", orderId);
  }

  for (let write = 0; write < MAX_WRITE_ATTEMPTS; write += 1) {
    if (write > 0) {
      // Someone changed the order meanwhile: read it again and re-check its state.
      current = await fetchCurrent(client, orderId);
      if (!current?.payload) return reply(404, { ok: false, reason: "not_found" });
      const changed = stateError(current.payload, action, riderId);
      if (changed) return reply(409, { ok: false, reason: changed, order: toClientRow(current, stored.row) });
    }
    const next = advance(
      current.payload,
      action,
      riderId,
      Date.now(),
      bonusPi,
      hasSecret(stored.row, "deliveryPin"),
    );
    const { id: _id, created_at: _createdAt, ...columns } = toColumns(next, actor.label);
    const { data, error, status } = await client
      .from("omnidrop_orders")
      .update(columns)
      .eq("id", orderId)
      .eq("updated_at", current.updated_at)
      .select(ROW_COLUMNS)
      .maybeSingle();
    if (error) return supabaseFailure(status, error.code);
    if (data) {
      if (action === "deliver") {
        const deliveredAt = typeof next.deliveredAt === "number" ? next.deliveredAt : Date.now();
        await recordLedgerEntries(client, deliveryLedgerEntries(next, current.customer_uid, deliveredAt, actor.label));
      }
      return reply(200, { ok: true, order: toClientRow(data as OrderRow, stored.row) });
    }
  }
  const latest = await fetchCurrent(client, orderId);
  return reply(409, { ok: false, reason: "conflict", order: latest && toClientRow(latest, stored.row) });
}
