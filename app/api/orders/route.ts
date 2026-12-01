import { getSupabaseAdminClient } from "@/lib/supabase/server";
import {
  ID_PATTERN,
  ROW_COLUMNS,
  SECRETS_TABLE,
  fetchCurrent,
  fetchSecretRow,
  fetchSecretRows,
  finite,
  isRecord,
  isStatus,
  readBody,
  readSecrets,
  rejectWithoutSyncToken,
  reply,
  storeSecrets,
  stripSecrets,
  supabaseFailure,
  text,
  toClientRow,
  toColumns,
  type CustodySecrets,
  type JsonRecord,
  type OrderRow,
  type OrderStatus,
} from "./shared";

/**
 * /api/orders — shared orders for the multi-device test (Fase 5 + Bloque 2).
 *
 * GET   active and recent orders (last 24 h), without custody secrets.
 * POST  { order, secrets }           creates an order (status "new"; a
 *                                    mandado may arrive "ready").
 * PATCH { order, baseUpdatedAt,      updates it only if nobody changed it
 *         pickupCode? }              since baseUpdatedAt (else 409 + current).
 *
 * Pickup and delivery are not accepted here: they go through
 * /api/orders/custody, which checks the PIN or QR on the server.
 * Pickup PIN, pickup QR token and delivery PIN are stored hashed in
 * omnidrop_order_secrets and never returned. Key times (createdAt,
 * claimedAt, deliveredAt, event times, updated_at) come from the server clock.
 *
 * Access needs the shared test key (header x-omnidrop-sync-token, server
 * variable OMNIDROP_SYNC_TOKEN). It is NOT production authorization: there is
 * no verified Pi identity on the server yet (Bloque 3).
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const STATUS_RANK: Record<OrderStatus, number> = {
  new: 0,
  preparing: 1,
  ready: 2,
  delivered: 3,
  cancelled: 3,
};
const MAX_PAYLOAD_CHARS = 64_000;
const RECENT_MS = 24 * 60 * 60 * 1000;
const LIST_LIMIT = 150;

/**
 * Shape checks shared by POST and PATCH. Returns the order without "mine"
 * and without custody secrets; secrets sent inside the order by an older
 * client are returned apart.
 */
function validateOrder(
  value: unknown,
): { order: JsonRecord; inlineSecrets: CustodySecrets | null } | { reason: string } {
  if (!isRecord(value)) return { reason: "invalid_order" };
  if (typeof value.id !== "string" || !ID_PATTERN.test(value.id)) return { reason: "invalid_id" };
  if (typeof value.storeId !== "string" || !value.storeId) return { reason: "invalid_store" };
  if (typeof value.customer !== "string" || !value.customer.trim()) return { reason: "invalid_customer" };
  if (typeof value.address !== "string") return { reason: "invalid_address" };
  if (typeof value.items !== "string") return { reason: "invalid_items" };
  if (finite(value.total, 0) === null) return { reason: "invalid_total" };
  if (!isStatus(value.status)) return { reason: "invalid_status" };
  if (finite(value.createdAt, 0) === null) return { reason: "invalid_created_at" };
  // "mine" only means "created on this device"; each device decides it.
  const { mine: _mine, ...rest } = value;
  const order = stripSecrets(rest);
  if (JSON.stringify(order).length > MAX_PAYLOAD_CHARS) return { reason: "order_too_large" };
  return { order, inlineSecrets: readSecrets(value) };
}

/**
 * Creation rule: only a fresh order. Store orders start "new"; a mandado
 * (isCourier) skips the store and may start "ready" (founder decision,
 * Bloque 2), but never claimed, picked up or delivered.
 */
function creationError(order: JsonRecord): string | null {
  const fresh =
    order.claimed !== true &&
    order.pickedUp !== true &&
    !text(order.claimedByRiderId) &&
    !text(order.riderId) &&
    order.deliveredAt === undefined &&
    (!Array.isArray(order.previousRiderAssignments) || order.previousRiderAssignments.length === 0);
  if (!fresh) return "only_new_orders";
  if (order.status === "new") return null;
  if (order.status === "ready" && order.isCourier === true) return null;
  return "only_new_orders";
}

