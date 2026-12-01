import { getSupabaseAdminClient } from "@/lib/supabase/server";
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
  rejectWithoutSyncToken,
  reply,
  supabaseFailure,
  text,
  toClientRow,
  toColumns,
  type JsonRecord,
  type OrderRow,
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
 * Still the shared test key, not a verified Pi identity (Bloque 3): anyone
 * with the key can send a riderId, but nobody can skip the PIN/QR anymore.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_ATTEMPTS = 3;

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
    riderPerformanceBonusPi: Math.round(bonusPi * 100) / 100,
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

export async function POST(request: Request) {
  const rejected = rejectWithoutSyncToken(request);
  if (rejected) return rejected;
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });

  const body = await readBody(request);
  const orderId = text(body?.orderId);
  const action = body?.action;
  const riderId = text(body?.riderId);
  if (!orderId || !ID_PATTERN.test(orderId)) return reply(422, { ok: false, reason: "invalid_id" });
  if (action !== "pickup" && action !== "deliver") return reply(422, { ok: false, reason: "invalid_action" });
  if (!riderId || riderId.length > 80) return reply(422, { ok: false, reason: "invalid_rider" });
  const pin = typeof body?.pin === "string" ? body.pin.trim() : "";
  const qrToken = typeof body?.qrToken === "string" ? body.qrToken.trim() : "";
  if (pin.length > 16 || qrToken.length > 200) return reply(422, { ok: false, reason: "invalid_credentials" });
  const bonusPi = finite(body?.performanceBonusPi, 0) ?? 0;

  const stored = await fetchSecretRow(client, orderId);
  // Fail closed: without the secrets table a delivery would need no PIN.
  if (stored.failed) return reply(503, { ok: false, reason: "custody_store_unavailable", table: SECRETS_TABLE });

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const current = await fetchCurrent(client, orderId);
    if (!current?.payload) return reply(404, { ok: false, reason: "not_found" });
    const problem = stateError(current.payload, action, riderId);
    if (problem) return reply(409, { ok: false, reason: problem, order: toClientRow(current, stored.row) });
    if (!credentialsValid(stored.row, orderId, action, pin, qrToken)) {
      return reply(403, { ok: false, reason: "invalid_credentials" });
    }

    const next = advance(
      current.payload,
      action,
      riderId,
      Date.now(),
      bonusPi,
      hasSecret(stored.row, "deliveryPin"),
    );
    const { id: _id, created_at: _createdAt, ...columns } = toColumns(next);
    const { data, error, status } = await client
      .from("omnidrop_orders")
      .update(columns)
      .eq("id", orderId)
      .eq("updated_at", current.updated_at)
      .select(ROW_COLUMNS)
      .maybeSingle();
    if (error) return supabaseFailure(status, error.code);
    if (data) return reply(200, { ok: true, order: toClientRow(data as OrderRow, stored.row) });
    // Someone changed the order meanwhile: read it again and re-check.
  }
  const latest = await fetchCurrent(client, orderId);
  return reply(409, { ok: false, reason: "conflict", order: latest && toClientRow(latest, stored.row) });
}
