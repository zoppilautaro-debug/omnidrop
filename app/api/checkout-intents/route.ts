import { randomUUID } from "node:crypto";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { isTestnetEnv } from "@/lib/system-config";
import { isValidCustomerPhone, readCoveredPoint, type Coordinates } from "@/lib/omnidrop/data";
import { cancelPiPayment, getPiPayment } from "@/lib/omnidrop/pi-platform-server";
import { PAYMENTS_TABLE, QUOTES_TABLE, isManager } from "../orders/order-rules";
import {
  ID_PATTERN,
  isCrossSiteRequest,
  isRecord,
  overMemoryLimit,
  rateLimitedReply,
  readBody,
  reply,
  resolveActor,
  text,
  verifyRequestSession,
  type AdminClient,
  type JsonRecord,
} from "../orders/shared";

/**
 * /api/checkout-intents — Etapa 2B: a cart put together in OmniDrop for Android
 * and paid in Pi Browser. Testnet only (R6: never Mainnet).
 *
 * Only the selection is kept: products, address, point, phone and promotion.
 * No price, PIN or payment lives here. Pi Browser quotes it and pays with the
 * same /api/quotes, Pi.createPayment and /api/pi/* as any other cart, and
 * whether it was paid is read from omnidrop_payments by the quote.
 *
 * GET                    is it open for me, and my live purchase.
 * GET ?id=               one of my purchases, also when it is closed (the app waits with it).
 * POST { action: "create", items, address, deliveryCoordinates, customerPhone?, promotionId?, appVersion? }
 *                        only the app. Sending it again replaces a purchase nobody opened yet.
 * POST { action: "claim", id, version, quoteId? }
 *                        only Pi Browser: the one quote this purchase may be paid with. Without
 *                        quoteId, the quote it already has; "quote_required" asks for a new one.
 * POST { action: "cancel", id }
 *
 * One quote at a time is what stops a double charge: another tab or a retry gets
 * the same quote, and omnidrop_payments takes one live payment per quote. A new
 * quote replaces the old one only when it has been expired for a while and Pi
 * says that nothing was signed with it.
 *
 * Switch: the row "feature:checkout_handoff" of omnidrop_shared_state, read on
 * every call: { "mode": "off" | "allowlist" | "on", "users": ["name"] }. No row,
 * another value or a failure: off. Off stops new purchases, never one that
 * Pi Browser already took to pay.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TABLE = "omnidrop_checkout_intents";
const SWITCH = "feature:checkout_handoff";
const COLUMNS =
  "id,customer_uid,status,payload,quote_id,quote_expires_at,previous_quote_ids,app_version,expires_at,updated_at";
const LIVE = ["open", "claimed"] as const;
const OPEN_MS = 2 * 60 * 60_000;
/** A purchase taken to pay outlives its quote (15 min) by far: a signed payment may take a while to end. */
const CLAIMED_MS = 24 * 60 * 60_000;
/** An approval that started just before the quote expired has ended by then. */
const SETTLE_MS = 2 * 60_000;
const MAX_ITEMS = 60;
const MAX_QTY = 20;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

type Selection = {
  items: { productId: string; qty: number }[];
  address: string;
  deliveryCoordinates: Coordinates;
  customerPhone?: string;
  promotionId?: string;
};

interface IntentRow {
  id: string;
  customer_uid: string;
  status: "open" | "claimed" | "done" | "cancelled" | "expired";
  payload: Selection | null;
  quote_id: string | null;
  quote_expires_at: string | null;
  previous_quote_ids: string[] | null;
  app_version: string | null;
  expires_at: string;
  updated_at: string;
}

interface Payment {
  payment_id: string;
  quote_id: string;
  status: string;
  order_ids: string[] | null;
  order_status: string;
}

const unavailable = () => reply(503, { ok: false, reason: "checkout_unavailable" });
const refuse = (reason: string, status = 409) => reply(status, { ok: false, reason });
const isLive = (row: IntentRow) => row.status === "open" || row.status === "claimed";
const plainName = (value: unknown) => (typeof value === "string" ? value.trim().replace(/^@/, "").toLowerCase() : "");
const iso = (ms: number) => new Date(ms).toISOString();

async function isOpenFor(client: AdminClient, username: string): Promise<boolean> {
  const { data, error } = await client.from("omnidrop_shared_state").select("value").eq("key", SWITCH).maybeSingle();
  const value: unknown = data?.value;
  if (error || !isRecord(value)) return false;
  if (value.mode === "on") return true;
  return value.mode === "allowlist" && Array.isArray(value.users) && value.users.some((user) => plainName(user) === plainName(username));
}