/** Server clock for a new order: creation time and the times of its events. */
function stampCreation(order: JsonRecord, now: number): JsonRecord {
  const nowIso = new Date(now).toISOString();
  const { claimedAt: _claimedAt, deliveredAt: _deliveredAt, ...rest } = order;
  return {
    ...rest,
    createdAt: now,
    events: Array.isArray(order.events)
      ? order.events.map((event) => (isRecord(event) ? { ...event, timestamp: nowIso } : event))
      : [],
  };
}

/**
 * Server-side transition rules between the stored order and the update:
 * no going back in status, finished orders stay finished, price, store and
 * customer are fixed, a rider cannot take an order another rider holds, and
 * pickup or delivery only happen through /api/orders/custody.
 */
function checkTransition(previous: JsonRecord, next: JsonRecord): string | null {
  if (!isStatus(previous.status) || !isStatus(next.status)) return "invalid_status";
  const finished = previous.status === "delivered" || previous.status === "cancelled";
  if (finished && next.status !== previous.status) return "order_finished";
  if (STATUS_RANK[next.status] < STATUS_RANK[previous.status]) return "status_backwards";
  if (next.total !== previous.total) return "price_locked";
  if (next.storeId !== previous.storeId) return "store_locked";
  if (next.customer !== previous.customer) return "customer_locked";
  const heldBy = text(previous.claimedByRiderId);
  const claimedBy = text(next.claimedByRiderId);
  if (heldBy && claimedBy && claimedBy !== heldBy) return "rider_conflict";
  if (next.status === "delivered" && previous.status !== "delivered") return "custody_required";
  if (next.pickedUp === true && previous.pickedUp !== true) return "custody_required";
  if (previous.pickedUp === true && next.pickedUp !== true) return "custody_locked";
  return null;
}

/**
 * Server clock on an update: creation and delivery times stay as stored,
 * a new claim gets the server time, and events added by this update get the
 * server time (earlier events stay as stored).
 */
function stampUpdate(previous: JsonRecord, next: JsonRecord, now: number): JsonRecord {
  const nowIso = new Date(now).toISOString();
  const previousEvents = Array.isArray(previous.events) ? previous.events : [];
  const nextEvents = Array.isArray(next.events) ? next.events : [];
  const added = nextEvents
    .slice(previousEvents.length)
    .map((event) => (isRecord(event) ? { ...event, timestamp: nowIso } : event));

  const {
    claimedAt: _claimedAt,
    deliveredAt: _deliveredAt,
    riderPerformanceBonusPi: _bonus,
    ...rest
  } = next;
  const stamped: JsonRecord = {
    ...rest,
    createdAt: previous.createdAt,
    events: [...previousEvents, ...added],
  };
  if (previous.deliveredAt !== undefined) stamped.deliveredAt = previous.deliveredAt;
  if (previous.riderPerformanceBonusPi !== undefined) {
    stamped.riderPerformanceBonusPi = previous.riderPerformanceBonusPi;
  }
  if (next.claimedAt !== undefined) {
    const sameClaim =
      next.claimed === true &&
      previous.claimed === true &&
      text(next.riderId) === text(previous.riderId) &&
      previous.claimedAt !== undefined;
    stamped.claimedAt = sameClaim ? previous.claimedAt : now;
  }
  return stamped;
}

export async function GET(request: Request) {
  const rejected = rejectWithoutSyncToken(request);
  if (rejected) return rejected;
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });

  const since = new Date(Date.now() - RECENT_MS).toISOString();
  const { data, error, status } = await client
    .from("omnidrop_orders")
    .select(ROW_COLUMNS)
    .not("payload", "is", null)
    .or(`status.in.(new,preparing,ready),created_at.gte.${since}`)
    .order("created_at", { ascending: false })
    .limit(LIST_LIMIT);
  if (error) return supabaseFailure(status, error.code);
  const rows = data as OrderRow[];
  const secrets = await fetchSecretRows(
    client,
    rows.map((row) => row.id),
  );
  return reply(200, {
    ok: true,
    orders: rows.map((row) => toClientRow(row, secrets.get(row.id) ?? null)),
  });
}

