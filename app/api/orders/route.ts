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
  isStaff,
  isStatus,
  readBody,
  readSecrets,
  reply,
  resolveActor,
  storeSecrets,
  stripSecrets,
  supabaseFailure,
  text,
  toClientRow,
  toColumns,
  type Actor,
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
 * Callers (Bloque 4B):
 * - demo sync key (header x-omnidrop-sync-token, only while demo sync is on):
 *   "demo_sync", sees and changes every order, as in the ?sync= test;
 * - verified Pi session cookie ("pi:<uid>"), with its role from
 *   omnidrop_users: a customer sees and changes only its own orders
 *   (customer_uid), a merchant only its store's (actor_id = storeId), a
 *   rider the ready unclaimed orders and its own, staff reads all and
 *   admin/moderator change any. Only customers (and admin/moderator) create.
 * updated_by records the caller on every write.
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

/** Admin and moderator sessions may change any order. */
function isManager(actor: Actor): boolean {
  return actor.kind === "pi" && (actor.role === "admin" || actor.role === "moderator");
}

/** Orders a caller may see. */
function visibleTo(actor: Actor, row: OrderRow): boolean {
  if (actor.kind === "demo_sync" || isStaff(actor)) return true;
  const order = row.payload ?? {};
  if (actor.role === "customer") return Boolean(row.customer_uid) && row.customer_uid === actor.uid;
  if (!actor.actorId) return false;
  if (actor.role === "merchant") return order.storeId === actor.actorId;
  if (actor.role === "rider") {
    const holder = text(order.claimedByRiderId);
    if (holder) return holder === actor.actorId;
    return order.status === "ready" && order.claimed !== true;
  }
  return false;
}

/** Whether a caller may change this order (the transition rules apply on top). */
function mayUpdate(actor: Actor, row: OrderRow, next: JsonRecord): boolean {
  if (actor.kind === "demo_sync" || isManager(actor)) return true;
  const previous = row.payload ?? {};
  if (actor.role === "customer") return Boolean(row.customer_uid) && row.customer_uid === actor.uid;
  if (!actor.actorId) return false;
  if (actor.role === "merchant") return previous.storeId === actor.actorId;
  if (actor.role === "rider") {
    const holder = text(previous.claimedByRiderId);
    // Own order (including releasing it), or claiming a free ready order for itself.
    if (holder) return holder === actor.actorId;
    return previous.status === "ready" && text(next.claimedByRiderId) === actor.actorId;
  }
  return false;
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
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });
  const auth = await resolveActor(request, client);
  if ("response" in auth) return auth.response;
  const { actor } = auth;
  if (actor.kind === "pi" && !isStaff(actor) && actor.role !== "customer" && !actor.actorId) {
    return reply(403, { ok: false, reason: "role_not_linked" });
  }

  const since = new Date(Date.now() - RECENT_MS).toISOString();
  let query = client
    .from("omnidrop_orders")
    .select(ROW_COLUMNS)
    .not("payload", "is", null)
    .or(`status.in.(new,preparing,ready),created_at.gte.${since}`);
  // Narrow in the database where a column says it; visibleTo() checks every row.
  if (actor.kind === "pi" && actor.role === "customer") query = query.eq("customer_uid", actor.uid);
  if (actor.kind === "pi" && actor.role === "merchant" && actor.actorId) {
    query = query.eq("store_id", actor.actorId);
  }
  const { data, error, status } = await query.order("created_at", { ascending: false }).limit(LIST_LIMIT);
  if (error) return supabaseFailure(status, error.code);
  const rows = (data as OrderRow[]).filter((row) => visibleTo(actor, row));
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
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });
  const auth = await resolveActor(request, client);
  if ("response" in auth) return auth.response;
  const { actor } = auth;
  if (actor.kind === "pi" && actor.role !== "customer" && !isManager(actor)) {
    return reply(403, { ok: false, reason: "role_forbidden" });
  }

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
  // A Pi session always orders as itself.
  const order = actor.kind === "pi" ? { ...checked.order, customer: `@${actor.username}` } : checked.order;

  const { data, error, status } = await client
    .from("omnidrop_orders")
    .insert({
      ...toColumns(stampCreation(order, Date.now()), actor.label),
      customer_uid: actor.kind === "pi" ? actor.uid : null,
    })
    .select(ROW_COLUMNS)
    .single();
  if (error) {
    if (error.code === "23505") {
      // Already created (by this or another device): return the stored one if visible.
      const current = await fetchCurrent(client, id);
      const visible = current && visibleTo(actor, current) ? current : null;
      const stored = visible ? await fetchSecretRow(client, id) : null;
      return reply(409, {
        ok: false,
        reason: "already_exists",
        order: visible && toClientRow(visible, stored?.row ?? null),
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
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });
  const auth = await resolveActor(request, client);
  if ("response" in auth) return auth.response;
  const { actor } = auth;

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
  if (!visibleTo(actor, current) && !isManager(actor)) return reply(404, { ok: false, reason: "not_found" });
  if (!mayUpdate(actor, current, checked.order)) return reply(403, { ok: false, reason: "role_forbidden" });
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
    // Only the store side issues a pickup code.
    if (actor.kind === "pi" && actor.role !== "merchant" && !isManager(actor)) {
      return reply(403, { ok: false, reason: "role_forbidden" });
    }
    const saved = await storeSecrets(client, id, pickupCode);
    if (!saved.ok) return reply(503, { ok: false, reason: "custody_store_unavailable", table: SECRETS_TABLE });
    secretRow = saved.row;
  }

  // Compare-and-set: only writes if updated_at is still the version read.
  const next = current.payload ? stampUpdate(previous, checked.order, Date.now()) : checked.order;
  const { id: _id, created_at: _createdAt, ...columns } = toColumns(next, actor.label);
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
