// Security hardening (block 50): the attacks and failures of the audit, one by one. Payments that
// were signed and never got their order, forged orders and payments, what a rider reads and takes,
// what a store saves, positions far away, and how a build without its environment ends.
// In-memory Supabase and simulated Pi Platform API: no network, no real keys. From the project root:
//   node --no-warnings --experimental-strip-types scripts/simulations/s50-hardening.mjs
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

const reconcile = await import(`${ROOT}app/api/pi/reconcile/route.ts`);
const custody = await import(`${ROOT}app/api/orders/custody/route.ts`);
const sharedState = await import(`${ROOT}app/api/shared-state/route.ts`);
const location = await import(`${ROOT}app/api/rider-location/route.ts`);
const { OWN_STORE_MAX_CHARS } = await import(`${ROOT}lib/omnidrop/own-stores-server.ts`);

let checks = 0;
const ok = (label) => { checks += 1; console.log(`ok  ${label}`); };
const LINES = quoted.stores[0];
const CODES = { pickupPin: "1234", pickupQrToken: "QRtoken-abcdefgh", deliveryPin: "5678" };
const as = (uid) => shared.signSession({ uid, username: uid, exp: Math.floor(Date.now() / 1000) + 3600 });
const user = (uid, role = "customer", actorId = null, more = {}) =>
  db.omnidrop_users.push({ pi_uid: uid, username: uid, role, actor_id: actorId, verification_status: "pi_verified", ...more });
const order = (id) => db.omnidrop_orders.find((row) => row.id === id);
const secret = (id) => db.omnidrop_order_secrets.find((row) => row.order_id === id);
const payRow = (id) => db.omnidrop_payments.find((row) => row.payment_id === id);
/** As if minutes had gone by: nobody is paying it right now. */
const age = (id) => { payRow(id).updated_at = new Date(Date.now() - 10 * 60_000).toISOString(); };
const draft = (id, more = {}) => ({
  id, storeId: LINES.storeId, customer: "@x", address: "Centro 123", items: data.encodeItems(LINES.lines), total: LINES.totalPi,
  status: "new", claimed: false, pickedUp: false, createdAt: Date.now(), events: [], ...more,
});
let next = 0;
/** One purchase of one customer, up to the signature in the wallet. */
async function pay({ sign: signed = true, uid = `buyer-${++next}`, id = `OD-9${String(++next).padStart(8, "0")}`, orderMore, secrets = CODES, change } = {}) {
  if (!db.omnidrop_users.some((row) => row.pi_uid === uid)) user(uid);
  const quoteId = `Q-${++next}`;
  const paymentId = `PAY-${++next}`;
  addQuote(quoteId, Date.now() + 15 * 60_000);
  db.omnidrop_quotes.at(-1).customer_uid = uid;
  piPayment(paymentId, quoted.totalPi, { app: "omnidrop", quoteId, orderIds: [id] }, uid);
  change?.(pi.payments.get(paymentId));
  const approved = await call(approve.POST, "/api/pi/approve", { paymentId, quoteId, orders: [{ order: draft(id, orderMore), secrets }] }, "POST", as(uid));
  if (signed && approved.status === 200) sign(paymentId, `tx-${paymentId}`);
  return { uid, id, paymentId, approved, finish: () => call(complete.POST, "/api/pi/complete", { paymentId, txid: `tx-${paymentId}` }, "POST", as(uid)) };
}
const recover = (uid, body = {}) => call(reconcile.POST, "/api/pi/reconcile", body, "POST", as(uid));
const refusedPay = (result, status, reason) => {
  assert.deepEqual([result.approved.status, result.approved.body.reason], [status, reason], JSON.stringify(result.approved.body));
  assert.equal(pi.payments.get(result.paymentId).status.developer_approved, false);
  assert.equal(payRow(result.paymentId), undefined);
};
user("boss", "admin");
user("mod", "moderator");