export async function POST(request: Request) {
  const rejected = rejectWithoutSyncToken(request);
  if (rejected) return rejected;
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });

  const body = await readBody(request);
  const checked = validateOrder(body?.order);
  if ("reason" in checked) return reply(422, { ok: false, reason: checked.reason });
  const creation = creationError(checked.order);
  if (creation) return reply(400, { ok: false, reason: creation });
  const sentSecrets = readSecrets(body?.secrets);
  if (sentSecrets === null || checked.inlineSecrets === null) {
    return reply(422, { ok: false, reason: "invalid_secrets" });
  }
  const secrets = { ...checked.inlineSecrets, ...sentSecrets };
  const id = checked.order.id as string;

  const { data, error, status } = await client
    .from("omnidrop_orders")
    .insert(toColumns(stampCreation(checked.order, Date.now())))
    .select(ROW_COLUMNS)
    .single();
  if (error) {
    if (error.code === "23505") {
      // Already created (by this or another device): return the stored one.
      const current = await fetchCurrent(client, id);
      const stored = current ? await fetchSecretRow(client, id) : null;
      return reply(409, {
        ok: false,
        reason: "already_exists",
        order: current && toClientRow(current, stored?.row ?? null),
      });
    }
    return supabaseFailure(status, error.code);
  }

  const saved = await storeSecrets(client, id, secrets);
  if (!saved.ok) {
    // Without its secrets the order could be picked up or delivered with any
    // code: undo the creation and let the device retry.
    await client.from("omnidrop_orders").delete().eq("id", id);
    return reply(503, { ok: false, reason: "custody_store_unavailable", table: SECRETS_TABLE });
  }
  return reply(201, { ok: true, order: toClientRow(data as OrderRow, saved.row) });
}

export async function PATCH(request: Request) {
  const rejected = rejectWithoutSyncToken(request);
  if (rejected) return rejected;
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });

  const body = await readBody(request);
  const checked = validateOrder(body?.order);
  if ("reason" in checked) return reply(422, { ok: false, reason: checked.reason });
  const baseUpdatedAt = text(body?.baseUpdatedAt);
  if (!baseUpdatedAt) return reply(422, { ok: false, reason: "missing_base_version" });
  const pickupCode = readSecrets(body?.pickupCode, ["pickupPin", "pickupQrToken"]);
  if (pickupCode === null) return reply(422, { ok: false, reason: "invalid_secrets" });

  const id = checked.order.id as string;
  const current = await fetchCurrent(client, id);
  if (!current) {
    const probe = await client.from("omnidrop_orders").select("id").limit(1);
    if (probe.error) return supabaseFailure(probe.status, probe.error.code);
    return reply(404, { ok: false, reason: "not_found" });
  }
  const stored = await fetchSecretRow(client, id);
  const currentRow = () => toClientRow(current, stored.row);
  if (current.updated_at !== baseUpdatedAt) {
    return reply(409, { ok: false, reason: "conflict", order: currentRow() });
  }
  const previous = current.payload ?? {};
  const transitionError = current.payload ? checkTransition(previous, checked.order) : null;
  if (transitionError) {
    return reply(422, { ok: false, reason: transitionError, order: currentRow() });
  }

  // A store device that never saw the customer's pickup code issues its own
  // when it accepts the order (new → preparing), and only then.
  let secretRow = stored.row;
  if (pickupCode.pickupPin || pickupCode.pickupQrToken) {
    const accepting =
      previous.status === "new" && checked.order.status === "preparing" && previous.isCourier !== true;
    if (!accepting) return reply(422, { ok: false, reason: "pickup_code_locked", order: currentRow() });
    const saved = await storeSecrets(client, id, pickupCode);
    if (!saved.ok) return reply(503, { ok: false, reason: "custody_store_unavailable", table: SECRETS_TABLE });
    secretRow = saved.row;
  }

  // Compare-and-set: only writes if updated_at is still the version read.
  const next = current.payload ? stampUpdate(previous, checked.order, Date.now()) : checked.order;
  const { id: _id, created_at: _createdAt, ...columns } = toColumns(next);
  const { data, error, status } = await client
    .from("omnidrop_orders")
    .update(columns)
    .eq("id", id)
    .eq("updated_at", baseUpdatedAt)
    .select(ROW_COLUMNS)
    .maybeSingle();
  if (error) return supabaseFailure(status, error.code);
  if (!data) {
    const latest = await fetchCurrent(client, id);
    return reply(409, { ok: false, reason: "conflict", order: latest && toClientRow(latest, secretRow) });
  }
  return reply(200, { ok: true, order: toClientRow(data as OrderRow, secretRow) });
}