/** The selection sent by the app, or null. Prices are never read from it. */
function readSelection(body: JsonRecord): Selection | null {
  const raw = body.items;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_ITEMS) return null;
  const items: Selection["items"] = [];
  for (const item of raw as unknown[]) {
    if (!isRecord(item) || typeof item.productId !== "string" || !ID_PATTERN.test(item.productId)) return null;
    const qty = item.qty;
    if (typeof qty !== "number" || !Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) return null;
    if (items.some((other) => other.productId === item.productId)) return null;
    items.push({ productId: item.productId, qty });
  }
  const address = typeof body.address === "string" ? body.address.trim() : "";
  const point = readCoveredPoint(body.deliveryCoordinates);
  if (!address || address.length > 160 || !point) return null;
  const phone = body.customerPhone;
  if (phone !== undefined && !isValidCustomerPhone(phone)) return null;
  const promotion = body.promotionId;
  if (promotion !== undefined && (typeof promotion !== "string" || !ID_PATTERN.test(promotion))) return null;
  return {
    items,
    address,
    deliveryCoordinates: point,
    ...(phone ? { customerPhone: (phone as string).trim() } : {}),
    ...(promotion ? { promotionId: promotion as string } : {}),
  };
}

async function readIntent(client: AdminClient, uid: string, id: string | null) {
  const mine = client.from(TABLE).select(COLUMNS).eq("customer_uid", uid);
  const { data, error } = await (id ? mine.eq("id", id) : mine.in("status", [...LIVE])).maybeSingle();
  return { row: (data as IntentRow | null) ?? null, failed: Boolean(error) };
}

/** Changes a purchase only if nobody changed it since it was read. */
async function advance(client: AdminClient, row: IntentRow, change: Partial<IntentRow>) {
  const same = client
    .from(TABLE)
    .update({ ...change, updated_at: iso(Date.now()) })
    .eq("id", row.id)
    .eq("status", row.status)
    .eq("updated_at", row.updated_at);
  const { data, error } = await (row.quote_id ? same.eq("quote_id", row.quote_id) : same.is("quote_id", null))
    .select(COLUMNS);
  const rows = (data ?? []) as IntentRow[];
  return { row: rows.length === 1 ? rows[0] : null, failed: Boolean(error), taken: error?.code === "23505" };
}

const close = (client: AdminClient, row: IntentRow, status: "done" | "cancelled" | "expired") =>
  advance(client, row, { status, payload: null });

/** What omnidrop_payments says: a payment that ended with any quote of this purchase, or one open on its last quote. */
async function readPayments(client: AdminClient, row: IntentRow) {
  if (!row.quote_id) return { failed: false, paid: null, open: [] as Payment[] };
  const { data, error } = await client
    .from(PAYMENTS_TABLE)
    .select("payment_id,quote_id,status,order_ids,order_status")
    .eq("customer_uid", row.customer_uid)
    .in("quote_id", [row.quote_id, ...(row.previous_quote_ids ?? [])])
    .in("status", ["approved", "completed"]);
  const payments = (data ?? []) as Payment[];
  return {
    failed: Boolean(error),
    paid: payments.find((payment) => payment.status === "completed") ?? null,
    open: payments.filter((payment) => payment.status === "approved"),
  };
}

/**
 * Null when nothing can be charged any more with this purchase's quotes, so it can
 * be cancelled or quoted again. Pi is asked about each open payment, and an unsigned
 * one is cancelled there first. Any doubt refuses.
 */
async function whyNotFree(client: AdminClient, row: IntentRow): Promise<Response | null> {
  const { failed, paid, open } = await readPayments(client, row);
  if (failed) return unavailable();
  if (paid) {
    await close(client, row, "done");
    return refuse("already_paid");
  }
  for (const { payment_id: id } of open) {
    const live = await getPiPayment(id);
    if (!live.ok) return refuse("pi_unreachable", 503);
    if (live.payment.status.cancelled || live.payment.status.user_cancelled) continue;
    if (live.payment.transaction !== null) return refuse("payment_in_progress");
    const cancelled = await cancelPiPayment(id);
    const confirmed =
      cancelled.ok && cancelled.payment.identifier === id && cancelled.payment.transaction === null &&
      (cancelled.payment.status.cancelled || cancelled.payment.status.user_cancelled);
    if (!confirmed) return refuse("payment_in_progress");
  }
  return null;
}

const quoteMayStillPay = (row: IntentRow) =>
  row.quote_expires_at !== null && Date.parse(row.quote_expires_at) + SETTLE_MS > Date.now();

