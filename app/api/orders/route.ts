import { availabilityFor } from "@/lib/omnidrop/store-availability";
import { readStoreOperations, unavailableStoreResponse } from "@/lib/omnidrop/store-availability-server";
import {
  CLAIMABLE_STATUSES,
  MAX_OPEN_ORDERS_PER_RIDER,
  ORDER_CHAT_MAX_LENGTH,
  ORDER_CHAT_MAX_MESSAGES,
  PREP_DELAY_EVENT_STATUS,
  RIDER_AT_STORE_EVENT_STATUS,
  RIDER_CONTACT_EVENT_STATUS,
} from "@/lib/omnidrop/data";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { recordLedgerEntry, refundLedgerEntry } from "@/lib/omnidrop/ledger-server";
import { isDemoLocalEnv, isMainnetBlocked } from "@/lib/system-config";
import {
  ROW_COLUMNS,
  SECRETS_TABLE,
  USERS_TABLE,
  ID_PATTERN,
  fetchCurrent,
  fetchSecretRow,
  fetchSecretRows,
  isRecord,
  isStaff,
  isStatus,
  readBody,
  readSecrets,
  reply,
  resolveActor,
  shiftActive,
  storeSecrets,
  supabaseFailure,
  text,
  toClientRow,
  toColumns,
  type Actor,
  type AdminClient,
  type JsonRecord,
  type OrderRow,
  type OrderStatus,
} from "./shared";
import {
  PAYMENTS_TABLE,
  applyQuote,
  cleanNewOrder,
  creationError,
  findPaymentHolding,
  forReader,
  hasCustodyCodes,
  insertNewOrder,
  isManager,
  validateOrder,
  withoutPaymentFields,
  type QuoteCheck,
} from "./order-rules";

/**
 * /api/orders — shared orders for the multi-device test (Fase 5 + Bloque 2).
 *
 * GET   active and recent orders (last 24 h), without custody secrets.
 *       With ?limit (1–150), ?offset or ?before, one page of the caller's whole
 *       history instead, newest first, and nextBefore: the "before" of the
 *       next page, or null when there is nothing older.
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
 *   rider the unclaimed orders a store has accepted and its own, staff reads all and
 *   admin/moderator change any. Only customers (and admin/moderator) create.
 * updated_by records the caller on every write.
 *
 * Quotes (Bloque 4C): POST may carry quoteId (from POST /api/quotes). Then
 * the order must match that quote (store, products, quantities), the quote
 * must be alive (15-minute Rate Lock, server clock) and not already used for
 * that store, and the server's amounts replace the device's: prices,
 * promotion discount, delivery fee, distance, rate and the three-way split.
 * Without quoteId (offline or older devices) the order is accepted as before.
 *
 * Ledger (Bloque 5): a PATCH that cancels an order before pickup records the
 * customer's refund once (id refund:<order>) in omnidrop_ledger.
 *
 * Pi payments (Bloque 6B): on the Pi Testnet deploy a Pi session's store
 * order exists only after its real Pi payment is completed (/api/pi/complete
 * creates it; a POST without that payment gets 402). "payment" and
 * "paymentRefund" in an order are written by the server only. A paid order
 * cancelled before pickup is marked paymentRefund "pending_manual" and gets
 * no simulated-balance refund (manual refund from the app wallet).
 * Shape checks, the quote check and the insertion live in ./order-rules.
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
/** R4: amounts fixed at creation (the ledger and the refunds read them). */
const MONEY_FIELDS = [
  "items",
  "split_merchant_pi",
  "split_rider_pi",
  "split_admin_pi",
  "riderFeePi",
  "platformCommissionPi",
  "platformCommissionPercent",
  "pi_rate_locked",
  "piExchangeRate",
  "distanceKm",
  "promoDiscountPi",
] as const;
const MONEY_FLAGS = ["isCourier", "freeDelivery"] as const;
/** Missing and non-finite compare equal (the device drops non-finite numbers). */
function moneyValue(value: unknown): unknown {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  return value ?? null;
}
const RECENT_MS = 24 * 60 * 60 * 1000;
/** Orders in one answer, with or without pages. */
const LIST_LIMIT = 150;

interface OrdersPage {
  limit: number;
  offset: number;
  /** Older than this time; orders of one cart share it, so the id breaks the tie. */
  before: { at: string; id: string | undefined } | null;
}
/** "<created_at>" or "<created_at>_<order id>". It goes inside a filter: nothing else may pass. */
const CURSOR = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2}))(?:_([A-Za-z0-9_-]{1,80}))?$/;