// ===== Payments that nobody finished =====
for (const [what, failures] of [
  ["the order could not be written", [{ table: "omnidrop_orders", op: "insert" }]],
  ["its codes could not be written", [{ table: "omnidrop_order_secrets", op: "upsert" }]],
  ["the payment could not be marked", [{ table: "omnidrop_payments", op: "update" }]],
]) {
  const p = await pay();
  controls.fail.push(...failures);
  const first = await p.finish();
  assert.equal(first.status, 503, JSON.stringify(first.body));
  assert.equal(pi.payments.get(p.paymentId).status.developer_completed, true);
  controls.fail.length = 0;
  // The phone never comes back with this payment: Pi reports nothing any more.
  assert.equal((await recover(p.uid)).body.settled, 0, "a payment of a moment ago is left to its phone");
  age(p.paymentId);
  const back = await recover(p.uid);
  assert.deepEqual([back.status, back.body.settled], [200, 1]);
  assert.equal(order(p.id).payload.payment.paymentId, p.paymentId);
  assert.ok(secret(p.id).delivery_pin_hash && secret(p.id).pickup_pin_hash && secret(p.id).pickup_qr_hash);
  assert.deepEqual([payRow(p.paymentId).order_status, payRow(p.paymentId).drafts], ["created", null]);
  assert.equal((await recover(p.uid)).body.settled, 0);
  ok(`${what} after Pi closed the payment: signing in again creates the paid order with its codes, once`);
}
{
  const p = await pay();
  controls.fail.push({ table: "omnidrop_order_secrets", op: "upsert" });
  assert.equal((await p.finish()).body.reason, "orders_pending");
  assert.ok(order(p.id), "the paid order stays");
  // Its store accepts it meanwhile and issues its own pickup code: the recovery does not replace it.
  db.omnidrop_order_secrets.push({ order_id: p.id, pickup_pin_hash: "of-the-store", pickup_qr_hash: null, delivery_pin_hash: null, pickup_code_id: null });
  assert.equal((await p.finish()).body.orderStatus, "created");
  assert.equal(secret(p.id).pickup_pin_hash, "of-the-store");
  assert.ok(secret(p.id).delivery_pin_hash);
  ok("a paid order is never deleted when its codes fail, and only the missing codes are completed");
}
{
  const p = await pay();
  db.omnidrop_orders.push({ id: p.id, payload: { ...draft(p.id), payment: { paymentId: "PAY-of-another" } }, customer_uid: "x", updated_at: "x" });
  const answer = await p.finish();
  assert.deepEqual([answer.status, answer.body.orderStatus], [200, "missing"]);
  assert.equal(secret(p.id), undefined, "the other order keeps its codes");
  ok("an order number already used by another payment is never taken over: it goes to the payments to review");
}
{
  // Closed by the recovery itself, without an order: it is not counted as recovered.
  const p = await pay();
  db.omnidrop_orders.push({ id: p.id, payload: { ...draft(p.id), payment: { paymentId: "PAY-of-another" } }, customer_uid: "x", updated_at: "x" });
  age(p.paymentId);
  assert.equal((await recover(p.uid)).body.settled, 0);
  assert.deepEqual([payRow(p.paymentId).status, payRow(p.paymentId).order_status], ["completed", "missing"]);
  ok("a payment that ends without an order is never announced as a recovered order");
}
{
  // The two calls of the phone at once, in many orders, with one failure of the database in the middle.
  let bad = 0;
  for (let run = 0; run < 300; run += 1) {
    const p = await pay();
    let seed = run * 7 + 1;
    controls.latency = () => (seed = (seed * 16807) % 2147483647) % 6;
    if (run % 2) controls.fail.push({ table: run % 4 === 1 ? "omnidrop_order_secrets" : "omnidrop_orders", op: run % 4 === 1 ? "upsert" : "insert" });
    const answers = await Promise.all([p.finish(), p.finish()]);
    controls.latency = null;
    controls.fail.length = 0;
    const created = answers.some((answer) => answer.body.orderStatus === "created");
    if (created && !(order(p.id) && secret(p.id)?.delivery_pin_hash)) bad += 1;
    if (answers.some((answer) => answer.body.orderStatus === "missing")) bad += 1;
    if ((await p.finish()).body.orderStatus !== "created" || !secret(p.id)?.delivery_pin_hash) bad += 1;
    if (db.omnidrop_orders.filter((row) => row.id === p.id).length !== 1) bad += 1;
  }
  assert.equal(bad, 0);
  ok("300 double completions with a failure in the middle: never 'created' without its order and its codes, never two");
}
{
  const unsigned = await pay({ sign: false });
  const signed = await pay();
  age(unsigned.paymentId);
  age(signed.paymentId);
  assert.equal((await recover("mod", { scope: "all" })).status, 403);
  assert.equal((await recover(signed.uid, { scope: "all" })).status, 403);
  assert.equal((await recover(unsigned.uid)).body.settled, 0);
  assert.equal(payRow(unsigned.paymentId).status, "approved");
  assert.equal(pi.calls.includes(`cancel:${unsigned.paymentId}`), false);
  const all = await recover("boss", { scope: "all" });
  assert.equal(all.status, 200, JSON.stringify(all.body));
  assert.equal(order(signed.id).customer_uid, signed.uid, "the order belongs to who paid, not to the Propietario");
  assert.equal(order(unsigned.id), undefined);
  ok("the Propietario's panel recovers what is signed, for its customer; what is unsigned stays as it was, nothing is cancelled");
}
{
  // Paid without an order, and paid and cancelled: both wait for a person.
  const cancelled = await pay();
  await cancelled.finish();
  Object.assign(order(cancelled.id), { status: "cancelled", payload: { ...order(cancelled.id).payload, status: "cancelled", paymentRefund: "pending_manual" } });
  const all = await recover("boss", { scope: "all" });
  const kinds = Object.fromEntries(all.body.review.map((item) => [item.ref, item.kind]));
  assert.equal(kinds[`${cancelled.paymentId}:${cancelled.id}`], "cancelled");
  assert.ok(Object.values(kinds).includes("no_order"));
  assert.ok(all.body.review.every((item) => item.amountPi > 0 && !("uid" in item) && !("customer_uid" in item)));
  assert.equal(JSON.stringify(all.body).includes("5678"), false);
  const before = pi.calls.length;
  for (const wrong of ["", "../x", 7, "a:b:c", "x".repeat(300)]) assert.equal((await recover("boss", { scope: "all", refunded: wrong })).status, 422);
  assert.equal((await recover(cancelled.uid, { scope: "all", refunded: cancelled.paymentId })).status, 403);
  assert.equal((await recover("boss", { scope: "all", refunded: `${cancelled.paymentId}:${cancelled.id}` })).status, 200);
  assert.equal(pi.calls.length, before, "marking it moves no money");
  const after = await recover("boss", { scope: "all" });
  assert.equal(after.body.review.length, all.body.review.length - 1);
  ok("payments without order and cancelled ones are listed until the Propietario marks them as given back; nobody else can");
}
{
  const p = await pay();
  let limited = null;
  const before = pi.calls.length;
  for (let index = 0; index < 60; index += 1) {
    const answer = await call(complete.POST, "/api/pi/complete", { paymentId: `PAY-none-${index}`, txid: "tx" }, "POST", as(p.uid));
    if (answer.status === 429) limited = answer;
  }
  assert.equal(limited.body.reason, "rate_limited");
  assert.equal(pi.calls.length - before, 30);
  ok("30 confirmations a minute per account: the rest is 429 without asking Pi");
}
{
  const p = await pay();
  const forged = await call(complete.POST, "/api/pi/complete", { paymentId: p.paymentId, txid: "tx-invented" }, "POST", as(p.uid));
  assert.deepEqual([forged.status, forged.body.reason], [422, "txid_mismatch"]);
  user("thief");
  const stolen = await call(complete.POST, "/api/pi/complete", { paymentId: p.paymentId, txid: `tx-${p.paymentId}` }, "POST", as("thief"));
  assert.equal(stolen.status, 403);
  pi.payments.get(p.paymentId).network = "Pi Network";
  assert.equal((await p.finish()).body.reason, "payment_network");
  pi.payments.get(p.paymentId).network = "Pi Testnet";
  pi.payments.get(p.paymentId).amount += 1;
  assert.equal((await p.finish()).body.reason, "amount_mismatch");
  assert.equal(order(p.id), undefined);
  ok("another txid, another account, another network or another amount: no completion and no order");
}