/** What the device sees. The selection only while the purchase is alive. */
async function toClient(client: AdminClient, row: IntentRow): Promise<JsonRecord | null> {
  const { failed, paid, open } = await readPayments(client, row);
  if (failed) return null;
  const state = paid
    ? paid.order_status === "created" ? "paid" : "verifying"
    : !isLive(row)
      ? "closed"
      : Date.parse(row.expires_at) <= Date.now()
        ? "closed"
        : row.status === "open"
          ? "open"
          : open.some((payment) => payment.quote_id === row.quote_id) ? "paying" : "claimed";
  // Paid or expired: the address and the phone are not needed any more.
  if (isLive(row) && (state === "paid" || state === "verifying")) await close(client, row, "done");
  else if (isLive(row) && state === "closed") await close(client, row, "expired");
  return {
    id: row.id,
    state,
    version: row.updated_at,
    ...(state === "open" || state === "claimed" || state === "paying" ? { selection: row.payload } : {}),
    ...(row.app_version ? { appVersion: row.app_version } : {}),
    ...(paid ? { paymentId: paid.payment_id, orderIds: paid.order_ids ?? [] } : {}),
  };
}

async function open(request: Request) {
  if (!isTestnetEnv()) return { response: refuse("testnet_only", 403) };
  if (isCrossSiteRequest(request)) return { response: refuse("cross_site", 403) };
  const client = getSupabaseAdminClient();
  if (!client) return { response: unavailable() };
  const auth = await resolveActor(request, client);
  if ("response" in auth) return { response: auth.response };
  const { actor } = auth;
  if (actor.kind !== "pi") return { response: refuse("pi_session_required", 403) };
  if (actor.role !== "customer" && !isManager(actor)) return { response: refuse("role_forbidden", 403) };
  return { client, actor, app: verifyRequestSession(request)?.app === true };
}

export async function GET(request: Request) {
  const opened = await open(request);
  if ("response" in opened) return opened.response;
  const { client, actor, app } = opened;
  if (overMemoryLimit(`checkout-read:${actor.uid}`, 90, 60_000)) return rateLimitedReply(30);

  const id = new URL(request.url).searchParams.get("id");
  if (id !== null && !UUID.test(id)) return refuse("invalid_request", 422);
  const enabled = await isOpenFor(client, actor.username);
  const { row, failed } = await readIntent(client, actor.uid, id);
  if (failed) return id ? unavailable() : reply(200, { ok: true, open: false, intent: null });
  const intent = row ? await toClient(client, row) : null;
  if (row && !intent) return unavailable();
  // Switched off, Pi Browser is not offered a purchase that it had not taken yet.
  const hidden = !id && (intent?.state === "closed" || (!enabled && !app && intent?.state === "open"));
  return reply(200, { ok: true, open: enabled, intent: hidden ? null : intent });
}

async function create(client: AdminClient, uid: string, body: JsonRecord): Promise<Response> {
  const selection = readSelection(body);
  if (!selection) return refuse("invalid_request", 422);
  const now = Date.now();
  // Nothing runs on a schedule here: every new purchase clears the abandoned ones.
  await client.from(TABLE).update({ status: "expired", payload: null }).in("status", [...LIVE]).lt("expires_at", iso(now));

  const { row, failed } = await readIntent(client, uid, null);
  if (failed) return unavailable();
  const fresh = { payload: selection, app_version: text(body.appVersion)?.slice(0, 20) ?? null, expires_at: iso(now + OPEN_MS) };
  if (row?.status === "open") {
    const moved = await advance(client, row, fresh);
    if (moved.failed) return unavailable();
    if (!moved.row) return refuse("changed");
    return reply(200, { ok: true, intent: await toClient(client, moved.row) });
  }
  if (row) {
    if (quoteMayStillPay(row)) return refuse("in_pi_browser");
    const busy = await whyNotFree(client, row);
    if (busy) return busy;
    const closed = await close(client, row, "expired");
    if (closed.failed) return unavailable();
    if (!closed.row) return refuse("changed");
  }
  const { data, error } = await client
    .from(TABLE)
    .insert({ id: randomUUID(), customer_uid: uid, status: "open", ...fresh })
    .select(COLUMNS)
    .single();
  // 23505: the same tap arrived twice and the other one was first.
  if (error) return error.code === "23505" ? refuse("changed") : unavailable();
  return reply(201, { ok: true, intent: await toClient(client, data as IntentRow) });
}

const sameItems = (a: unknown, b: Selection["items"]) =>
  Array.isArray(a) && a.length === b.length &&
  b.every((item) => a.some((other) => isRecord(other) && other.productId === item.productId && other.qty === item.qty));

async function readQuote(client: AdminClient, uid: string, id: string) {
  const { data, error } = await client
    .from(QUOTES_TABLE)
    .select("id,customer_uid,payload,total_pi,expires_at")
    .eq("id", id)
    .maybeSingle();
  const quote = data as { customer_uid: string | null; payload: JsonRecord; total_pi: number; expires_at: string } | null;
  return { quote: quote?.customer_uid === uid ? quote : null, failed: Boolean(error) };
}

