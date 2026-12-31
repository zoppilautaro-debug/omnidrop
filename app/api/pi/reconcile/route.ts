import { getPiPayment } from "@/lib/omnidrop/pi-platform-server";
import {
  USERS_TABLE,
  isRecord,
  overMemoryLimit,
  rateLimitedReply,
  readBody,
  reply,
  text,
  type AdminClient,
} from "@/app/api/orders/shared";
import { PAYMENTS_TABLE } from "@/app/api/orders/order-rules";
import { PAYMENT_ID_PATTERN, openPaymentRequest, type PiActor } from "../payments";
import { settlePayment } from "../settle";

/**
 * POST /api/pi/reconcile — finishes the payments that were signed in the wallet and never got
 * their order: the app was closed before the completion, or the database failed after it (then
 * Pi reports nothing any more). It never charges, cancels nor refunds.
 *
 * {}                               the caller's own payments; the app asks after each sign-in.
 * { scope: "all" }                 the Propietario (role admin), from /admin: those of everybody, and
 *                                  what is left to look at by hand (paid without an order, or
 *                                  cancelled after paying).
 * { scope: "all", refunded: id }   the Propietario already gave that payment back from the app wallet:
 *                                  it leaves the list. A note for the team, it moves no money.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NOTES_TABLE = "omnidrop_shared_state";
const NOTE = "payment_refunded:";
/** Unsigned payments are many and harmless: Pi is asked about the newest of these. */
const OWN_LIMIT = 5;
const ALL_LIMIT = 50;
const REVIEW_LIMIT = 100;
/** The phone that is paying right now ends its own payment. */
const SETTLING_MS = 2 * 60_000;

interface OpenPayment {
  payment_id: string;
  customer_uid: string;
  status: string;
}

/** Null when the table could not be read. */
async function readOpen(client: AdminClient, uid: string | null): Promise<OpenPayment[] | null> {
  const limit = uid ? OWN_LIMIT : ALL_LIMIT;
  const list = (status: string) => {
    const query = client
      .from(PAYMENTS_TABLE)
      .select("payment_id,customer_uid,status")
      .eq("status", status)
      .eq("order_status", "pending")
      .lt("updated_at", new Date(Date.now() - SETTLING_MS).toISOString());
    return (uid ? query.eq("customer_uid", uid) : query).order("created_at", { ascending: false }).limit(limit);
  };
  // Apart, so that many abandoned payments never hide one already charged.
  const [charged, approved] = await Promise.all([list("completed"), list("approved")]);
  if (charged.error || approved.error) return null;
  return [...(charged.data as OpenPayment[]), ...(approved.data as OpenPayment[])];
}

/** How many got their orders now, and those that are signed but could not be finished. */
async function settleOpen(client: AdminClient, open: OpenPayment[], label: string) {
  let settled = 0;
  const stuck: string[] = [];
  // Nothing was signed: there is nothing to finish. A cancelled one is closed here too.
  const signed = await Promise.all(open.map(async ({ payment_id: id, status }) => {
    if (status === "completed") return true;
    const live = await getPiPayment(id);
    if (!live.ok) return false;
    const { transaction, status: state } = live.payment;
    return transaction !== null || state.cancelled || state.user_cancelled;
  }));
  for (const { payment_id: id, customer_uid: uid } of open.filter((_, index) => signed[index])) {
    const customer: PiActor = { kind: "pi", label, uid, username: "", role: "customer", actorId: null };
    const result = await settlePayment(client, customer, id, null);
    // Closed without an order is not recovered: it goes to the list below.
    if (result.status === 200) settled += result.body.orderStatus === "created" ? 1 : 0;
    else if (result.status !== 409) stuck.push(id);
  }
  return { settled, stuck };
}

