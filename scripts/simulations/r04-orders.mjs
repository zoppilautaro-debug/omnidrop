// R4 check: real mandados, money fields fixed, punctuality bonus capped,
// status changes by role and rider claims only for itself.
// In-memory Supabase, no network. Run from the project root.
import { register } from "node:module";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

process.env.NEXT_PUBLIC_OMNIDROP_ENV = "pi_testnet";
process.env.OMNIDROP_SESSION_SECRET = "only-for-this-local-check";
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

const { db, controls } = await import(FAKE);
const shared = await import(`${ROOT}app/api/orders/shared.ts`);
const orders = await import(`${ROOT}app/api/orders/route.ts`);
const custody = await import(`${ROOT}app/api/orders/custody/route.ts`);

const STORE = "greenleaf";
db.omnidrop_users.push(
  { pi_uid: "uid-cust", username: "buyer", role: "customer", actor_id: null, verification_status: "pi_verified" },
  { pi_uid: "uid-cust2", username: "other", role: "customer", actor_id: null, verification_status: "pi_verified" },
  { pi_uid: "uid-shop", username: "shop", role: "merchant", actor_id: STORE, verification_status: "pi_verified" },
  { pi_uid: "uid-shop2", username: "shop2", role: "merchant", actor_id: "other-store", verification_status: "pi_verified" },
  { pi_uid: "uid-r1", username: "rider1", role: "rider", actor_id: "rider-demo-001", verification_status: "pi_verified" },
  { pi_uid: "uid-r2", username: "rider2", role: "rider", actor_id: "rider-demo-002", verification_status: "pi_verified" },
  { pi_uid: "uid-admin", username: "founder", role: "admin", actor_id: null, verification_status: "pi_verified" },
  { pi_uid: "uid-mod", username: "mod", role: "moderator", actor_id: null, verification_status: "pi_verified" },
);
for (const user of db.omnidrop_users) if (user.role === "rider") user.rider_shift = { online: true, pausedUntil: null, updatedAt: Date.now() };
const users = Object.fromEntries(db.omnidrop_users.map((user) => [user.username, user.pi_uid]));
const tokenFor = (username) =>
  shared.signSession({ uid: users[username], username, exp: Math.floor(Date.now() / 1000) + 3600 });