async function claim(client: AdminClient, uid: string, username: string, row: IntentRow, body: JsonRecord): Promise<Response> {
  const selection = row.payload;
  if (!isLive(row) || !selection || Date.parse(row.expires_at) <= Date.now()) return refuse("changed");
  // The person pays what is on the screen: the app may have replaced it since.
  if (body.version !== row.updated_at) return refuse("changed");
  if (row.status === "open" && !(await isOpenFor(client, username))) return refuse("checkout_off", 403);

  const answer = (id: string, quote: { payload: JsonRecord; total_pi: number; expires_at: string }, version: string) =>
    reply(200, {
      ok: true,
      version,
      quote: {
        id,
        expiresAt: Date.parse(quote.expires_at),
        piExchangeRate: quote.payload.piExchangeRate,
        totalPi: Number(quote.total_pi),
      },
    });

  if (row.quote_id) {
    const { failed, paid, open } = await readPayments(client, row);
    if (failed) return unavailable();
    if (paid) {
      await close(client, row, "done");
      return refuse("already_paid");
    }
    for (const payment of open) {
      const live = await getPiPayment(payment.payment_id);
      if (!live.ok) return refuse("pi_unreachable", 503);
      const { status, transaction } = live.payment;
      if (transaction !== null && !status.cancelled && !status.user_cancelled) return refuse("payment_in_progress");
    }
    if (row.quote_expires_at && Date.parse(row.quote_expires_at) > Date.now()) {
      const held = await readQuote(client, uid, row.quote_id);
      return held.quote ? answer(row.quote_id, held.quote, row.updated_at) : unavailable();
    }
    if (quoteMayStillPay(row)) return refuse("quote_settling");
  }

  const quoteId = text(body.quoteId);
  if (!quoteId) return refuse("quote_required");
  if (!ID_PATTERN.test(quoteId) || quoteId === row.quote_id) return refuse("invalid_quote", 422);
  const { quote, failed } = await readQuote(client, uid, quoteId);
  if (failed) return unavailable();
  const point = quote ? readCoveredPoint(quote.payload.deliveryCoordinates) : null;
  if (
    !quote || Date.parse(quote.expires_at) <= Date.now() || quote.payload.mode !== "delivery" ||
    !sameItems(quote.payload.items, selection.items) || quote.payload.address !== selection.address ||
    point?.latitude !== selection.deliveryCoordinates.latitude || point?.longitude !== selection.deliveryCoordinates.longitude
  ) {
    return refuse("invalid_quote", 422);
  }
  if (row.quote_id) {
    const busy = await whyNotFree(client, row);
    if (busy) return busy;
  }
  const moved = await advance(client, row, {
    status: "claimed",
    quote_id: quoteId,
    quote_expires_at: quote.expires_at,
    previous_quote_ids: [...(row.previous_quote_ids ?? []), ...(row.quote_id ? [row.quote_id] : [])],
    expires_at: iso(Math.max(Date.parse(row.expires_at), Date.now() + CLAIMED_MS)),
  });
  // 23505: that quote already belongs to another purchase.
  if (moved.taken) return refuse("invalid_quote", 422);
  if (moved.failed) return unavailable();
  return moved.row ? answer(quoteId, quote, moved.row.updated_at) : refuse("changed");
}

async function cancel(client: AdminClient, row: IntentRow, app: boolean): Promise<Response> {
  if (!isLive(row)) return reply(200, { ok: true });
  if (row.status === "claimed") {
    // Someone may be about to sign: only the side that pays can stop it.
    if (app && quoteMayStillPay(row)) return refuse("in_pi_browser");
    const busy = await whyNotFree(client, row);
    if (busy) return busy;
  }
  const closed = await close(client, row, "cancelled");
  if (closed.failed) return unavailable();
  return closed.row ? reply(200, { ok: true }) : refuse("changed");
}

export async function POST(request: Request) {
  const opened = await open(request);
  if ("response" in opened) return opened.response;
  const { client, actor, app } = opened;
  if (overMemoryLimit(`checkout:${actor.uid}`, 30, 60_000)) return rateLimitedReply(60);
  const body = await readBody(request);
  if (!body) return refuse("invalid_request", 422);

  if (body.action === "create") {
    if (!app) return refuse("app_required", 403);
    if (!(await isOpenFor(client, actor.username))) return refuse("checkout_off", 403);
    return create(client, actor.uid, body);
  }
  if (body.action !== "claim" && body.action !== "cancel") return refuse("invalid_request", 422);
  if (body.action === "claim" && app) return refuse("pi_browser_required", 403);
  if (typeof body.id !== "string" || !UUID.test(body.id)) return refuse("invalid_request", 422);
  const { row, failed } = await readIntent(client, actor.uid, body.id);
  if (failed) return unavailable();
  if (!row) return refuse("not_found", 404);
  return body.action === "claim"
    ? claim(client, actor.uid, actor.username, row, body)
    : cancel(client, row, app);
}
