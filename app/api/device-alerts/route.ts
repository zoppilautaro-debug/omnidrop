import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { isRecord, isStaff, reply, resolveActor, supabaseFailure, ID_PATTERN, USERS_TABLE, type Actor, type AdminClient, type JsonRecord } from "@/app/api/orders/shared";
import { riderOffers } from "@/app/api/rider-device/offers";
import type { Order } from "@/lib/omnidrop/data";
import { orderNews, ORDER_NEWS_MS } from "@/lib/omnidrop/order-news";
import { availabilityFor } from "@/lib/omnidrop/store-availability";
import { readStoreOperations, unavailableStoreResponse } from "@/lib/omnidrop/store-availability-server";

/**
 * GET /api/device-alerts?app=merchant|customer|rider — what the three apps listen for with the
 * phone locked (v1.5.1, AlertListenService; OmniRider since v1.5.3). The phone itself calls it, with the session
 * its page already has. Read only, and only ids and kinds: never names, addresses, texts or amounts.
 *   active       there is something to listen for: the store is online, an order is on its way, or the rider is on shift
 *   nextCheckMs  when to ask again; null: not until the app is opened
 *   alerts       [{ id, kind, loud }]: a loud one rings until someone answers it on the phone
 * An OmniRider with its GPS linked asks with the credential of the phone instead: /api/rider-device/poll.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const LISTENING_MS = 10_000;
/** A closed store: it may open by its hours, or from another device. */
const CLOSED_CHECK_MS = 15 * 60_000;
const OPEN = ["new", "preparing", "ready"];

type Alert = { id: string; kind: "order" | "message" | "cancelled" | "preparing" | "onTheWay"; loud: boolean };

const listOf = (value: unknown) => (Array.isArray(value) ? value.filter(isRecord) : []);

async function forStore(client: AdminClient, store: string) {
  const [operations, orders] = await Promise.all([
    readStoreOperations(client),
    client.from("omnidrop_orders").select("id").eq("store_id", store).eq("status", "new").not("payload", "is", null).limit(50),
  ]);
  if (!operations) return reply(503, unavailableStoreResponse);
  if (orders.error) return supabaseFailure(orders.status, orders.error.code);
  const now = Date.now();
  const { status, nextOpeningAt } = availabilityFor(operations.hours, store, now, operations.actorStatuses[store] !== false);
  const alerts = (orders.data as { id: string }[]).map(({ id }): Alert => ({ id, kind: "order", loud: true }));
  // An order that came in just before closing still waits for an answer.
  const active = alerts.length > 0 || !["closed", "suspended", "unknown"].includes(status);
  const untilOpening = Math.max(60_000, Math.min(CLOSED_CHECK_MS, (nextOpeningAt ?? Infinity) - now));
  return reply(200, { ok: true, active, nextCheckMs: active ? LISTENING_MS : untilOpening, alerts });
}

async function forCustomer(client: AdminClient, uid: string, username: string) {
  const now = Date.now();
  const [orders, purchases] = await Promise.all([
    client.from("omnidrop_orders").select("id,status,payload").eq("customer_uid", uid).not("payload", "is", null)
      .or(`status.in.(${OPEN.join(",")}),updated_at.gte.${new Date(now - ORDER_NEWS_MS).toISOString()}`)
      .order("created_at", { ascending: false }).limit(20),
    // On its way to be paid in Pi Browser: the order appears any moment now.
    client.from("omnidrop_checkout_intents").select("id").eq("customer_uid", uid)
      .in("status", ["open", "claimed"]).gte("expires_at", new Date(now).toISOString()).limit(1),
  ]);
  if (orders.error) return supabaseFailure(orders.status, orders.error.code);
  const alerts: Alert[] = [];
  let active = !purchases.error && purchases.data.length > 0;
  for (const { id, status, payload } of orders.data as { id: string; status: Order["status"]; payload: JsonRecord }[]) {
    const saved = { id, status, events: listOf(payload.events), chatMessages: listOf(payload.chatMessages) };
    for (const news of orderNews(saved as unknown as Order, username)) alerts.push({ ...news, loud: true });
    if (!OPEN.includes(status)) continue;
    active = true;
    if (payload.pickedUp === true) alerts.push({ id: `${id}:onTheWay`, kind: "onTheWay", loud: false });
    else if (status !== "new") alerts.push({ id: `${id}:preparing`, kind: "preparing", loud: false });
  }
  active ||= alerts.length > 0;
  return reply(200, { ok: true, active, nextCheckMs: active ? LISTENING_MS : null, alerts });
}

/** The shift of this account, as its own page saved it (/api/rider-device/status), and the orders on offer. */
async function forRider(client: AdminClient, actor: Extract<Actor, { kind: "pi" }>) {
  const { data, error, status } = await client.from(USERS_TABLE).select("rider_shift").eq("pi_uid", actor.uid).maybeSingle();
  if (error) return supabaseFailure(status, error.code);
  const saved = (data as { rider_shift: unknown } | null)?.rider_shift;
  // The team works as the rider it chose.
  const riderId = actor.role === "rider" ? actor.actorId : isRecord(saved) ? saved.riderId : null;
  if (typeof riderId !== "string") return reply(200, { ok: true, active: false, nextCheckMs: null, alerts: [] });
  const offers = await riderOffers(client, riderId, saved);
  if ("response" in offers) return offers.response;
  const { active, pausedUntil } = offers.shift;
  return reply(200, {
    ok: true,
    active,
    // A pause ends by itself, with the phone locked too.
    nextCheckMs: active ? LISTENING_MS : pausedUntil === null ? null : Math.max(60_000, pausedUntil - Date.now()),
    alerts: active ? offers.available.map(({ id }): Alert => ({ id, kind: "order", loud: true })) : [],
  });
}

export async function GET(request: Request) {
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });
  const auth = await resolveActor(request, client);
  if ("response" in auth) return auth.response;
  const { actor } = auth;
  if (actor.kind !== "pi") return reply(403, { ok: false, reason: "pi_session_required" });
  const params = new URL(request.url).searchParams;
  if (params.get("app") === "customer") return forCustomer(client, actor.uid, actor.username);
  if (params.get("app") === "rider" && ((actor.role === "rider" && actor.actorId) || actor.role === "admin")) return forRider(client, actor);
  // The team opens a store by its code, so its phone says which one; a merchant only has its own.
  const store = isStaff(actor) ? params.get("store") : actor.role === "merchant" ? actor.actorId : null;
  if (params.get("app") !== "merchant" || !store || !ID_PATTERN.test(store)) return reply(403, { ok: false, reason: "role_not_linked" });
  return forStore(client, store);
}