// ===== What the server takes in a payment =====
refusedPay(await pay({ change: (payment) => { payment.memo = "Regalo"; } }), 422, "payment_memo_mismatch");
refusedPay(await pay({ change: (payment) => { payment.memo = ""; } }), 422, "payment_memo_mismatch");
refusedPay(await pay({ change: (payment) => { payment.memo = pricing.paymentMemo(["OD-900000000"]); } }), 422, "payment_memo_mismatch");
refusedPay(await pay({ change: (payment) => { delete payment.metadata.orderIds; } }), 422, "payment_metadata_mismatch");
refusedPay(await pay({ change: (payment) => { payment.metadata.orderIds = ["OD-1"]; } }), 422, "payment_metadata_mismatch");
ok("the memo and the order numbers of the payment have to be those of these orders");
{
  const victim = await pay({ sign: false });
  assert.equal(victim.approved.status, 200);
  refusedPay(await pay({ id: victim.id }), 409, "order_id_taken");
  sign(victim.paymentId, `tx-${victim.paymentId}`);
  assert.equal((await victim.finish()).body.orderStatus, "created");
  ok("nobody can take the order number of a payment that is on its way");
}
for (const [orderMore, reason] of [
  [{ address: "a".repeat(241) }, "text_too_long"], [{ address: " " }, "invalid_address"], [{ customerPhone: "javascript:1" }, "invalid_phone"],
  [{ description: "d".repeat(50_000) }, "text_too_long"],
]) refusedPay(await pay({ orderMore }), 422, reason);
for (const secrets of [{}, { pickupPin: "1234" }, { deliveryPin: "1234" }]) refusedPay(await pay({ secrets }), 422, "invalid_secrets");
ok("very long texts, a wrong phone or missing codes are refused before approving");
{
  const p = await pay({ orderMore: {
    customerPhone: "+54 9 223 555-0100", prepTimeMinutes: 1, chatMessages: [{ id: "m", sender: "rider", text: "x", timestamp: "2026-01-01" }],
    hacked: "x".repeat(1000), paymentRefund: "pending_manual", riderPriorityPassApplied: true,
    events: [{ status: "new", actor: "@someone", timestamp: "2020-01-01T00:00:00Z", note: "forged" }, { status: "delivered", actor: "rider_x", timestamp: "2020-01-01T00:00:00Z" }],
  } });
  assert.equal((await p.finish()).body.orderStatus, "created");
  const saved = order(p.id).payload;
  for (const field of ["prepTimeMinutes", "chatMessages", "hacked", "paymentRefund", "riderPriorityPassApplied"]) assert.equal(saved[field], undefined, field);
  assert.equal(saved.customerPhone, "+54 9 223 555-0100");
  assert.equal(saved.events.length, 1);
  assert.deepEqual([saved.events[0].actor, saved.events[0].note.includes("forged"), saved.events[0].note.includes(p.paymentId)], [`@${p.uid}`, false, true]);
  ok("a new order keeps only its own fields, with its first event written by the server");
}