/** The page a GET asks for, or null for the usual list (no parameter at all). */
function readPage(request: Request): OrdersPage | "invalid" | null {
  const params = new URL(request.url).searchParams;
  const limit = params.get("limit");
  const offset = params.get("offset");
  const before = params.get("before");
  if (limit === null && offset === null && before === null) return null;
  const cursor = CURSOR.exec(before ?? "");
  if (before !== null && (!cursor || Number.isNaN(Date.parse(cursor[1])))) return "invalid";
  if (!/^\d{1,3}$/.test(limit ?? "1") || !/^\d{1,6}$/.test(offset ?? "0")) return "invalid";
  const size = Number(limit ?? LIST_LIMIT);
  if (size < 1 || size > LIST_LIMIT) return "invalid";
  return { limit: size, offset: Number(offset ?? 0), before: cursor && { at: cursor[1], id: cursor[2] } };
}

/**
 * Server-side transition rules between the stored order and the update:
 * no going back in status, finished orders stay finished, price, store,
 * customer and the money fields (R4) are fixed, a rider cannot take an order another rider holds, and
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
  if (MONEY_FIELDS.some((key) => moneyValue(next[key]) !== moneyValue(previous[key]))) return "money_locked";
  if (MONEY_FLAGS.some((key) => (next[key] === true) !== (previous[key] === true))) return "money_locked";
  const heldBy = text(previous.claimedByRiderId);
  const claimedBy = text(next.claimedByRiderId);
  if (heldBy && claimedBy && claimedBy !== heldBy) return "rider_conflict";
  if (next.status === "delivered" && previous.status !== "delivered") return "custody_required";
  if (next.pickedUp === true && previous.pickedUp !== true) return "custody_required";
  if (previous.pickedUp === true && next.pickedUp !== true) return "custody_locked";
  return null;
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
    return CLAIMABLE_STATUSES.includes(String(order.status)) && order.claimed !== true;
  }
  return false;
}

/**
 * Whether a caller may change this order (the transition rules apply on top).
 * R4, status changes by role (admin, support and the demo sync may do all):
 * - customer: only cancel; a store order while "new", a mandado until picked up;
 * - merchant (own store): new → preparing → ready, or cancel before pickup;
 * - rider: no status change (pickup and delivery go through /api/orders/custody).
 * Only a rider assigns a rider, and only itself: it claims a free order from the
 * store's acceptance on, or releases its own before pickup.
 */
function mayUpdate(actor: Actor, row: OrderRow, next: JsonRecord): boolean {
  if (actor.kind === "demo_sync" || isManager(actor)) return true;
  const previous = row.payload ?? {};
  const statusChange = next.status !== previous.status;
  const claimChange =
    text(next.claimedByRiderId) !== text(previous.claimedByRiderId) ||
    text(next.riderId) !== text(previous.riderId) ||
    (next.claimed === true) !== (previous.claimed === true);
  const beforePickup = previous.pickedUp !== true;
  if (actor.role === "customer") {
    if (!row.customer_uid || row.customer_uid !== actor.uid || claimChange) return false;
    if (!statusChange) return true;
    const cancellable = previous.isCourier === true ? beforePickup : previous.status === "new";
    return next.status === "cancelled" && cancellable;
  }
  if (!actor.actorId) return false;
  if (actor.role === "merchant") {
    if (previous.storeId !== actor.actorId || claimChange) return false;
    if (!statusChange) return true;
    if (next.status === "cancelled") return beforePickup;
    return (
      (previous.status === "new" && next.status === "preparing") ||
      (previous.status === "preparing" && next.status === "ready")
    );
  }
  if (actor.role === "rider") {
    if (statusChange) return false;
    const holder = text(previous.claimedByRiderId);
    if (holder && holder !== actor.actorId) return false;
    if (!claimChange) return Boolean(holder);
    if (!beforePickup) return false;
    if (holder) {
      // Release of its own order.
      return !text(next.claimedByRiderId) && !text(next.riderId) && next.claimed !== true;
    }
    // Claim of a free order the store has accepted, for itself only.
    return (
      CLAIMABLE_STATUSES.includes(String(previous.status)) &&
      next.claimed === true &&
      text(next.claimedByRiderId) === actor.actorId &&
      text(next.riderId) === actor.actorId
    );
  }
  return false;
}

/** R7: customer data a rider sees only once it holds the order. */
const PRIVATE_FIELDS = [
  "customer",
  "customerPhone",
  "address",
  "pickupAddress",
  "description",
  "deliveryCoordinates",
  "pickupCoordinates",
] as const;

