// R9 server check: only Pi Testnet payments, no cancel of a new payment while
// Pi does not answer, abandoned (30 min unsigned) and cancelled payments drop
// their order codes. In-memory Supabase and simulated Pi Platform API.
// Run from the project root: node --no-warnings --experimental-strip-types <this file>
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
const pi = { payments: new Map(), calls: [] };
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
  if (action === "approve") payment.status.developer_approved = true;
  if (action === "cancel" && cancelFailures.has(id)) return new Response("{}", { status: 503 });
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
const call = async (handler, path, body, method = "POST") => {
  const response = await handler(
    new Request(`https://omnidrop.example${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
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
const draft = (id) => ({
  id,
  storeId: store.storeId,
  customer: "@tester",
  address: "Centro",
  items: data.encodeItems(store.lines.map((line) => ({ productId: line.productId, qty: line.qty, price: line.price }))),
  total: store.totalPi,
  status: "new",
  claimed: false,
  pickedUp: false,
  createdAt: NOW,
  platformCommissionPercent: store.commissionPercent,
  events: [{ status: "new", actor: "@tester", timestamp: new Date(NOW).toISOString() }],
});
const secrets = { pickupPin: "1234", pickupQrToken: "QRtoken-abcdefgh", deliveryPin: "5678" };
const ORDER = "OD-1234567890";
const expected = pricing.authorizeStoreOrder(store, { freeDelivery: false, commissionPercent: store.commissionPercent }).total;
const results = [];
const ok = (label) => results.push(`ok  ${label}`);
const body = (paymentId, quoteId, orderId) => ({ paymentId, quoteId, orders: [{ order: draft(orderId), secrets }] });
const payRow = (id) => db.omnidrop_payments.find((item) => item.payment_id === id);
// Pi Platform API "slow / down" for some payments: the request fails.
const cancelFailures = new Set();
const down = new Set();
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const id = decodeURIComponent(String(url).split("/v2/payments/")[1]?.split("/")[0] ?? "");
  if (down.has(id)) throw new Error("timeout");
  return realFetch(url, init);
};
let quoteSeq = 0;
const freshQuote = () => {
  const id = `Q-r9-${++quoteSeq}`;
  addQuote(id, NOW + 15 * 60_000);
  return id;
};
let orderSeq = 0;
const nextOrder = () => `OD-90000000${String(++orderSeq).padStart(2, "0")}`;
const MIN = 60_000;

// ----- network -----
for (const network of ["Pi Network", "Pi Mainnet", null]) {
  const q = freshQuote();
  const o = nextOrder();
  const id = `PAY-NET-${quoteSeq}`;
  piPayment(id, expected, { quoteId: q, orderIds: [o] });
  pi.payments.get(id).network = network;
  const res = await call(approve.POST, "/api/pi/approve", body(id, q, o));
  assert.deepEqual([res.status, res.body.reason], [422, "payment_network"], JSON.stringify(res.body));
  assert.ok(pi.calls.includes(`cancel:${id}`));
  assert.equal(payRow(id), undefined);
}
ok("payment on Mainnet / another network / no network -> 422 payment_network, cancelled at Pi, nothing recorded");
let q = freshQuote();
let o = nextOrder();
piPayment("PAY-TN", expected, { quoteId: q, orderIds: [o] });
let res = await call(approve.POST, "/api/pi/approve", body("PAY-TN", q, o));
assert.equal(res.status, 200, JSON.stringify(res.body));
ok("payment on Pi Testnet -> approved (unchanged)");

// ----- Pi slow while checking another payment on the same quote -----
const oldOrder = o;
const oNew = nextOrder();
piPayment("PAY-NEW", expected, { quoteId: q, orderIds: [oNew] });
down.add("PAY-TN");
res = await call(approve.POST, "/api/pi/approve", body("PAY-NEW", q, oNew));
assert.deepEqual([res.status, res.body.reason], [503, "pi_unreachable"], JSON.stringify(res.body));
assert.ok(!pi.calls.includes("cancel:PAY-NEW"));
assert.equal(pi.payments.get("PAY-NEW").status.cancelled, false);
assert.equal(payRow("PAY-NEW"), undefined);
assert.deepEqual([payRow("PAY-TN").status, payRow("PAY-TN").drafts.length], ["approved", 1]);
ok("Pi does not answer about the earlier payment -> 503 pi_unreachable: the new payment is NOT cancelled (the SDK retries), the earlier one untouched");
down.delete("PAY-TN");
cancelFailures.add("PAY-TN");
const savedDrafts = structuredClone(payRow("PAY-TN").drafts);
res = await call(approve.POST, "/api/pi/approve", body("PAY-NEW", q, oNew));
assert.deepEqual([res.status, res.body.reason], [503, "previous_cancel_failed"]);
assert.deepEqual([payRow("PAY-TN").status, payRow("PAY-TN").drafts], ["approved", savedDrafts]);
assert.equal(payRow("PAY-NEW"), undefined);
assert.ok(!pi.calls.includes("approve:PAY-NEW") && !pi.calls.includes("cancel:PAY-NEW"));
ok("failed cancellation preserves previous drafts and leaves new payment available for retry");
cancelFailures.delete("PAY-TN");
res = await call(approve.POST, "/api/pi/approve", body("PAY-NEW", q, oNew));
assert.equal(res.status, 200, JSON.stringify(res.body));
assert.deepEqual([payRow("PAY-TN").status, payRow("PAY-TN").drafts], ["cancelled", null]);
assert.ok(pi.calls.includes("cancel:PAY-TN"));
ok("SDK retries once Pi answers -> approved; the earlier unsigned payment cancelled at Pi, its order codes dropped");
assert.ok(oldOrder);

// ----- abandoned payments (30 min unsigned) -----
const approved = async (id) => {
  const qq = freshQuote();
  const oo = nextOrder();
  piPayment(id, expected, { quoteId: qq, orderIds: [oo] });
  const r = await call(approve.POST, "/api/pi/approve", body(id, qq, oo));
  assert.equal(r.status, 200, JSON.stringify(r.body));
  payRow(id).created_at = new Date().toISOString(); // the fake database stamps a fixed past date
};
const age = (id, minutes) => {
  payRow(id).created_at = new Date(Date.now() - minutes * MIN).toISOString();
};
await approved("PAY-ABANDONED");
await approved("PAY-RECENT");
await approved("PAY-SIGNED");
await approved("PAY-PI-DOWN");
await approved("PAY-USER-CANCELLED");
age("PAY-ABANDONED", 31);
age("PAY-RECENT", 10);
age("PAY-SIGNED", 31);
sign("PAY-SIGNED", "tx-signed-0001");
age("PAY-PI-DOWN", 31);
down.add("PAY-PI-DOWN");
age("PAY-USER-CANCELLED", 45);
pi.payments.get("PAY-USER-CANCELLED").status.user_cancelled = true;
const otherUser = { payment_id: "PAY-OTHER-USER", customer_uid: "uid-2", quote_id: "Q-x", amount_pi: 1, order_ids: [], drafts: [{ order: {}, secrets }], status: "approved", order_status: "pending", created_at: new Date(Date.now() - 60 * MIN).toISOString() };
db.omnidrop_payments.push(otherUser);
const cancelsBefore = pi.calls.filter((c) => c.startsWith("cancel:")).length;
await approved("PAY-TRIGGER");
assert.deepEqual([payRow("PAY-ABANDONED").status, payRow("PAY-ABANDONED").drafts], ["cancelled", null]);
assert.ok(pi.calls.includes("cancel:PAY-ABANDONED"));
ok("approved 31 min ago, Pi confirms still unsigned -> cancelled at Pi and here, order codes dropped");
assert.deepEqual([payRow("PAY-USER-CANCELLED").status, payRow("PAY-USER-CANCELLED").drafts], ["cancelled", null]);
assert.ok(!pi.calls.includes("cancel:PAY-USER-CANCELLED"));
ok("approved 45 min ago, cancelled by the user at Pi -> closed here, codes dropped (no second cancel at Pi)");
assert.deepEqual([payRow("PAY-RECENT").status, payRow("PAY-RECENT").drafts.length], ["approved", 1]);
ok("approved 10 min ago -> untouched (under 30 min)");
assert.deepEqual([payRow("PAY-SIGNED").status, payRow("PAY-SIGNED").drafts.length], ["approved", 1]);
assert.ok(!pi.calls.includes("cancel:PAY-SIGNED"));
ok("31 min but already signed by the user -> untouched (it will be completed, never cancelled)");
assert.deepEqual([payRow("PAY-PI-DOWN").status, payRow("PAY-PI-DOWN").drafts.length], ["approved", 1]);
ok("31 min but Pi does not answer -> untouched (only closed when Pi confirms)");
assert.equal(otherUser.status, "approved");
ok("another customer's old payment -> untouched");
assert.equal(pi.calls.filter((c) => c.startsWith("cancel:")).length, cancelsBefore + 1);
assert.equal(payRow("PAY-TRIGGER").status, "approved");
ok("the new payment is approved normally while the cleanup runs");
down.delete("PAY-PI-DOWN");

// ----- complete: cancelled and missing drop the codes -----
pi.payments.get("PAY-RECENT").status.user_cancelled = true;
res = await call(complete.POST, "/api/pi/complete", { paymentId: "PAY-RECENT", txid: "tx-any-00001" });
assert.deepEqual([res.status, res.body.reason], [409, "payment_cancelled"]);
assert.deepEqual([payRow("PAY-RECENT").status, payRow("PAY-RECENT").drafts], ["cancelled", null]);
ok("completion of a payment cancelled at Pi -> 409, recorded cancelled, order codes dropped");

const signedOrder = payRow("PAY-SIGNED").order_ids[0];
db.omnidrop_orders.push({ id: signedOrder, payload: { id: signedOrder, payment: { paymentId: "PAY-SOMEONE-ELSE" } }, customer_uid: "uid-2", updated_at: new Date().toISOString() });
res = await call(complete.POST, "/api/pi/complete", { paymentId: "PAY-SIGNED", txid: "tx-signed-0001" });
assert.equal(res.status, 200, JSON.stringify(res.body));
assert.equal(res.body.orderStatus, "missing");
const missingRow = payRow("PAY-SIGNED");
assert.equal(missingRow.drafts.length, 1);
assert.equal(missingRow.drafts[0].order.id, signedOrder);
assert.deepEqual(missingRow.drafts[0].secrets, {});
assert.equal(JSON.stringify(missingRow).includes("1234"), false);
assert.equal(JSON.stringify(missingRow).includes("QRtoken"), false);
ok("paid but the order could not be created ('missing') -> order kept for the manual refund, pickup/delivery codes dropped");

res = await call(complete.POST, "/api/pi/complete", { paymentId: "PAY-TRIGGER", txid: "tx-none-00001" });
assert.deepEqual([res.status, res.body.reason], [422, "txid_mismatch"]);
sign("PAY-TRIGGER", "tx-trigger-001");
res = await call(complete.POST, "/api/pi/complete", { paymentId: "PAY-TRIGGER", txid: "tx-trigger-001" });
assert.deepEqual([res.status, res.body.orderStatus], [200, "created"], JSON.stringify(res.body));
assert.equal(payRow("PAY-TRIGGER").drafts, null);
ok("normal completion -> order created, codes moved to custody (unchanged)");

console.log(results.join("\n"));
console.log(`\n${results.length} checks passed`);