/** What only a person can solve: paid and without an order, or cancelled after paying. */
async function readReview(client: AdminClient, stuck: string[]) {
  const [payments, cancelled, notes] = await Promise.all([
    client
      .from(PAYMENTS_TABLE)
      .select("payment_id,customer_uid,amount_pi,created_at,order_ids,order_status")
      .eq("status", "completed")
      .in("order_status", ["missing", "pending"])
      .order("created_at", { ascending: false })
      .limit(REVIEW_LIMIT),
    client
      .from("omnidrop_orders")
      .select("id,customer_uid,payload,created_at")
      .eq("status", "cancelled")
      .eq("payload->>paymentRefund", "pending_manual")
      .order("created_at", { ascending: false })
      .limit(REVIEW_LIMIT),
    client.from(NOTES_TABLE).select("key").like("key", `${NOTE}%`).limit(1000),
  ]);
  if (payments.error || cancelled.error || notes.error) return null;
  const done = new Set((notes.data as { key: string }[]).map((note) => note.key.slice(NOTE.length)));
  const found = [
    ...(payments.data as { payment_id: string; customer_uid: string; amount_pi: number; created_at: string; order_ids: string[] }[])
      .map((row) => ({
        // One payment, all its orders: the whole amount goes back.
        ref: row.payment_id, paymentId: row.payment_id, uid: row.customer_uid, amountPi: Number(row.amount_pi),
        orderIds: row.order_ids, at: row.created_at,
        kind: stuck.includes(row.payment_id) ? "retrying" : "no_order",
      })),
    ...(cancelled.data as { id: string; customer_uid: string | null; payload: unknown; created_at: string }[]).flatMap((row) => {
      const order = isRecord(row.payload) ? row.payload : {};
      const paymentId = isRecord(order.payment) ? text(order.payment.paymentId) : null;
      // A cart of several stores is one payment: only this order's part goes back.
      return paymentId
        ? [{ ref: `${paymentId}:${row.id}`, paymentId, uid: row.customer_uid ?? "", amountPi: Number(order.total) || 0,
            orderIds: [row.id], at: row.created_at, kind: "cancelled" }]
        : [];
    }),
  ].filter((item) => !done.has(item.ref));
  const uids = [...new Set(found.map((item) => item.uid))];
  const users = uids.length > 0
    ? await client.from(USERS_TABLE).select("pi_uid,username").in("pi_uid", uids)
    : { data: [], error: null };
  if (users.error) return null;
  const names = new Map((users.data as { pi_uid: string; username: string }[]).map((user) => [user.pi_uid, user.username]));
  return found.map(({ uid, ...item }) => ({ ...item, username: names.get(uid) ?? "" }));
}

const REF = /^([A-Za-z0-9_-]{1,128})(?::[A-Za-z0-9_-]{1,80})?$/;

export async function POST(request: Request) {
  const opened = await openPaymentRequest(request);
  if ("response" in opened) return opened.response;
  const { client, actor } = opened;
  if (overMemoryLimit(`reconcile:${actor.uid}`, actor.role === "admin" ? 30 : 6, 60_000)) return rateLimitedReply(60);
  const body = await readBody(request);
  const unavailable = () => reply(503, { ok: false, reason: "payments_unavailable" });

  if (body?.scope !== "all") {
    const open = await readOpen(client, actor.uid);
    if (!open) return unavailable();
    const { settled } = await settleOpen(client, open, actor.label);
    return reply(200, { ok: true, settled });
  }

  if (actor.role !== "admin") return reply(403, { ok: false, reason: "role_forbidden" });
  if (body.refunded !== undefined) {
    const ref = text(body.refunded);
    const paymentId = ref && REF.exec(ref)?.[1];
    if (!ref || !paymentId || !PAYMENT_ID_PATTERN.test(paymentId)) return reply(422, { ok: false, reason: "invalid_payment" });
    const { error } = await client.from(NOTES_TABLE).upsert(
      { key: NOTE + ref, value: { by: actor.username }, updated_at: new Date().toISOString(), updated_by: actor.label },
      { onConflict: "key" },
    );
    return error ? unavailable() : reply(200, { ok: true });
  }
  const open = await readOpen(client, null);
  if (!open) return unavailable();
  const { settled, stuck } = await settleOpen(client, open, actor.label);
  const review = await readReview(client, stuck);
  return review ? reply(200, { ok: true, settled, review }) : unavailable();
}