async function call(handler, path, username, body, method) {
  const response = await handler(
    new Request(`https://omnidrop.example${path}`, {
      method,
      headers: { authorization: `Bearer ${tokenFor(username)}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
  return { status: response.status, body: await response.json() };
}

const NOW = Date.now();
let seq = 0;
function seed(fields = {}) {
  const id = `OD-${9000000 + ++seq}`;
  const payload = {
    id,
    storeId: STORE,
    customer: "@buyer",
    address: "Centro",
    items: "gl-1:1:1.2",
    total: 1.7,
    status: "new",
    claimed: false,
    pickedUp: false,
    createdAt: NOW,
    platformCommissionPercent: 10,
    platformCommissionPi: 0.12,
    riderFeePi: 0.3,
    pi_rate_locked: 1500,
    split_merchant_pi: 1.08,
    split_rider_pi: 0.3,
    split_admin_pi: 0.12,
    events: [],
    ...fields,
  };
  db.omnidrop_orders.push({
    id,
    payload,
    customer_uid: "uid-cust",
    updated_at: new Date(Date.UTC(2026, 11, 3, 10, 0, 0) + seq).toISOString(),
  });
  return id;
}
const row = (id) => db.omnidrop_orders.find((item) => item.id === id);
/** PATCH the stored order with `change` applied, as `username`. */
const patch = (username, id, change) =>
  call(orders.PATCH, "/api/orders", username, { order: { ...row(id).payload, ...change }, baseUpdatedAt: row(id).updated_at }, "PATCH");
const post = (username, order, extra = {}) => call(orders.POST, "/api/orders", username, { order, secrets: { pickupPin: "1234", deliveryPin: "4321" }, ...extra }, "POST");
const results = [];
const ok = (label) => results.push(`ok  ${label}`);
const expect = (res, status, reason) =>
  assert.deepEqual([res.status, res.body.reason], [status, reason], JSON.stringify(res.body));
const claimedBy = (rider) => ({ status: "ready", claimed: true, riderId: rider, claimedByRiderId: rider });

// ===== C4: money fields fixed (even for the admin) =====
for (const [field, value] of [
  ["split_rider_pi", 5],
  ["split_merchant_pi", 0],
  ["split_admin_pi", 9],
  ["riderFeePi", 2],
  ["platformCommissionPi", 0],
  ["pi_rate_locked", 1],
  ["distanceKm", 30],
  ["promoDiscountPi", 1],
  ["items", "gl-1:9:1.2"],
  ["isCourier", true],
  ["freeDelivery", true],
]) {
  const res = await patch("founder", seed(), { [field]: value });
  expect(res, 422, "money_locked");
  ok(`C4 admin changes ${field} -> 422 money_locked`);
}
let id = seed();
let res = await patch("buyer", id, { chatMessages: [{ from: "customer", text: "hola", at: NOW }] });
assert.equal(res.status, 200, JSON.stringify(res.body));
ok("C4 customer chat with the same money fields -> 200 (normal edits still work)");
id = seed();
res = await patch("shop", id, { split_rider_pi: 0.3, platformCommissionPercent: 10 });
assert.equal(res.status, 200, JSON.stringify(res.body));
ok("C4 same values re-sent -> 200 (no false lock)");

// ===== C7/M1: customer =====
id = seed();
res = await patch("buyer", id, { status: "cancelled" });
assert.equal(res.status, 200, JSON.stringify(res.body));
ok("customer cancels own store order while new -> 200");
expect(await patch("buyer", seed({ status: "preparing" }), { status: "cancelled" }), 403, "role_forbidden");
ok("customer cancels store order in preparing -> 403");
expect(await patch("buyer", seed({ status: "ready" }), { status: "cancelled" }), 403, "role_forbidden");
ok("customer cancels store order ready -> 403");
expect(await patch("buyer", seed(), { status: "preparing" }), 403, "role_forbidden");
ok("customer moves own order new -> preparing -> 403");
expect(await patch("buyer", seed({ status: "ready" }), claimedBy("rider-demo-002")), 403, "role_forbidden");
ok("customer assigns a rider -> 403");
const courier = { storeId: "courier-express", items: "", isCourier: true, status: "ready", split_merchant_pi: 0, split_admin_pi: 0 };
res = await patch("buyer", seed({ ...courier }), { status: "cancelled" });
assert.equal(res.status, 200, JSON.stringify(res.body));
ok("customer cancels a mandado nobody took -> 200");
res = await patch("buyer", seed({ ...courier, ...claimedBy("rider-demo-001") }), { status: "cancelled" });
assert.equal(res.status, 200, JSON.stringify(res.body));
ok("customer cancels a mandado taken but not picked up -> 200");
expect(
  await patch("buyer", seed({ ...courier, ...claimedBy("rider-demo-001"), pickedUp: true }), { status: "cancelled" }),
  403,
  "role_forbidden",
);
ok("customer cancels a mandado already picked up -> 403 (only admin/support)");
expect(await patch("other", seed(), { status: "cancelled" }), 404, "not_found");
ok("another customer cancels -> 404");

// ===== C7/M1: merchant =====
id = seed();
res = await patch("shop", id, { status: "preparing" });
assert.equal(res.status, 200, JSON.stringify(res.body));
res = await patch("shop", id, { status: "ready" });
assert.equal(res.status, 200, JSON.stringify(res.body));
ok("merchant new -> preparing -> ready -> 200, 200");
expect(await patch("shop", seed(), { status: "ready" }), 403, "role_forbidden");
ok("merchant skips new -> ready -> 403");
expect(await patch("shop", seed({ status: "ready" }), claimedBy("rider-demo-001")), 403, "role_forbidden");
ok("merchant assigns a rider -> 403");
res = await patch("shop", seed({ ...claimedBy("rider-demo-001") }), { status: "cancelled" });
assert.equal(res.status, 200, JSON.stringify(res.body));
ok("merchant cancels before pickup -> 200");
expect(await patch("shop", seed({ ...claimedBy("rider-demo-001"), pickedUp: true }), { status: "cancelled" }), 403, "role_forbidden");
ok("merchant cancels after pickup -> 403");
expect(await patch("shop2", seed(), { status: "preparing" }), 404, "not_found");
ok("merchant of another store -> 404");

// ===== C7/M1: rider claims only for itself =====
id = seed({ status: "ready" });
res = await patch("rider1", id, claimedBy("rider-demo-001"));
assert.equal(res.status, 200, JSON.stringify(res.body));
ok("rider claims a free ready order for itself -> 200");
expect(await patch("rider2", id, claimedBy("rider-demo-002")), 404, "not_found");
ok("another rider tries to take it -> 404");
expect(await patch("rider1", seed({ status: "ready" }), claimedBy("rider-demo-002")), 403, "role_forbidden");
ok("rider claims in another rider's name -> 403");
expect(
  await patch("rider1", seed({ status: "ready" }), { ...claimedBy("rider-demo-001"), riderId: "rider-demo-002" }),
  403,
  "role_forbidden",
);
ok("rider claims for itself but pays another riderId -> 403");
const taking = (rider) => ({ claimed: true, riderId: rider, claimedByRiderId: rider });
const leaving = { claimed: false, riderId: undefined, claimedByRiderId: undefined };
expect(await patch("rider1", seed(), taking("rider-demo-001")), 404, "not_found");
ok("rider claims an order the store has not accepted -> 404 (riders do not see it)");
id = seed({ status: "preparing" });
res = await patch("rider1", id, taking("rider-demo-001"));
assert.equal(res.status, 200, JSON.stringify(res.body));
assert.deepEqual([row(id).payload.status, row(id).payload.claimedByRiderId], ["preparing", "rider-demo-001"]);
ok("rider claims an order the store is preparing -> 200, and it is still being prepared");
expect(await patch("rider2", id, taking("rider-demo-002")), 404, "not_found");
expect(await patch("rider1", id, { status: "ready" }), 403, "role_forbidden");
ok("another rider cannot take it, and the one who has it cannot mark it ready");
db.omnidrop_order_secrets.push({ order_id: id, pickup_pin_hash: shared.hashSecret(id, "pickupPin", "4321"), pickup_qr_hash: null, delivery_pin_hash: null, pickup_code_id: null });
const pickup = () => call(custody.POST, "/api/orders/custody", "rider1", { orderId: id, action: "pickup", riderId: "rider-demo-001", pin: "4321" }, "POST");
res = await pickup();
assert.deepEqual([res.status, row(id).payload.pickedUp], [409, false], JSON.stringify(res.body));
ok("the right pickup PIN before the store marks it ready -> 409, not picked up");
res = await patch("shop", id, { status: "ready" });
assert.equal(res.status, 200, JSON.stringify(res.body));
assert.equal(row(id).payload.claimedByRiderId, "rider-demo-001");
assert.equal((await pickup()).status, 200);
assert.equal(row(id).payload.pickedUp, true);
ok("the store marks it ready and the rider keeps it; the same PIN now works -> 200");
id = seed({ status: "preparing", ...taking("rider-demo-001") });
assert.equal((await patch("rider1", id, leaving)).status, 200);
assert.equal((await patch("rider2", id, taking("rider-demo-002"))).status, 200);
ok("rider releases it while it is prepared -> 200, and another one takes it");
id = seed({ ...claimedBy("rider-demo-001") });
res = await patch("rider1", id, { claimed: false, riderId: undefined, claimedByRiderId: undefined });
assert.equal(res.status, 200, JSON.stringify(res.body));
ok("rider releases its own order before pickup -> 200");
expect(
  await patch("rider1", seed({ ...claimedBy("rider-demo-001"), pickedUp: true }), { claimed: false, riderId: undefined, claimedByRiderId: undefined }),
  403,
  "role_forbidden",
);
ok("rider releases after pickup -> 403");
expect(await patch("rider1", seed({ ...claimedBy("rider-demo-001") }), { status: "cancelled" }), 403, "role_forbidden");
ok("rider cancels the order it carries -> 403");
expect(await patch("rider1", seed({ ...claimedBy("rider-demo-001"), pickedUp: true }), { status: "delivered" }), 403, "role_forbidden");
ok("rider marks delivered without the custody route -> 403");
res = await patch("rider1", seed({ ...claimedBy("rider-demo-001"), pickedUp: true }), { chatMessages: [{ id: "m1", sender: "rider", text: "voy", timestamp: new Date(NOW).toISOString() }] });
assert.equal(res.status, 200, JSON.stringify(res.body));
assert.deepEqual(res.body.order.payload.chatMessages.map((message) => message.text), ["voy"]);
ok("rider writes in the chat of its own order -> 200");

// ===== admin / support keep full control =====
res = await patch("mod", seed({ ...courier, ...claimedBy("rider-demo-001"), pickedUp: true }), { status: "cancelled" });
assert.equal(res.status, 200, JSON.stringify(res.body));
ok("support cancels a picked-up mandado -> 200");
res = await patch("founder", seed({ ...claimedBy("rider-demo-001") }), claimedBy("rider-demo-002"));
expect(res, 422, "rider_conflict");
id = seed({ ...claimedBy("rider-demo-001") });
res = await patch("founder", id, { claimed: false, riderId: undefined, claimedByRiderId: undefined });
assert.equal(res.status, 200, JSON.stringify(res.body));
res = await patch("founder", id, claimedBy("rider-demo-002"));
assert.equal(res.status, 200, JSON.stringify(res.body));
ok("admin reassigns (release, then the other rider) -> 200; direct swap still 422 rider_conflict");

// ===== C3: real mandados on creation =====
const fresh = (fields) => ({
  id: `OD-${9100000 + ++seq}`,
  customer: "@buyer",
  address: "Centro",
  pickupAddress: "Güemes 100",
  createdAt: NOW,
  claimed: false,
  pickedUp: false,
  events: [],
  ...fields,
});
expect(await post("buyer", fresh({ storeId: STORE, items: "gl-1:1:1.2", total: 0.01, isCourier: true, status: "ready" })), 400, "courier_mismatch");
ok("C3 'mandado' of a real store with products -> 400 courier_mismatch");
expect(await post("buyer", fresh({ storeId: "courier-express", items: "gl-1:1:1.2", total: 0.01, isCourier: true, status: "ready" })), 400, "courier_mismatch");
ok("C3 mandado with products -> 400 courier_mismatch");
expect(await post("buyer", fresh({ storeId: "courier-express", items: "", total: 1, status: "new" })), 400, "courier_mismatch");
ok("C3 store order disguised as the courier store -> 400 courier_mismatch");
expect(await post("buyer", fresh({ storeId: "courier-express", items: "", total: 0.01, isCourier: true, status: "ready" })), 402, "courier_quote_required");
ok("C3 real mandado without quote (Pi, Testnet) -> 402 courier_quote_required");
db.omnidrop_quotes.push({
  id: "Q-COURIER",
  customer_uid: "uid-cust",
  city_id: "mar-del-plata",
  payload: { mode: "courier", distanceKm: 3.2, riderFeePi: 0.45, piExchangeRate: 1500 },
  total_pi: 0.45,
  expires_at: new Date(NOW + 15 * 60_000).toISOString(),
  used_order_ids: [],
});
db.omnidrop_quotes.push({
  id: "Q-STORE",
  customer_uid: "uid-cust",
  city_id: "mar-del-plata",
  payload: { mode: "delivery", stores: [], piExchangeRate: 1500 },
  total_pi: 1,
  expires_at: new Date(NOW + 15 * 60_000).toISOString(),
  used_order_ids: [],
});
expect(
  await post("buyer", fresh({ storeId: "courier-express", items: "", total: 0.01, isCourier: true, status: "ready" }), { quoteId: "Q-STORE" }),
  422,
  "quote_mismatch",
);
ok("C3 mandado with a store quote -> 422 quote_mismatch");
const good = fresh({ storeId: "courier-express", items: "", total: 0.01, riderFeePi: 0.01, split_rider_pi: 0.01, isCourier: true, status: "ready" });
res = await post("buyer", good, { quoteId: "Q-COURIER", secrets: { deliveryPin: "4321", pickupPin: "1111", pickupQrToken: "QRtoken-courier01" } });
assert.equal(res.status, 201, JSON.stringify(res.body));
const saved = row(good.id).payload;
assert.deepEqual([saved.total, saved.riderFeePi, saved.split_rider_pi, saved.distanceKm], [0.45, 0.45, 0.45, 3.2]);
ok("C3 real mandado with its courier quote -> 201, server price π 0.45 replaces the device's π 0.01");

// ===== C4: level bonus capped at 0.2 π and at what OmniDrop keeps of that order =====
async function deliver(username, orderId, bonus) {
  return call(custody.POST, "/api/orders/custody", username, { orderId, action: "deliver", riderId: "rider-demo-001", pin: "4321", performanceBonusPi: bonus }, "POST");
}
for (const [bonus, stored, commission = 0.5] of [
  [99, 0.2],
  [0.1, 0.1],
  [-5, 0],
  ["mucho", 0],
  [0.2, 0.06, 0.06],
  [0.2, 0, 0],
]) {
  id = seed({ ...claimedBy("rider-demo-001"), pickedUp: true, platformCommissionPi: commission, split_admin_pi: commission });
  db.omnidrop_order_secrets.push({ order_id: id, pickup_pin_hash: null, pickup_qr_hash: null, delivery_pin_hash: shared.hashSecret(id, "deliveryPin", "4321"), pickup_code_id: null });
  res = await deliver("rider1", id, bonus);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(row(id).payload.status, "delivered");
  assert.equal(row(id).payload.riderPerformanceBonusPi, stored);
  ok(`C4 delivery with bonus ${JSON.stringify(bonus)} and commission π ${commission} -> 200, stored π ${stored}`);
}

// ===== The ledger of a delivery: with the bonus, and written later when it could not be =====
id = seed({
  ...claimedBy("rider-demo-001"), pickedUp: true, total: 10.3, split_merchant_pi: 9.5, split_rider_pi: 0.3, split_admin_pi: 0.5,
  platformCommissionPi: 0.5, payment: { paymentId: "PAY-L", txid: "TX-L", amountPi: 10.3 },
});
db.omnidrop_order_secrets.push({ order_id: id, pickup_pin_hash: null, pickup_qr_hash: null, delivery_pin_hash: shared.hashSecret(id, "deliveryPin", "4321"), pickup_code_id: null });
const owed = () => db.omnidrop_ledger.filter((entry) => entry.order_id === id && entry.currency === "PI_OBLIGATION")
  .map((entry) => [entry.actor_role, entry.amount]);
controls.fail.push({ table: "omnidrop_ledger", op: "upsert" });
res = await deliver("rider1", id, 0.2);
assert.equal(res.status, 200, JSON.stringify(res.body));
assert.deepEqual([row(id).payload.status, row(id).payload.ledgerPending, owed()], ["delivered", true, []]);
// The phones only see an order; whoever reads it next, the store here, makes the server try again.
await call(orders.GET, "/api/orders", "shop", undefined, "GET");
assert.deepEqual(owed(), [["merchant", 9.5], ["rider", 0.5], ["platform", 0.3]]);
assert.equal(row(id).payload.ledgerPending, undefined);
await call(orders.GET, "/api/orders", "shop", undefined, "GET");
assert.equal(owed().length, 3);
ok("a delivery the ledger could not write -> delivered all the same, and the next reading writes it once: store 9.5, rider 0.3 + 0.2, OmniDrop 0.3");
res = await patch("founder", id, { ledgerPending: true });
assert.equal(row(id).payload.ledgerPending, undefined);
ok("no device sets that mark");

console.log(results.join("\n"));
console.log(`\n${results.length} checks passed`);