// ===== Riders =====
const shift = { rider_shift: { online: true, pausedUntil: null, updatedAt: Date.now() } };
const place = (id, more = {}) => {
  const payload = { ...draft(id), customer: "@ana", address: "Calle Privada 742", customerPhone: "+54 9 223 555-0199", status: "ready",
    deliveryCoordinates: { latitude: -38.012345, longitude: -57.545678 }, chatMessages: [{ id: "m", sender: "customer", text: "timbre 4B", timestamp: "2026-12-31T10:00:00Z" }], ...more };
  db.omnidrop_orders.push({ ...shared.toColumns(payload), customer_uid: "ana", updated_at: new Date(Date.now() - 1000 - next++).toISOString() });
  db.omnidrop_order_secrets.push({ order_id: id, pickup_pin_hash: shared.hashSecret(id, "pickupPin", "1234"), pickup_qr_hash: null, delivery_pin_hash: null, pickup_code_id: null });
  return id;
};
const held = (rider) => ({ claimed: true, riderId: rider, claimedByRiderId: rider });
const custodyCall = (uid, body) => call(custody.POST, "/api/orders/custody", body, "POST", as(uid));
user("rider-a", "rider", "rider-demo-001", shift);
user("rider-b", "rider", "rider-demo-002", shift);
for (const [id, more] of [["OD-H1", held("rider-demo-002")], ["OD-H2", {}], ["OD-H3", { ...held("rider-demo-002"), pickedUp: true, status: "delivered" }]]) {
  place(id, more);
  for (const action of ["pickup", "deliver"]) {
    const answer = await custodyCall("rider-a", { orderId: id, action, riderId: "rider-demo-001", pin: "0000" });
    assert.equal(answer.status, 409);
    assert.doesNotMatch(JSON.stringify(answer.body), /Privada|555-0199|@ana|timbre|012345/);
  }
}
ok("asking for an order that is not its own gives a rider no address, phone, name, door nor chat");
{
  const id = place("OD-H4", { ...held("rider-demo-001"), pickedUp: true });
  const answer = await custodyCall("rider-a", { orderId: id, action: "deliver", riderId: "rider-demo-001", performanceBonusPi: 0.2 });
  assert.deepEqual([answer.status, answer.body.reason, order(id).payload.status], [409, "delivery_pin_missing", "ready"]);
  secret(id).delivery_pin_hash = shared.hashSecret(id, "deliveryPin", "5678");
  assert.equal((await custodyCall("rider-a", { orderId: id, action: "deliver", riderId: "rider-demo-001" })).status, 403);
  assert.equal((await custodyCall("rider-a", { orderId: id, action: "deliver", riderId: "rider-demo-001", pin: "5678" })).status, 200);
  ok("no delivery without the customer's PIN, not even in an order that lost it");
}
const claim = (uid, rider, id) => call(orders.PATCH, "/api/orders", {
  order: { ...order(id).payload, ...held(rider), claimedAt: Date.now() }, baseUpdatedAt: order(id).updated_at,
}, "PATCH", as(uid));
{
  for (const id of ["OD-K1", "OD-K2", "OD-K3", "OD-K4"]) place(id);
  for (const id of ["OD-K1", "OD-K2", "OD-K3"]) assert.equal((await claim("rider-a", "rider-demo-001", id)).status, 200);
  const fourth = await claim("rider-a", "rider-demo-001", "OD-K4");
  assert.deepEqual([fourth.status, fourth.body.reason, fourth.body.order.payload.claimed], [422, "rider_order_limit", false]);
  assert.equal((await claim("rider-b", "rider-demo-002", "OD-K4")).status, 200, "another rider takes it");
  Object.assign(order("OD-K1"), { status: "delivered", payload: { ...order("OD-K1").payload, status: "delivered" } });
  place("OD-K5");
  assert.equal((await claim("rider-a", "rider-demo-001", "OD-K5")).status, 200, "one delivered, one more");
  ok("a rider holds up to 3 open orders; the fourth is given back, and one delivered makes room");
}
{
  let over = 0, less = 0;
  for (let run = 0; run < 200; run += 1) {
    db.omnidrop_orders.length = 0;
    const ids = Array.from({ length: 6 }, (_, index) => place(`OD-R${run}-${index}`));
    let seed = run * 13 + 5;
    controls.latency = () => (seed = (seed * 16807) % 2147483647) % 8;
    await Promise.all(ids.map((id) => claim("rider-a", "rider-demo-001", id)));
    controls.latency = null;
    const mine = db.omnidrop_orders.filter((row) => row.claimed_by_rider_id === "rider-demo-001");
    if (mine.length > 3) over += 1;
    if (mine.length < 3) less += 1;
    for (const row of db.omnidrop_orders) {
      if (!row.claimed_by_rider_id) assert.deepEqual([row.payload.claimed, row.payload.events.length], [false, 0]);
    }
  }
  assert.equal(over, 0);
  ok(`6 orders taken at the same instant, 200 different crossings: never more than 3 (in ${less}, fewer: they can be taken again)`);
}
{
  const point = (latitude, longitude) => call(location.POST, "/api/rider-location", { riderId: "rider-demo-001", latitude, longitude }, "POST", as("rider-a"));
  for (const far of [[48.8566, 2.3522], [0, 0], [-34.6037, -58.3816]]) {
    const answer = await point(...far);
    assert.deepEqual([answer.status, answer.body.ignored], [200, "out_of_area"]);
  }
  assert.equal(db.omnidrop_rider_locations.length, 0);
  assert.equal((await point(-38.0055, -57.5426)).body.ignored, undefined);
  assert.equal(db.omnidrop_rider_locations.length, 1);
  ok("a position in Paris, Buenos Aires or 0,0 is neither saved nor shown; one in the city is");
}