/**
 * R7: a rider never changes the customer data. Whatever its device sent (it
 * may have seen only the summary), the stored values are kept.
 */
function keepPrivateFields(actor: Actor, previous: JsonRecord, next: JsonRecord): void {
  if (actor.kind !== "pi" || actor.role !== "rider") return;
  for (const key of PRIVATE_FIELDS) {
    if (previous[key] === undefined) delete next[key];
    else next[key] = previous[key];
  }
}

const listOf = (value: unknown): JsonRecord[] => (Array.isArray(value) ? value.filter(isRecord) : []);

/**
 * What each Pi role may write in an order that already exists; everything else
 * (address, phone, route, description, other people's events and messages)
 * stays as stored. mayUpdate() and checkTransition() already accepted the
 * change of status or of rider. Admin and Moderator write the whole order.
 */
function ownChanges(actor: Actor, previous: JsonRecord, sent: JsonRecord): JsonRecord {
  if (actor.kind !== "pi" || isManager(actor)) return sent;
  const statusChange = sent.status !== previous.status;
  const holds = text(sent.claimedByRiderId);
  const claims = !text(previous.claimedByRiderId) && Boolean(holds);
  const releases = Boolean(text(previous.claimedByRiderId)) && !holds;

  const fields: string[] = [];
  const events: unknown[] = [];
  let signature = `@${actor.username}`;
  if (actor.role === "rider") {
    signature = `rider_${actor.actorId}`;
    if (claims || releases) {
      fields.push("claimed", "riderId", "claimedByRiderId", "claimedAt", "riderPriorityPassApplied");
      events.push(claims ? "claimed" : "reassigned");
    }
    if (releases) fields.push("delayed");
    if (previous.pickedUp === true) events.push(...Object.values(RIDER_CONTACT_EVENT_STATUS));
    // Its arrival at the store, only while it holds the order and before the pickup.
    else if (holds && !releases) events.push(RIDER_AT_STORE_EVENT_STATUS);
  } else {
    if (statusChange) {
      fields.push("status");
      events.push(sent.status);
    }
    if (actor.role === "merchant") {
      signature = `merchant_${actor.actorId}`;
      if (previous.status === "new" || previous.status === "preparing") {
        fields.push("prepTimeMinutes", "prepDelayMinutes");
        events.push(PREP_DELAY_EVENT_STATUS);
      }
    }
  }

  const next: JsonRecord = { ...previous };
  for (const key of fields) {
    if (sent[key] === undefined) delete next[key];
    else next[key] = sent[key];
  }
  const before = listOf(previous.events);
  next.events = [
    ...before,
    ...listOf(sent.events)
      .slice(before.length)
      .filter((event) => events.includes(event.status))
      .slice(0, 10)
      .map((event) => ({
        status: event.status,
        actor: event.actor === actor.role ? event.actor : signature,
        ...(text(event.note) ? { note: String(event.note).slice(0, ORDER_CHAT_MAX_LENGTH) } : {}),
      })),
  ];
  if (releases) {
    const past = listOf(previous.previousRiderAssignments);
    const added = listOf(sent.previousRiderAssignments).slice(past.length, past.length + 1);
    next.previousRiderAssignments = [...past, ...added.map((item) => ({
      riderId: actor.actorId,
      ...(typeof item.claimedAt === "number" ? { claimedAt: item.claimedAt } : {}),
      releasedAt: Date.now(),
      reason: (text(item.reason) ?? "-").slice(0, ORDER_CHAT_MAX_LENGTH),
    }))];
  }
  if (actor.role === "customer" || (actor.role === "rider" && previous.pickedUp === true)) {
    const chat = listOf(previous.chatMessages);
    const known = new Set(chat.map((message) => message.id));
    const added = listOf(sent.chatMessages).flatMap((message) =>
      !known.has(message.id) && message.sender === actor.role && ID_PATTERN.test(String(message.id)) && text(message.text) &&
      !Number.isNaN(Date.parse(String(message.timestamp)))
        ? [{
            id: message.id,
            sender: message.sender,
            text: String(message.text).slice(0, ORDER_CHAT_MAX_LENGTH),
            timestamp: String(message.timestamp),
          }]
        : []);
    if (added.length > 0) next.chatMessages = [...chat, ...added].slice(-ORDER_CHAT_MAX_MESSAGES);
  }
  return next;
}

