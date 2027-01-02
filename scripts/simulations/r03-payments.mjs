// End-to-end check of the Bloque 6B payment routes with an in-memory
// Supabase and a simulated Pi Platform API (no network, no real keys).
// Run from the project root: node --no-warnings <this file>
import { register } from "node:module";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

process.env.NEXT_PUBLIC_OMNIDROP_ENV = "pi_testnet";
process.env.PI_API_KEY = "test-pi-key";
process.env.OMNIDROP_SESSION_SECRET = "only-for-this-local-check";
delete process.env.PI_PLATFORM_API_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.OMNIDROP_SYNC_TOKEN;

const ROOT = pathToFileURL(`${process.cwd()}/`).href;
const FAKE = new URL("./fake-supabase.mjs", import.meta.url).href;
const hook = `
export async function resolve(specifier, context, next) {
  if (specifier === "@/lib/supabase/server") return next(${JSON.stringify(FAKE)}, context);
  if (specifier === "next/server") return next("next/server.js", context);
  if (specifier.startsWith("@/")) {
    const path = specifier.slice(2);
    return next(new URL(path.endsWith(".ts") ? path : path + ".ts", ${JSON.stringify(ROOT)}).href, context);
  }
  if ((specifier.startsWith("./") || specifier.startsWith("../")) && !/\\.[a-z]+$/i.test(specifier)) {
    return next(specifier + ".ts", context);
  }
  return next(specifier, context);
}`;
register(`data:text/javascript,${encodeURIComponent(hook)}`, import.meta.url);

// --- Simulated Pi Platform API ------------------------------------------------
const pi = { payments: new Map(), calls: [], intercept: null };
globalThis.fetch = async (url, init = {}) => {
  const href = String(url);
  const base = "https://api.minepi.com/v2/payments/";
  if (!href.startsWith(base)) throw new Error("unexpected fetch " + href);
  if (init.headers?.Authorization !== "Key test-pi-key") {
    return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
  }
  const [rawId, action] = href.slice(base.length).split("/");
  const id = decodeURIComponent(rawId);
  pi.calls.push(`${action ?? "get"}:${id}`);
  const payment = pi.payments.get(id);
  if (!payment) return new Response(JSON.stringify({ error: "payment_not_found" }), { status: 404 });
  const override = await pi.intercept?.(action ?? "get", payment);
  if (override) return override;
  if (action === "approve") payment.status.developer_approved = true;
  if (action === "cancel") payment.status.cancelled = true;
  if (action === "complete") {
    const { txid } = JSON.parse(init.body);
    if (!payment.transaction || payment.transaction.txid !== txid) {
      return new Response(JSON.stringify({ error: "invalid_txid" }), { status: 400 });
    }
    payment.status.developer_completed = true;
  }
  return new Response(JSON.stringify(payment), { status: 200, headers: { "content-type": "application/json" } });
};
const piPayment = (id, amount, metadata, userUid = "uid-1") => {
  pi.payments.set(id, {
    identifier: id,
    user_uid: userUid,
    amount,
    memo: pricing.paymentMemo(metadata.orderIds ?? []),
    metadata,
    from_address: "",
    to_address: "",
    direction: "user_to_app",
    created_at: "2026-12-02T12:00:00Z",
    network: "Pi Testnet",
    status: {
      developer_approved: false,
      transaction_verified: false,
      developer_completed: false,
      cancelled: false,
      user_cancelled: false,
    },
    transaction: null,
  });
};
const sign = (id, txid) => {
  pi.payments.get(id).transaction = { txid, verified: true, _link: "" };
};

// --- App modules --------------------------------------------------------------
const { db, controls } = await import(FAKE);
const shared = await import(`${ROOT}app/api/orders/shared.ts`);
const pricing = await import(`${ROOT}lib/omnidrop/pricing.ts`);
const data = await import(`${ROOT}lib/omnidrop/data.ts`);
const approve = await import(`${ROOT}app/api/pi/approve/route.ts`);
const complete = await import(`${ROOT}app/api/pi/complete/route.ts`);
const orders = await import(`${ROOT}app/api/orders/route.ts`);
const rules = await import(`${ROOT}app/api/orders/order-rules.ts`);