// ===== What a store saves =====
{
  user("shop", "merchant", "greenleaf");
  user("shop2", "merchant", "cornerrx");
  const save = (uid, sections) => call(sharedState.PATCH, "/api/shared-state", { key: "merchant_operations", sections }, "PATCH", as(uid));
  const stored = () => db.omnidrop_shared_state.find((row) => row.key === "merchant_operations").value;
  assert.equal((await save("shop", { storeDetails: { greenleaf: { name: "Verde", address: "Güemes 1" } } })).status, 200);
  for (const wrong of [{ name: 7 }, { name: "" }, { address: "a".repeat(161) }, "x", null]) {
    assert.equal((await save("shop", { storeDetails: { greenleaf: wrong } })).status, 200);
    assert.deepEqual(stored().storeDetails.greenleaf, { name: "Verde", address: "Güemes 1" });
  }
  assert.equal((await save("shop", { storeDetails: { greenleaf: { name: "Verde", junk: "x".repeat(9000) } } })).status, 200);
  assert.deepEqual(stored().storeDetails.greenleaf, { name: "Verde" });
  await save("shop", { storePauses: { greenleaf: { since: "x", until: {} } }, storeClosures: { greenleaf: "x" }, stockStatus: { [data.PRODUCTS.find((item) => item.storeId === "greenleaf").id]: { a: 1 } } });
  assert.deepEqual([stored().storePauses, stored().storeClosures, stored().stockStatus], [{}, {}, {}]);
  ok("a wrong name, pause, closure or stock of a store is not saved, so it cannot stop the other phones");

  const ad = (id, more = {}) => ({ id, storeId: "greenleaf", days: 7, paymentPreference: "pi", createdAt: Date.now(), slot: "hero", weekStart: Date.now(), totalAmount: 5,
    offer: { kind: "discount", text: "Verdura", discountPercent: 20, promotionId: "p-forged" }, approval: "approved", ...more });
  await save("shop", { placementRequests: [ad("a1", { junk: "x".repeat(9000) }), ad("a2", { offer: { kind: "discount", text: "x".repeat(5000), discountPercent: 20 } }), ad("a3", { days: 1e9 }), ad("a4", { createdAt: "x" }), "x"] });
  assert.deepEqual(stored().placementRequests.map((item) => item.id), ["a1", "a2"]);
  const [a1, a2] = stored().placementRequests;
  assert.deepEqual([a1.junk, a1.approval, a1.offer, a2.offer], [undefined, "pending", { kind: "discount", text: "Verdura", discountPercent: 20 }, undefined]);
  await save("shop", { placementRequests: Array.from({ length: 900 }, (_, index) => ad(`b${index}`)) });
  assert.equal(stored().placementRequests.length, 50);
  ok("an ad request keeps only its fields, starts pending, and one store cannot send hundreds");

  const heavy = Array.from({ length: 400 }, (_, index) => ({ id: `custom-${index}`, storeId: "greenleaf", name: "n".repeat(80), unit: "u".repeat(30), price: 1 }));
  assert.equal((await save("shop", { customProducts: heavy })).status, 413);
  assert.ok(JSON.stringify(stored()).length < OWN_STORE_MAX_CHARS);
  assert.equal((await save("shop2", { storeDetails: { cornerrx: { name: "Farmacia" } } })).status, 200);
  ok("a store that sends too much is refused, and the others keep saving");
}