/**
 * Why this rider cannot take an order now, or null: suspended by Admin, paused
 * or without an active shift. Hiding the button is not enough: it is checked here.
 */
async function claimBlock(client: AdminClient, actor: Actor): Promise<string | null> {
  if (actor.kind !== "pi" || actor.role !== "rider") return null;
  const [config, account] = await Promise.all([
    client.from("omnidrop_shared_state").select("value").eq("key", "platform_config").maybeSingle(),
    client.from(USERS_TABLE).select("rider_shift").eq("pi_uid", actor.uid).maybeSingle(),
  ]);
  if (config.error || account.error) return "unavailable";
  const value = (config.data as { value: unknown } | null)?.value;
  const statuses = isRecord(value) ? value.actorStatuses : null;
  if (isRecord(statuses) && actor.actorId && statuses[actor.actorId] === false) return "rider_suspended";
  const shift = (account.data as { rider_shift: unknown } | null)?.rider_shift;
  const state = shiftActive(shift);
  if (state.pausedUntil !== null || (state.active && isRecord(shift) && shift.pausePending === true)) return "rider_paused";
  return state.active ? null : "rider_off_shift";
}

/** Orders this rider holds and has not finished; null when the database cannot say. */
async function openOrdersOf(client: AdminClient, riderId: string): Promise<number | null> {
  const { data, error } = await client
    .from("omnidrop_orders")
    .select("id")
    .eq("claimed_by_rider_id", riderId)
    .in("status", ["new", "preparing", "ready"])
    .limit(MAX_OPEN_ORDERS_PER_RIDER + 1);
  return error ? null : (data ?? []).length;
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

  const page = readPage(request);
  if (page === "invalid") return reply(422, { ok: false, reason: "invalid_page" });

  let query = client.from("omnidrop_orders").select(`${ROW_COLUMNS},created_at`).not("payload", "is", null);
  if (!page) {
    const since = new Date(Date.now() - RECENT_MS).toISOString();
    query = query.or(`status.in.(new,preparing,ready),created_at.gte.${since}`);
  } else if (page.before) {
    const { at, id } = page.before;
    query = id
      ? query.or(`created_at.lt.${at},and(created_at.eq.${at},id.lt.${id})`)
      : query.lt("created_at", at);
  }
  // Narrow in the database where a column says it; visibleTo() checks every row.
  if (actor.kind === "pi" && actor.role === "customer") query = query.eq("customer_uid", actor.uid);
  if (actor.kind === "pi" && actor.role === "merchant" && actor.actorId) {
    query = query.eq("store_id", actor.actorId);
  }
  // R7: a rider's own orders and the free ones it may take, filtered before the list limit.
  if (actor.kind === "pi" && actor.role === "rider" && actor.actorId) {
    if (!ID_PATTERN.test(actor.actorId)) return reply(403, { ok: false, reason: "role_not_linked" });
    query = page
      ? query.eq("claimed_by_rider_id", actor.actorId)
      : query.or(
          `claimed_by_rider_id.eq.${actor.actorId},and(status.in.(${CLAIMABLE_STATUSES.join(",")}),claimed_by_rider_id.is.null)`,
        );
  }
  const newest = query.order("created_at", { ascending: false });
  // A page asks for one order more than it returns, to know whether something older is left.
  const { data, error, status } = await (page
    ? newest.order("id", { ascending: false }).range(page.offset, page.offset + page.limit)
    : newest.limit(LIST_LIMIT));
  if (error) return supabaseFailure(status, error.code);
  const found = data as (OrderRow & { created_at: string })[];
  const last = page && found.length > page.limit ? found[page.limit - 1] : null;
  const rows = (page ? found.slice(0, page.limit) : found).filter((row) => visibleTo(actor, row));
  const secrets = await fetchSecretRows(
    client,
    rows.map((row) => row.id),
  );
  return reply(200, {
    ok: true,
    orders: rows.map((row) => ({
      ...toClientRow(forReader(actor, row, page !== null), secrets.get(row.id) ?? null),
      // Ordered with this Pi account, on any device (Pi Browser or the Android app).
      own: actor.kind === "pi" && Boolean(row.customer_uid) && row.customer_uid === actor.uid,
    })),
    // "Z" and not "+00:00": a "+" in an address would arrive as a space.
    ...(page
      ? { nextBefore: last && `${last.created_at.replace("+00:00", "Z")}_${last.id}` }
      // Every open order of this caller is here: one that is missing was closed or taken.
      : { complete: found.length < LIST_LIMIT }),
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

  // R6: Mainnet is blocked (no real-money flow is authorized): no new order at all.
  if (isMainnetBlocked()) return reply(403, { ok: false, reason: "mainnet_blocked" });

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
  if (!hasCustodyCodes(secrets)) return reply(422, { ok: false, reason: "invalid_secrets" });
  const id = checked.order.id as string;
  // A Pi session always orders as itself; only the fields of a new order are kept.
  const cleaned = cleanNewOrder(
    actor.kind === "pi" ? { ...checked.order, customer: `@${actor.username}` } : checked.order,
  );
  if ("reason" in cleaned) return reply(422, { ok: false, reason: cleaned.reason });
  let order = cleaned.order;
  // R3: an order listed by a live Pi payment is created only by
  // /api/pi/complete, from the copy priced at approval. Here it is never
  // created: if it exists the device gets it back (409 already_exists below),
  // otherwise 402 (the device stops retrying; a completed payment without its
  // order is refunded by hand).
  // Real payments exist outside the local demo only (demo may lack the table, R6).
  const holding = !isDemoLocalEnv() ? await findPaymentHolding(client, id) : { status: null, failed: false };
  if (holding.failed) return reply(503, { ok: false, reason: "payments_unavailable", table: PAYMENTS_TABLE });
  if (holding.status) {
    const current = await fetchCurrent(client, id);
    if (!current) {
      return reply(402, {
        ok: false,
        reason: holding.status === "completed" ? "paid_order_missing" : "order_in_payment",
      });
    }
    const visible = visibleTo(actor, current) ? current : null;
    const stored = visible ? await fetchSecretRow(client, id) : null;
    return reply(409, {
      ok: false,
      reason: "already_exists",
      order: visible && toClientRow(visible, stored?.row ?? null),
    });
  }
  // Bloque 6B: outside the local demo (R6) a Pi session's store order exists
  // only once its Pi payment is completed (/api/pi/complete creates it).
  // Mandados keep the simulated balance (founder decision).
  if (!isDemoLocalEnv() && actor.kind === "pi" && order.isCourier !== true) {
    return reply(402, { ok: false, reason: "payment_required" });
  }
  // Bloque 4C: with a quote, the server's amounts replace the device's.
  const quoteId = text(body?.quoteId);
  // R4: a Pi session's mandado is priced only by the server's courier quote
  // (402: the device stops retrying; the reason does not start with "quote_").
  if (!isDemoLocalEnv() && actor.kind === "pi" && order.isCourier === true && !quoteId) {
    return reply(402, { ok: false, reason: "courier_quote_required" });
  }
  let quoted: Extract<QuoteCheck, { order: JsonRecord }> | null = null;
  if (quoteId) {
    const check = await applyQuote(client, quoteId, order, actor);
    if ("reason" in check) return reply(check.status, { ok: false, reason: check.reason });
    quoted = check;
    order = check.order;
  }

  // Direct creation only. Never discard an already paid order in /pi/complete.
  if (order.isCourier !== true) {
    const shared = await readStoreOperations(client);
    if (!shared) return reply(503, unavailableStoreResponse);
    const id = String(order.storeId);
    if (!availabilityFor(shared.hours, id, Date.now(), shared.actorStatuses[id] !== false).canAcceptOrders) {
      return reply(422, { ok: false, reason: "store_paused", detail: id });
    }
  }

  const inserted = await insertNewOrder(client, actor, order, secrets, quoted);
  if (!inserted.ok) {
    if (inserted.reason === "already_exists") {
      // Already created (by this or another device): return the stored one if visible.
      const current = inserted.current;
      const visible = current && visibleTo(actor, current) ? current : null;
      const stored = visible ? await fetchSecretRow(client, id) : null;
      return reply(409, {
        ok: false,
        reason: "already_exists",
        order: visible && toClientRow(visible, stored?.row ?? null),
      });
    }
    if (inserted.reason === "quote_used") {
      // R3: another order took this store's quote use at the same time.
      return reply(409, { ok: false, reason: "quote_used" });
    }
    if (inserted.reason === "custody_store_unavailable") {
      // Without its secrets the order could be picked up or delivered with any
      // code: the creation was undone, the device retries.
      return reply(503, { ok: false, reason: "custody_store_unavailable", table: SECRETS_TABLE });
    }
    return supabaseFailure(inserted.status, inserted.code);
  }
  return reply(201, { ok: true, order: toClientRow(inserted.row, inserted.secretRow) });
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
  keepPrivateFields(actor, current.payload ?? {}, checked.order);
  const stored = await fetchSecretRow(client, id);
  const currentRow = () => toClientRow(forReader(actor, current), stored.row);
  if (current.updated_at !== baseUpdatedAt) {
    return reply(409, { ok: false, reason: "conflict", order: currentRow() });
  }
  const previous = current.payload ?? {};
  const transitionError = current.payload ? checkTransition(previous, checked.order) : null;
  if (transitionError) {
    return reply(422, { ok: false, reason: transitionError, order: currentRow() });
  }
  const claims = !text(previous.claimedByRiderId) && Boolean(text(checked.order.claimedByRiderId));
  // The team may hand out more; a rider takes up to MAX_OPEN_ORDERS_PER_RIDER at a time.
  const cappedRider = claims && actor.kind === "pi" && actor.role === "rider" ? actor.actorId : null;
  if (claims) {
    let block = await claimBlock(client, actor);
    if (!block && cappedRider) {
      const open = await openOrdersOf(client, cappedRider);
      if (open === null) block = "unavailable";
      else if (open >= MAX_OPEN_ORDERS_PER_RIDER) block = "rider_order_limit";
    }
    if (block === "unavailable") return reply(503, { ok: false, reason: "rider_status_unavailable" });
    // With the stored copy, so the rider's phone gives the order back.
    if (block) return reply(422, { ok: false, reason: block, order: currentRow() });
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
  const stamped = current.payload ? stampUpdate(previous, ownChanges(actor, previous, checked.order), Date.now()) : checked.order;
  // Bloque 6B: payment fields are the server's. A paid order cancelled before
  // pickup is refunded by hand from the app wallet (founder decision): it is
  // marked "pending_manual" and never credited to the simulated balance.
  const paidWith = isRecord(previous.payment) ? previous.payment : null;
  const next: JsonRecord = withoutPaymentFields(stamped);
  if (paidWith) next.payment = paidWith;
  if (previous.paymentRefund !== undefined) next.paymentRefund = previous.paymentRefund;
  if (paidWith && previous.status !== "cancelled" && next.status === "cancelled") {
    next.paymentRefund = "pending_manual";
  }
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
    return reply(409, { ok: false, reason: "conflict", order: latest && toClientRow(forReader(actor, latest), secretRow) });
  }
  if (cappedRider) {
    // Several taps at once: whoever sees the limit passed after writing gives the order back.
    const open = await openOrdersOf(client, cappedRider);
    if (open !== null && open > MAX_OPEN_ORDERS_PER_RIDER) {
      const { id: _same, created_at: _created, ...before } = toColumns(previous, actor.label);
      const undone = await client
        .from("omnidrop_orders")
        .update(before)
        .eq("id", id)
        .eq("updated_at", (data as OrderRow).updated_at)
        .select(ROW_COLUMNS)
        .maybeSingle();
      if (undone.data) {
        const row = toClientRow(forReader(actor, undone.data as OrderRow), secretRow);
        return reply(422, { ok: false, reason: "rider_order_limit", order: row });
      }
    }
  }
  // Cancelled before pickup: the customer's refund, recorded once for every device.
  if (previous.status !== "cancelled" && next.status === "cancelled" && previous.pickedUp !== true && !paidWith) {
    const refund = refundLedgerEntry(next, current.customer_uid, actor.label);
    if (refund && !(await recordLedgerEntry(client, refund))) {
      const row = data as OrderRow;
      const payload = row.payload ?? columns.payload;
      const events = Array.isArray(payload.events) ? payload.events : [];
      const event = {
        status: "cancelled",
        actor: actor.label,
        timestamp: new Date().toISOString(),
        refundStatus: "pending_reconciliation",
        note: "Reembolso pendiente de conciliación",
      };
      const marked = await client.from("omnidrop_orders")
        .update({ payload: { ...payload, events: [...events, event] } })
        .eq("id", id)
        .eq("updated_at", row.updated_at)
        .select(ROW_COLUMNS)
        .maybeSingle();
      console.warn({
        event: "refund_pending_reconciliation", orderId: id, ledgerId: refund.id,
        markerSaved: !!marked.data, errorCode: marked.error?.code,
      });
      if (!marked.data) return reply(503, { ok: false, reason: "refund_pending_reconciliation" });
      return reply(200, { ok: true, order: toClientRow(forReader(actor, marked.data as OrderRow), secretRow) });
    }
  }
  return reply(200, { ok: true, order: toClientRow(forReader(actor, data as OrderRow), secretRow) });
}