const token = shared.signSession({ uid: "uid-1", username: "tester", exp: Math.floor(Date.now() / 1000) + 3600 });
db.omnidrop_users.push(
  { pi_uid: "uid-1", username: "tester", role: "customer", actor_id: null, verification_status: "pi_verified" },
  { pi_uid: "uid-2", username: "other", role: "customer", actor_id: null, verification_status: "pi_verified" },
);
const call = async (handler, path, body, method = "POST", session = token) => {
  const response = await handler(
    new Request(`https://omnidrop.example${path}`, {
      method,
      headers: { authorization: `Bearer ${session}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
  return { status: response.status, body: await response.json() };
};

// A real server quote for 2 units of a demo product.
const NOW = Date.now();
const context = {
  config: { ...pricing.DEFAULT_PRICING_CONFIG },
  products: data.PRODUCTS,
  removedProductIds: [],
  stockStatus: {},
  promotions: [],
  placementRequests: [],
  storePauses: {},
  storeClosures: {},
  actorStatuses: {},
  storeCoordinates: (storeId) => data.getStore(storeId)?.coordinates,
  now: NOW,
};
const product = data.PRODUCTS[0];
const items = [{ productId: product.id, qty: 2 }];
const quoted = pricing.quoteCart(items, { latitude: -38.0055, longitude: -57.5426 }, null, context);
assert.equal(quoted.ok, true, "quote ok");
const addQuote = (id, expiresAt) =>
  db.omnidrop_quotes.push({
    id,
    customer_uid: "uid-1",
    city_id: "mar-del-plata",
    payload: { mode: "delivery", address: "Centro", items, ...quoted },
    total_pi: quoted.totalPi,
    expires_at: new Date(expiresAt).toISOString(),
    used_order_ids: [],
  });
addQuote("Q-test", NOW + 15 * 60_000);
addQuote("Q-old", NOW - 60_000);

const store = quoted.stores[0];
const draft = (id, storeQuote = store) => ({
  id,
  storeId: storeQuote.storeId,
  customer: "@tester",
  address: "Centro",
  items: data.encodeItems(storeQuote.lines.map((line) => ({ productId: line.productId, qty: line.qty, price: line.price }))),
  total: storeQuote.totalPi,
  status: "new",
  claimed: false,
  pickedUp: false,
  createdAt: NOW,
  platformCommissionPercent: storeQuote.commissionPercent,
  events: [{ status: "new", actor: "@tester", timestamp: new Date(NOW).toISOString() }],
});
const secrets = { pickupPin: "1234", pickupQrToken: "QRtoken-abcdefgh", deliveryPin: "5678" };
const ORDER = "OD-1234567890";
const expected = pricing.authorizeStoreOrder(store, { freeDelivery: false, commissionPercent: store.commissionPercent }).total;
const results = [];
const ok = (label) => results.push(`ok  ${label}`);

// A. Wrong amount: refused and cancelled at Pi, nothing recorded.
piPayment("PAY-BAD", expected + 1, { quoteId: "Q-test", orderIds: [ORDER] });
let res = await call(approve.POST, "/api/pi/approve", { paymentId: "PAY-BAD", quoteId: "Q-test", orders: [{ order: draft(ORDER), secrets }] });
assert.deepEqual([res.status, res.body.reason], [422, "amount_mismatch"]);
assert.ok(pi.calls.includes("cancel:PAY-BAD"));
assert.equal(db.omnidrop_payments.length, 0);
ok("wrong amount -> 422 amount_mismatch, payment cancelled at Pi, nothing recorded");

// B. Someone else's payment: refused, not touched.
piPayment("PAY-OTHER", expected, { quoteId: "Q-test", orderIds: [ORDER] }, "uid-2");
res = await call(approve.POST, "/api/pi/approve", { paymentId: "PAY-OTHER", quoteId: "Q-test", orders: [{ order: draft(ORDER), secrets }] });
assert.deepEqual([res.status, res.body.reason], [403, "payment_user_mismatch"]);
assert.ok(!pi.calls.includes("cancel:PAY-OTHER"));
ok("payment of another Pi user -> 403 payment_user_mismatch (not cancelled)");

// C. Expired quote: refused and cancelled.
piPayment("PAY-OLD", expected, { quoteId: "Q-old", orderIds: ["OD-1234567899"] });
res = await call(approve.POST, "/api/pi/approve", { paymentId: "PAY-OLD", quoteId: "Q-old", orders: [{ order: draft("OD-1234567899"), secrets }] });
assert.deepEqual([res.status, res.body.reason], [409, "quote_expired"]);
assert.ok(pi.calls.includes("cancel:PAY-OLD"));
ok("expired quote -> 409 quote_expired, payment cancelled at Pi");

// D. Right payment: approved once, recorded with the server-priced order.
piPayment("PAY-1", expected, { quoteId: "Q-test", orderIds: [ORDER] });
res = await call(approve.POST, "/api/pi/approve", { paymentId: "PAY-1", quoteId: "Q-test", orders: [{ order: draft(ORDER), secrets }] });
assert.equal(res.status, 200, JSON.stringify(res.body));
assert.equal(res.body.amountPi, expected);
const row = db.omnidrop_payments.find((item) => item.payment_id === "PAY-1");
assert.equal(row.status, "approved");
assert.deepEqual(row.order_ids, [ORDER]);
assert.equal(row.drafts.length, 1);
assert.equal(pi.calls.filter((item) => item === "approve:PAY-1").length, 1);
ok(`right payment -> 200, approved at Pi, recorded (amount π ${expected}, 1 order)`);

// E. The SDK retries the approval: same answer, no second approval.
res = await call(approve.POST, "/api/pi/approve", { paymentId: "PAY-1", quoteId: "Q-test", orders: [{ order: draft(ORDER), secrets }] });
assert.equal(res.status, 200);
assert.equal(pi.calls.filter((item) => item === "approve:PAY-1").length, 1);
assert.equal(db.omnidrop_payments.filter((item) => item.payment_id === "PAY-1").length, 1);
ok("approval retried -> 200, idempotent (one approval, one row)");

// F. The order cannot be created without the completed payment.
res = await call(orders.POST, "/api/orders", { order: draft(ORDER), secrets, quoteId: "Q-test" });
assert.deepEqual([res.status, res.body.reason], [402, "order_in_payment"]);
assert.equal(db.omnidrop_orders.length, 0);
res = await call(orders.POST, "/api/orders", { order: draft("OD-1234567800"), secrets, quoteId: "Q-test" });
assert.deepEqual([res.status, res.body.reason], [402, "payment_required"]);
ok("POST /api/orders before payment -> 402 order_in_payment (held by the payment, R3) / payment_required (no payment)");

// G. The user signs; a wrong txid is refused and nothing is created.
sign("PAY-1", "TX-REAL");
res = await call(complete.POST, "/api/pi/complete", { paymentId: "PAY-1", txid: "TX-FAKE" });
assert.deepEqual([res.status, res.body.reason], [422, "txid_mismatch"]);
assert.ok(!pi.calls.includes("complete:PAY-1"));
assert.equal(db.omnidrop_orders.length, 0);
ok("wrong txid -> 422 txid_mismatch, no completion, no order");

// H. Right txid: completed at Pi, then the paid order is created.
res = await call(complete.POST, "/api/pi/complete", { paymentId: "PAY-1", txid: "TX-REAL" });
assert.equal(res.status, 200, JSON.stringify(res.body));
assert.equal(res.body.orderStatus, "created");
assert.equal(db.omnidrop_orders.length, 1);
const saved = db.omnidrop_orders[0];
assert.equal(saved.id, ORDER);
assert.equal(saved.customer_uid, "uid-1");
assert.equal(saved.payload.payment.paymentId, "PAY-1");
assert.equal(saved.payload.payment.txid, "TX-REAL");
assert.match(saved.payload.events[0].note, /Pagado con Pi Testnet/);
assert.equal(saved.payload.total, expected);
assert.equal(saved.payload.pickupPin, undefined, "no secrets in the payload");
assert.ok(db.omnidrop_order_secrets.find((item) => item.order_id === ORDER)?.pickup_pin_hash);
assert.ok(db.omnidrop_quotes.find((item) => item.id === "Q-test").used_order_ids.some((use) => use.orderId === ORDER));
const completedRow = db.omnidrop_payments.find((item) => item.payment_id === "PAY-1");
assert.deepEqual([completedRow.status, completedRow.order_status, completedRow.txid, completedRow.drafts], ["completed", "created", "TX-REAL", null]);
assert.equal(pi.calls.filter((item) => item === "complete:PAY-1").length, 1);
ok("right txid -> 200, completed at Pi, paid order created (payment in payload, codes hashed apart, quote used, drafts cleared)");

// I. The SDK retries the completion: same answer, nothing duplicated.
res = await call(complete.POST, "/api/pi/complete", { paymentId: "PAY-1", txid: "TX-REAL" });
assert.equal(res.status, 200);
assert.equal(db.omnidrop_orders.length, 1);
assert.equal(pi.calls.filter((item) => item === "complete:PAY-1").length, 1);
ok("completion retried -> 200, idempotent (one completion, one order)");

// J. The device's sync push of the same order: already exists (adopted).
res = await call(orders.POST, "/api/orders", { order: draft(ORDER), secrets, quoteId: "Q-test" });
assert.deepEqual([res.status, res.body.reason], [409, "already_exists"]);
assert.equal(res.body.order.payload.payment.paymentId, "PAY-1");
ok("device sync push of the paid order -> 409 already_exists with the server copy");

// K. A second payment for the same quote is refused (the store was already used).
piPayment("PAY-2", expected, { quoteId: "Q-test", orderIds: ["OD-1234567891"] });
res = await call(approve.POST, "/api/pi/approve", { paymentId: "PAY-2", quoteId: "Q-test", orders: [{ order: draft("OD-1234567891"), secrets }] });
assert.equal(res.status, 409);
assert.ok(pi.calls.includes("cancel:PAY-2"));
ok(`second payment on a paid quote -> 409 ${res.body.reason}, cancelled at Pi`);

// L. Cancelling the paid order: manual refund, no simulated-balance refund.
const current = db.omnidrop_orders[0];
const simulated = structuredClone(current);
simulated.id = simulated.payload.id = "OD-REFUND-FAIL";
delete simulated.payload.payment;
const cancelled = {
  ...current.payload,
  status: "cancelled",
  events: [...current.payload.events, { status: "cancelled", actor: "@tester", timestamp: new Date().toISOString() }],
};
delete cancelled.payment; // a device cannot remove or change it
res = await call(orders.PATCH, "/api/orders", { order: cancelled, baseUpdatedAt: current.updated_at }, "PATCH");
assert.equal(res.status, 200, JSON.stringify(res.body));
const after = db.omnidrop_orders[0].payload;
assert.equal(after.status, "cancelled");
assert.equal(after.paymentRefund, "pending_manual");
assert.equal(after.payment.paymentId, "PAY-1");
assert.equal(db.omnidrop_ledger.find((entry) => entry.id === `refund:${ORDER}`), undefined);
ok("cancel of the paid order -> paymentRefund pending_manual, payment kept, no TEST_PI refund in the ledger");

db.omnidrop_orders.push(simulated);
controls.fail.push({ table: "omnidrop_ledger", op: "upsert" });
res = await call(orders.PATCH, "/api/orders", {
  order: { ...cancelled, id: simulated.id }, baseUpdatedAt: simulated.updated_at,
}, "PATCH");
assert.equal(res.status, 200, JSON.stringify(res.body));
const refunds = () => db.omnidrop_ledger.filter((entry) => entry.id === `refund:${simulated.id}`);
assert.deepEqual([simulated.payload.status, simulated.payload.ledgerPending, refunds().length], ["cancelled", true, 0]);
for (const reading of [1, 2]) {
  res = await call(orders.GET, "/api/orders", undefined, "GET");
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual([simulated.payload.ledgerPending, refunds().map((entry) => entry.amount)], [undefined, [simulated.payload.total]], reading);
}
ok("failed TEST_PI refund -> the order stays marked, and the next reading writes it in the ledger, only once");

// M (updated in R4). A "mandado" of a real store with products -> 400; a real
// mandado of a Pi session without its courier quote -> 402 (R4 decision 1).
res = await call(orders.POST, "/api/orders", {
  order: { ...draft("OD-COURIER-1"), isCourier: true, status: "ready" },
  secrets: { pickupPin: "1234", deliveryPin: "4321" },
});
assert.deepEqual([res.status, res.body.reason], [400, "courier_mismatch"]);
res = await call(orders.POST, "/api/orders", {
  order: { ...draft("OD-COURIER-1"), storeId: "courier-express", items: "", isCourier: true, status: "ready" },
  secrets: { pickupPin: "1234", deliveryPin: "4321" },
});
assert.deepEqual([res.status, res.body.reason], [402, "courier_quote_required"]);
ok("R4: mandado with store products -> 400 courier_mismatch; mandado without courier quote -> 402 courier_quote_required");

// ===================== R3 =====================
const freshQuote = (id) => addQuote(id, Date.now() + 15 * 60_000);
const approveOne = (paymentId, quoteId, orderDraft, amount, extra = {}) => {
  piPayment(paymentId, amount, { quoteId, orderIds: [orderDraft.id] });
  return call(approve.POST, "/api/pi/approve", { paymentId, quoteId, orders: [{ order: orderDraft, secrets }], ...extra });
};
const withoutDelivery = pricing.authorizeStoreOrder(store, { freeDelivery: true, commissionPercent: store.commissionPercent }).total;
assert.ok(withoutDelivery < expected, "the test store charges a rider fee");

// C1: a device-claimed free delivery is ignored on a real payment.
freshQuote("Q-C1");
res = await approveOne("PAY-C1-CHEAP", "Q-C1", { ...draft("OD-2000000001"), freeDelivery: true, total: withoutDelivery }, withoutDelivery);
assert.deepEqual([res.status, res.body.reason], [422, "amount_mismatch"]);
assert.ok(pi.calls.includes("cancel:PAY-C1-CHEAP"));
ok(`C1 device claims free delivery and pays π ${withoutDelivery} -> 422 amount_mismatch (server charges π ${expected}), cancelled at Pi`);
res = await approveOne(
  "PAY-C1",
  "Q-C1",
  { ...draft("OD-2000000002"), freeDelivery: true, platformCommissionPercent: store.commissionPercent - 1 },
  expected,
);
assert.equal(res.status, 200, JSON.stringify(res.body));
const c1 = db.omnidrop_payments.find((p) => p.payment_id === "PAY-C1").drafts[0].order;
assert.equal(c1.freeDelivery, undefined);
assert.equal(c1.total, expected);
assert.equal(c1.platformCommissionPercent, store.commissionPercent);
ok("C1 full price approved: stored order has no freeDelivery and the quoted commission (device's -1 point ignored)");

// C2: one order per store in a payment; POST never creates an order held by a payment.
freshQuote("Q-C2");
piPayment("PAY-C2-TWO", expected * 2, { quoteId: "Q-C2", orderIds: ["OD-2000000011", "OD-2000000012"] });
res = await call(approve.POST, "/api/pi/approve", {
  paymentId: "PAY-C2-TWO",
  quoteId: "Q-C2",
  orders: [{ order: draft("OD-2000000011"), secrets }, { order: draft("OD-2000000012"), secrets }],
});
assert.deepEqual([res.status, res.body.reason], [422, "duplicate_store"]);
assert.ok(pi.calls.includes("cancel:PAY-C2-TWO"));
ok("C2 two orders of the same store in one payment -> 422 duplicate_store, cancelled at Pi");
db.omnidrop_payments.push({
  payment_id: "PAY-C2-MISSING", customer_uid: "uid-1", quote_id: "Q-C2-old", amount_pi: expected,
  order_ids: ["OD-2000000013"], drafts: null, status: "completed", order_status: "missing", txid: "TX-M", network: "Pi Testnet",
});
const forged = { ...draft("OD-2000000013"), storeId: "other-store", total: 999 };
res = await call(orders.POST, "/api/orders", { order: forged, secrets });
assert.deepEqual([res.status, res.body.reason], [402, "paid_order_missing"]);
assert.ok(!db.omnidrop_orders.some((o) => o.id === "OD-2000000013"));
ok("C2 POST of an id from a completed payment without its order -> 402 paid_order_missing, nothing created");

// M2: a temporary failure keeps the payment pending; the retry creates the order.
freshQuote("Q-M2");
res = await approveOne("PAY-M2", "Q-M2", draft("OD-2000000021"), expected);
assert.equal(res.status, 200, JSON.stringify(res.body));
sign("PAY-M2", "TX-M2");
controls.fail.push({ table: "omnidrop_quotes", op: "select" });
res = await call(complete.POST, "/api/pi/complete", { paymentId: "PAY-M2", txid: "TX-M2" });
assert.deepEqual([res.status, res.body.reason], [503, "orders_pending"]);
let m2 = db.omnidrop_payments.find((p) => p.payment_id === "PAY-M2");
assert.deepEqual([m2.status, m2.order_status, m2.drafts?.length], ["completed", "pending", 1]);
assert.ok(!db.omnidrop_orders.some((o) => o.id === "OD-2000000021"));
res = await call(complete.POST, "/api/pi/complete", { paymentId: "PAY-M2", txid: "TX-M2" });
assert.equal(res.status, 200, JSON.stringify(res.body));
assert.equal(res.body.orderStatus, "created");
m2 = db.omnidrop_payments.find((p) => p.payment_id === "PAY-M2");
assert.deepEqual([m2.order_status, m2.drafts], ["created", null]);
assert.ok(db.omnidrop_orders.some((o) => o.id === "OD-2000000021"));
assert.equal(pi.calls.filter((c) => c === "complete:PAY-M2").length, 1);
ok("M2 quotes store down at completion -> 503 orders_pending (pending, drafts kept); retry -> 200 created, Pi completed once");
freshQuote("Q-M2b");
res = await approveOne("PAY-M2b", "Q-M2b", draft("OD-2000000022"), expected);
sign("PAY-M2b", "TX-M2b");
controls.fail.push({ table: "omnidrop_orders", op: "insert" });
res = await call(complete.POST, "/api/pi/complete", { paymentId: "PAY-M2b", txid: "TX-M2b" });
assert.deepEqual([res.status, res.body.reason], [503, "orders_pending"]);
res = await call(complete.POST, "/api/pi/complete", { paymentId: "PAY-M2b", txid: "TX-M2b" });
assert.deepEqual([res.status, res.body.orderStatus], [200, "created"]);
ok("M2 order insert failing once -> 503 orders_pending; retry -> created");

// M3: two live payments on one quote — the unique index lets only one win.
freshQuote("Q-M3");
controls.beforeInsert = (table) => {
  if (table === "omnidrop_payments") {
    db.omnidrop_payments.push({
      payment_id: "PAY-M3-RIVAL", customer_uid: "uid-1", quote_id: "Q-M3", amount_pi: expected,
      order_ids: ["OD-2000000031"], drafts: [], status: "approved", order_status: "pending",
    });
  }
};
res = await approveOne("PAY-M3", "Q-M3", draft("OD-2000000032"), expected);
assert.deepEqual([res.status, res.body.reason], [409, "quote_in_payment"]);
assert.ok(pi.calls.includes("cancel:PAY-M3"));
assert.ok(!pi.calls.includes("approve:PAY-M3"));
assert.ok(!db.omnidrop_payments.some((p) => p.payment_id === "PAY-M3"));
ok("M3 a rival payment recorded the quote first (race) -> 409 quote_in_payment, cancelled at Pi, never approved");
freshQuote("Q-M3b");
piPayment("PAY-M3-STALE", expected, { quoteId: "Q-M3b", orderIds: ["OD-2000000033"] });
db.omnidrop_payments.push({
  payment_id: "PAY-M3-STALE", customer_uid: "uid-1", quote_id: "Q-M3b", amount_pi: expected,
  order_ids: ["OD-2000000033"], drafts: [], status: "approved", order_status: "pending",
});
res = await approveOne("PAY-M3b", "Q-M3b", draft("OD-2000000034"), expected);
assert.equal(res.status, 200, JSON.stringify(res.body));
assert.ok(pi.calls.includes("cancel:PAY-M3-STALE"));
assert.equal(db.omnidrop_payments.find((p) => p.payment_id === "PAY-M3-STALE").status, "cancelled");
ok("M3 an unsigned older payment on the quote is cancelled at Pi (not only in the table); the new one is approved");

// M7: two orders of the same store racing on one quote use.
freshQuote("Q-M7");
const m7 = async (id) => {
  const check = await rules.applyQuote(client7, "Q-M7", { ...draft(id), customer: "@tester" }, actor7);
  assert.ok(!("reason" in check), JSON.stringify(check));
  return check;
};
const { getSupabaseAdminClient } = await import(FAKE);
const client7 = getSupabaseAdminClient();
const actor7 = { kind: "pi", uid: "uid-1", username: "tester", role: "customer", actorId: null, label: "pi:uid-1" };
const first = await m7("OD-2000000041");
const second = await m7("OD-2000000042"); // both read the quote before either was marked
let out1 = await rules.insertNewOrder(client7, actor7, first.order, secrets, first);
let out2 = await rules.insertNewOrder(client7, actor7, second.order, secrets, second);
assert.equal(out1.ok, true);
assert.deepEqual([out2.ok, out2.reason], [false, "quote_used"]);
assert.ok(!db.omnidrop_orders.some((o) => o.id === "OD-2000000042"));
assert.deepEqual(db.omnidrop_quotes.find((q) => q.id === "Q-M7").used_order_ids.map((u) => u.orderId), ["OD-2000000041"]);
ok("M7 two orders of one store on the same quote at once -> first kept, second undone with quote_used (atomic omnidrop_quote_use)");
out1 = await rules.insertNewOrder(client7, actor7, first.order, secrets, first);
assert.deepEqual([out1.ok, out1.reason], [false, "already_exists"]);
freshQuote("Q-M7b");
controls.rpcMissing = true;
const a = await rules.applyQuote(client7, "Q-M7b", { ...draft("OD-2000000043"), customer: "@tester" }, actor7);
out1 = await rules.insertNewOrder(client7, actor7, a.order, secrets, a);
assert.equal(out1.ok, true);
assert.deepEqual(db.omnidrop_quotes.find((q) => q.id === "Q-M7b").used_order_ids.map((u) => u.orderId), ["OD-2000000043"]);
controls.rpcMissing = false;
ok("M7 SQL not run yet (function missing) -> falls back to the previous update: order created, quote marked");

// ===================== HOR-E =====================
// The store's live state, as the merchant panel saves it in the shared state.
const sid = store.storeId;
const storeState = (operations, actorStatuses = {}) =>
  db.omnidrop_shared_state.splice(0, Infinity,
    { key: "merchant_operations", value: operations },
    { key: "platform_config", value: { actorStatuses } });
const approveE2 = () =>
  call(approve.POST, "/api/pi/approve", { paymentId: "PAY-E2", quoteId: "Q-E1", orders: [{ order: draft("OD-2000000051"), secrets }] });

// E1: after the quote the store closes, goes into high demand or is suspended.
freshQuote("Q-E1");
for (const [name, operations, statuses] of [
  ["closed", { storeClosures: { [sid]: Date.now() } }, {}],
  ["busy", { storePauses: { [sid]: { since: Date.now(), until: null } } }, {}],
  ["suspended", {}, { [sid]: false }],
]) {
  storeState(operations, statuses);
  const id = `PAY-E1-${name}`;
  res = await approveOne(id, "Q-E1", draft("OD-2000000051"), expected);
  assert.deepEqual([res.status, res.body.reason, res.body.detail], [422, "store_paused", sid], name);
  assert.ok(pi.calls.includes(`cancel:${id}`) && !pi.calls.includes(`approve:${id}`), name);
  assert.ok(!db.omnidrop_payments.some((p) => p.payment_id === id), name);
}
ok("HOR-E store closed / high demand / suspended between the quote and the approval -> 422 store_paused (its store), cancelled at Pi, never approved, nothing recorded");

// E2: the shared state cannot be read: never taken as open; the SDK retry approves.
storeState({});
controls.fail.push({ table: "omnidrop_shared_state", op: "select" });
res = await approveOne("PAY-E2", "Q-E1", draft("OD-2000000051"), expected);
assert.deepEqual([res.status, res.body.reason], [503, "availability_unavailable"]);
assert.ok(!pi.calls.includes("cancel:PAY-E2") && !pi.calls.includes("approve:PAY-E2"));
assert.ok(!db.omnidrop_payments.some((p) => p.payment_id === "PAY-E2"));
res = await approveE2();
assert.equal(res.status, 200, JSON.stringify(res.body));
assert.equal(pi.calls.filter((c) => c === "approve:PAY-E2").length, 1);
ok("HOR-E shared state unreadable at approval -> 503 availability_unavailable (not cancelled, not approved); SDK retry with the store open -> 200 on the same quote");

// E3: the store closes once Pi approved: the retry stays idempotent, the paid order is kept.
storeState({ storeClosures: { [sid]: Date.now() } });
res = await approveE2();
assert.equal(res.status, 200, JSON.stringify(res.body));
assert.equal(pi.calls.filter((c) => c === "approve:PAY-E2").length, 1);
assert.ok(!pi.calls.includes("cancel:PAY-E2"));
sign("PAY-E2", "TX-E2");
res = await call(complete.POST, "/api/pi/complete", { paymentId: "PAY-E2", txid: "TX-E2" });
assert.deepEqual([res.status, res.body.orderStatus], [200, "created"], JSON.stringify(res.body));
assert.ok(db.omnidrop_orders.some((o) => o.id === "OD-2000000051"));
ok("HOR-E store closes after Pi approved -> approval retry 200 (no second approval, not cancelled); the signed payment completes and its paid order is created");

// E4: recorded here but not approved at Pi yet (Pi did not answer); the store is still closed.
freshQuote("Q-E4");
piPayment("PAY-E4", expected, { quoteId: "Q-E4", orderIds: ["OD-2000000054"] });
db.omnidrop_payments.push({
  payment_id: "PAY-E4", customer_uid: "uid-1", quote_id: "Q-E4", amount_pi: expected, order_ids: ["OD-2000000054"],
  drafts: [{ order: draft("OD-2000000054"), secrets }], status: "approved", order_status: "pending", network: "Pi Testnet",
});
const approveE4 = () =>
  call(approve.POST, "/api/pi/approve", { paymentId: "PAY-E4", quoteId: "Q-E4", orders: [{ order: draft("OD-2000000054"), secrets }] });
res = await approveE4();
assert.deepEqual([res.status, res.body.reason, res.body.detail], [422, "store_paused", sid]);
assert.ok(pi.calls.includes("cancel:PAY-E4") && !pi.calls.includes("approve:PAY-E4"));
const e4 = db.omnidrop_payments.find((p) => p.payment_id === "PAY-E4");
assert.deepEqual([e4.status, e4.drafts], ["cancelled", null]);
res = await approveE4();
assert.deepEqual([res.status, res.body.reason], [409, "payment_cancelled"]);
db.omnidrop_shared_state.length = 0;
ok("HOR-E recorded payment not approved at Pi yet, store closed -> retry 422 store_paused, cancelled at Pi and here, never approved; next retry 409 payment_cancelled");

// H-HOR-02: use a second customer so R10 remains active throughout these retries.
const session2 = shared.signSession({ uid: "uid-2", username: "other", exp: Math.floor(NOW / 1000) + 3600 });
const secondProduct = data.PRODUCTS.find((p) => p.storeId !== sid);
const cart = [...items, { productId: secondProduct.id, qty: 1 }];
const multi = pricing.quoteCart(cart, { latitude: -38.0055, longitude: -57.5426 }, null, context);
assert.equal(multi.ok, true);
assert.equal(multi.stores.length, 2);
const closeSecond = () => storeState({ storeClosures: { [secondProduct.storeId]: Date.now() } });
let nextOrder = 2000000100;
async function pendingCart(name, recorded = true) {
  storeState({});
  pi.intercept = null;
  const paymentId = `PAY-${name}`, quoteId = `Q-${name}`;
  const orders = multi.stores.map((s) => ({ order: draft(`OD-${nextOrder++}`, s), secrets }));
  const orderIds = orders.map(({ order }) => order.id);
  db.omnidrop_quotes.push({
    id: quoteId, customer_uid: "uid-2", city_id: "mar-del-plata",
    payload: { mode: "delivery", address: "Centro", items: cart, ...multi },
    total_pi: multi.totalPi, expires_at: new Date(NOW + 900_000).toISOString(), used_order_ids: [],
  });
  piPayment(paymentId, multi.totalPi, { quoteId, orderIds }, "uid-2");
  const retry = () => call(approve.POST, "/api/pi/approve", { paymentId, quoteId, orders }, "POST", session2);
  const row = () => db.omnidrop_payments.find((p) => p.payment_id === paymentId);
  if (recorded) {
    // The server priced and saved both orders, but Pi never received the approval.
    pi.intercept = (action) => {
      if (action === "approve") throw new Error("offline");
    };
    const first = await retry();
    assert.deepEqual([first.status, first.body.reason], [503, "pi_unreachable"]);
    assert.equal(row().drafts.length, 2);
    pi.intercept = null;
  }
  closeSecond();
  const start = pi.calls.length;
  const calls = () => pi.calls.slice(start).map((entry) => entry.split(":")[0]);
  return { paymentId, orderIds, retry, row, saved: structuredClone(row()), calls };
}

for (const recorded of [true, false]) {
  const c = await pendingCart(`DENIED-${recorded}`, recorded);
  pi.intercept = (action) => action === "cancel" ? new Response("{}", { status: 409 }) : undefined;
  res = await c.retry();
  assert.deepEqual([res.status, res.body.reason], [503, "store_cancel_unconfirmed"]);
  assert.deepEqual(c.calls(), ["get", "cancel", "get"]);
  assert.deepEqual(c.row(), c.saved);
}
ok("HOR-E rejected cancellation and still-open Pi payment -> 503, recorded drafts unchanged, no new approval");

for (const outcome of ["unreachable", "contradictory"]) {
  const c = await pendingCart(outcome);
  let cancelling = false;
  pi.intercept = (action, payment) => {
    if (action === "cancel") cancelling = true;
    if (!cancelling) return;
    if (outcome === "unreachable") throw new Error("offline");
    // A cancellation response with an approval is unsafe even if a stale
    // read then reports just the cancellation.
    return Response.json({ ...payment, status: { ...payment.status,
      cancelled: true, developer_approved: action === "cancel" } });
  };
  res = await c.retry();
  assert.deepEqual([res.status, res.body.reason], [503, "store_cancel_unconfirmed"]);
  assert.deepEqual(c.calls(), ["get", "cancel", "get"]);
  assert.deepEqual(c.row(), c.saved);
}
ok("HOR-E cancellation and GET unavailable or conflicting approval flags -> 503, both drafts unchanged");

for (const outcome of ["approved", "signed", "new-approved"]) {
  const c = await pendingCart(outcome, outcome !== "new-approved");
  pi.intercept = (action, payment) => {
    if (action !== "cancel") return;
    if (outcome === "signed") {
      sign(c.paymentId, "TX-SIGNED");
      return Response.json({ ...payment, identifier: "wrong-id", transaction: null,
        status: { ...payment.status, cancelled: true } });
    }
    payment.status.developer_approved = true;
    throw new DOMException("timeout", "TimeoutError");
  };
  res = await c.retry();
  assert.deepEqual([res.status, res.body.orderIds], [200, c.orderIds]);
  assert.deepEqual(c.calls(), ["get", "cancel", "get"]);
  assert.equal(c.row().drafts.length, 2);
  if (c.saved) assert.deepEqual(c.row(), c.saved);
  assert.equal((await c.retry()).status, 200);
  assert.deepEqual(c.calls(), ["get", "cancel", "get", "get"]);
  if (outcome === "signed") {
    const done = await call(complete.POST, "/api/pi/complete",
      { paymentId: c.paymentId, txid: "TX-SIGNED" }, "POST", session2);
    assert.deepEqual([done.status, done.body.orderStatus, done.body.orderIds], [200, "created", c.orderIds]);
  }
}
ok("HOR-E timeout or wrong cancellation ID -> GET recovers concurrent approval or signature, both paid orders complete");

{
  const c = await pendingCart("DB-ERROR");
  controls.fail.push({ table: "omnidrop_payments", op: "update" });
  res = await c.retry();
  assert.deepEqual([res.status, res.body.reason], [503, "store_cancel_write_failed"]);
  assert.deepEqual(c.row(), c.saved);
  assert.equal(pi.payments.get(c.paymentId).status.cancelled, true);
  storeState({}); // Even after reopening, repair the local row, never re-approve.
  res = await c.retry();
  assert.deepEqual([res.status, res.body.reason], [409, "payment_cancelled"]);
  assert.deepEqual([c.row().status, c.row().drafts], ["cancelled", null]);
  assert.deepEqual(c.calls(), ["get", "cancel", "get"]);
}
ok("HOR-E database write failure -> 503, drafts kept until GET confirms cancellation on retry after reopening");

{
  const c = await pendingCart("TX-RACE");
  pi.intercept = (action) => {
    if (action === "cancel") c.row().txid = "TX-CONCURRENT";
  };
  res = await c.retry();
  assert.deepEqual([res.status, res.body.reason], [503, "store_cancel_write_failed"]);
  assert.deepEqual(c.row(), { ...c.saved, txid: "TX-CONCURRENT" });
}
ok("HOR-E concurrent local txid -> conditional update matches zero rows, 503, drafts kept");

{
  const c = await pendingCart("CONCURRENT");
  // Hold the first cancel until a second retry has observed the same unsigned payment.
  const both = Promise.withResolvers();
  let attempts = 0;
  pi.intercept = async (action, payment) => {
    if (action !== "cancel") return;
    if (++attempts === 1) {
      await both.promise;
      return new Response("{}", { status: 409 });
    }
    payment.status.cancelled = true;
    both.resolve();
    return Response.json(payment);
  };
  const replies = await Promise.all([c.retry(), c.retry()]);
  replies.sort((a, b) => a.status - b.status);
  assert.deepEqual(replies.map((r) => [r.status, r.body.reason]), [
    [422, "store_paused"], [503, "store_cancel_write_failed"],
  ]);
  assert.equal(replies[0].body.detail, secondProduct.storeId);
  assert.equal(c.calls().filter((a) => a === "get").length, 3);
  assert.ok(!c.calls().includes("approve"));
  assert.deepEqual([c.row().status, c.row().drafts], ["cancelled", null]);
  assert.equal((await c.retry()).status, 409);
}
pi.intercept = null;
storeState({});
ok("HOR-E two retries with only the second store closed -> one confirmed write, no partial approval");

console.log(results.join("\n"));
console.log(`\n${results.length} checks passed`);