// ===== How it is published =====
{
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const run = (env) => promisify(execFile)(process.execPath, ["--input-type=module", "-e",
    `const c = (await import(${JSON.stringify(`${ROOT}next.config.mjs`)})).default; console.log(JSON.stringify((await c.headers())[0].headers))`],
    { env: { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, ...env } }).then(({ stdout }) => JSON.parse(stdout), () => null);
  const S = { OMNIDROP_SESSION_SECRET: "x" };
  const [none, demo, typo, noSecret, local, testnet, mainnet] = await Promise.all([
    run({ VERCEL: "1", ...S }), run({ VERCEL: "1", ...S, NEXT_PUBLIC_OMNIDROP_ENV: "demo_local" }), run({ VERCEL: "1", ...S, NEXT_PUBLIC_OMNIDROP_ENV: "testnet" }),
    run({ VERCEL: "1", NEXT_PUBLIC_OMNIDROP_ENV: "pi_testnet" }), run({}),
    run({ VERCEL: "1", ...S, NEXT_PUBLIC_OMNIDROP_ENV: "pi_testnet" }), run({ VERCEL: "1", ...S, NEXT_PUBLIC_OMNIDROP_ENV: "pi_mainnet" }),
  ]);
  assert.deepEqual([none, demo, typo, noSecret], [null, null, null, null]);
  assert.ok(local && testnet && mainnet);
  const csp = testnet.find((header) => header.key === "Content-Security-Policy").value;
  assert.match(csp, /^frame-ancestors 'self' https:\/\/omnidrop9610\.pinet\.com https:\/\/omnidrop0045\.pinet\.com https:\/\/app-cdn\.minepi\.com;/);
  assert.doesNotMatch(csp, /\*/);
  ok("on Vercel, without its environment or its session key it is not published; only Pi's pages may frame it");
}
{
  const saved = process.env.OMNIDROP_SESSION_SECRET;
  delete process.env.OMNIDROP_SESSION_SECRET;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "a-key-that-opens-the-database";
  assert.equal(shared.signSession({ uid: "x", username: "x", exp: 9e9 }), null);
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.OMNIDROP_SESSION_SECRET = saved;
  ok("outside the local demo no session is signed with the database key");
}
console.log(`\n${checks} checks passed`);
process.exit(0);
