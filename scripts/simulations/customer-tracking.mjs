// The customer's tracking: the four stages, the rider's arrival at the store
// (told once per claim, accepted only from the rider who holds the order), an
// arrival time that is never past, the demo dot and the hours on the screen.
// In-memory Supabase, no network. Run from the project root.
import { register } from "node:module";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

process.env.TZ = "America/Argentina/Buenos_Aires";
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

const { db } = await import(FAKE);
const data = await import(`${ROOT}lib/omnidrop/data.ts`);
const { clockRange } = await import(`${ROOT}lib/i18n/languages.ts`);
const shared = await import(`${ROOT}app/api/orders/shared.ts`);
const orders = await import(`${ROOT}app/api/orders/route.ts`);
const custody = await import(`${ROOT}app/api/orders/custody/route.ts`);
const { getTrackingStage, isRiderAtStore, getLiveArrival, getDemoRiderPosition, RIDER_AT_STORE_EVENT_STATUS: ARRIVED } = data;

const results = [];
const ok = (label) => results.push(`ok  ${label}`);
const MIN = 60_000;
const NOW = Date.now();
const event = (status, at = NOW, actor = "rider_rider-demo-001") => ({ status, actor, timestamp: new Date(at).toISOString() });
const claimed = { status: "ready", claimed: true, riderId: "rider-demo-001", claimedByRiderId: "rider-demo-001" };
const order = (fields = {}) => ({
  id: "OD-7000001",
  storeId: "greenleaf",
  items: "gl-1:1:1.2",
  status: "new",
  claimed: false,
  pickedUp: false,
  createdAt: NOW,
  distanceKm: 2,
  events: [],
  ...fields,
});

// ===== The four stages =====
assert.deepEqual(
  [
    order(),
    order({ status: "preparing" }),
    order({ ...claimed, status: "preparing" }),
    order({ status: "ready" }),
    order(claimed),
    order({ ...claimed, pickedUp: true }),
    order({ ...claimed, pickedUp: true, status: "delivered" }),
  ].map(getTrackingStage),
  [0, 0, 0, 0, 1, 2, 3],
);
ok("stages: new, preparing (also with a rider) and ready without a rider = 1st; ready with a rider = 2nd; picked up = 3rd (the map); delivered = 4th");

const steps = (...list) => list.map((status) => event(status));
assert.equal(isRiderAtStore(order({ ...claimed, events: steps("ready", "claimed") })), false);
assert.equal(isRiderAtStore(order({ ...claimed, events: steps("ready", "claimed", ARRIVED) })), true);
ok("the rider is at the store only after its arrival");
assert.equal(isRiderAtStore(order({ status: "ready", events: steps("claimed", ARRIVED, "reassigned") })), false);
assert.equal(isRiderAtStore(order({ ...claimed, events: steps("claimed", ARRIVED, "reassigned", "claimed") })), false);
assert.equal(isRiderAtStore(order({ ...claimed, events: steps("claimed", ARRIVED, "reassigned", "claimed", ARRIVED) })), true);
ok("released and taken by another rider: the first arrival no longer counts, the second one does");
assert.equal(isRiderAtStore(order({ ...claimed, pickedUp: true, events: steps("claimed", ARRIVED, "picked_up") })), false);
ok("after the pickup it is no longer at the store");

// ===== Arrival time =====
const estimate = data.getDeliveryEstimate(order(), "bike");
const promised = NOW + estimate.totalMinutes * MIN;
assert.deepEqual(getLiveArrival(order(), "bike", NOW), { at: promised, late: false });
ok(`just ordered: the promised time (${estimate.totalMinutes} min), on time`);
let live = getLiveArrival(order(), "bike", NOW + 3 * MIN);
assert.deepEqual(live, { at: promised + 3 * MIN, late: false });
live = getLiveArrival(order(), "bike", NOW + 20 * MIN);
assert.deepEqual(live, { at: promised + 20 * MIN, late: true });
ok("the store does not accept: the time moves with the wait, and past 5 minutes it says late");
const late = NOW + 60 * MIN;
assert.equal(getLiveArrival(order({ status: "ready" }), "bike", late).at, late + (estimate.travelMinutes + estimate.pickupMinutes) * MIN);
assert.equal(getLiveArrival(order(claimed), "bike", late).at, late + estimate.travelMinutes * MIN);
assert.equal(getLiveArrival(order({ ...claimed, status: "preparing" }), "bike", late).at, late + (estimate.travelMinutes + estimate.pickupMinutes) * MIN);
ok("ready and late: pickup plus trip without a rider, only the trip with one; while it is prepared, both");
const carried = order({ ...claimed, pickedUp: true, events: [event("claimed"), event("picked_up", late)] });
assert.equal(getLiveArrival(carried, "bike", late + 2 * MIN).at, late + estimate.travelMinutes * MIN);
ok("on the way: the time stays still, it does not run away while the rider moves");
for (const candidate of [order(), order({ status: "preparing" }), order({ status: "ready" }), order(claimed), carried, order({ ...claimed, pickedUp: true })]) {
  for (const minutes of [0, 5, 30, 90, 600]) {
    const at = NOW + minutes * MIN;
    assert.ok(getLiveArrival(candidate, undefined, at).at >= at);
  }
}
ok("never a time that already passed (6 situations, up to 10 hours later)");

// ===== The demo dot =====
const pickupCoordinates = { latitude: -38, longitude: -57.55 };
const deliveryCoordinates = { latitude: -38.01, longitude: -57.56 };
const demo = order({ ...claimed, pickedUp: true, pickupCoordinates, deliveryCoordinates, events: [event("picked_up")] });
const share = (now) => (getDemoRiderPosition(demo, now).latitude - pickupCoordinates.latitude) / (deliveryCoordinates.latitude - pickupCoordinates.latitude);
assert.ok(Math.abs(share(NOW - MIN)) < 1e-9 && Math.abs(share(NOW)) < 1e-9);
assert.ok(Math.abs(share(NOW + 45_000) - 0.465) < 1e-6);
assert.ok(Math.abs(share(NOW + 10 * MIN) - 0.93) < 1e-6 && Math.abs(share(undefined) - 0.93) < 1e-6);
ok("demo: the dot leaves the store at the pickup, is halfway at 45 s and waits near the door");

// ===== The hours on the screen =====
const evening = new Date(2026, 11, 27, 22, 10).getTime();
const plain = (value) => value.replace(/\s/g, " ");
assert.equal(plain(clockRange("es", evening, evening + 15 * MIN)), "22:10 – 22:25");
assert.equal(plain(clockRange("de", evening, evening + 15 * MIN)), "22:10 – 22:25");
assert.match(plain(clockRange("en", evening, evening + 15 * MIN)), /^10:10 ?– ?10:25 PM$/);
assert.equal(plain(clockRange("es", evening, evening)), "22:10");
assert.equal(plain(clockRange("es", evening + 105 * MIN, evening + 120 * MIN)), "23:55 – 00:10");
assert.ok(!/\d{4}/.test(clockRange("en", evening + 105 * MIN, evening + 120 * MIN)));
ok("hours: 24 h in Spanish, PM once in English, one hour alone when delivered, no dates across midnight");

// ===== The server: who may say that the rider arrived =====
db.omnidrop_users.push(
  { pi_uid: "uid-cust", username: "buyer", role: "customer", actor_id: null, verification_status: "pi_verified" },
  { pi_uid: "uid-shop", username: "shop", role: "merchant", actor_id: "greenleaf", verification_status: "pi_verified" },
  { pi_uid: "uid-r1", username: "rider1", role: "rider", actor_id: "rider-demo-001", verification_status: "pi_verified" },
  { pi_uid: "uid-r2", username: "rider2", role: "rider", actor_id: "rider-demo-002", verification_status: "pi_verified" },
);
for (const user of db.omnidrop_users) if (user.role === "rider") user.rider_shift = { online: true, pausedUntil: null, updatedAt: NOW };
const users = Object.fromEntries(db.omnidrop_users.map((user) => [user.username, user.pi_uid]));
async function call(handler, path, username, body, method = "GET") {
  const token = shared.signSession({ uid: users[username], username, exp: Math.floor(Date.now() / 1000) + 3600 });
  const response = await handler(
    new Request(`https://omnidrop.example${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
  );
  return { status: response.status, body: await response.json() };
}
let seq = 0;
function seed(fields = {}) {
  const payload = {
    ...order({ total: 1.7, riderFeePi: 0.3, customer: "@buyer", address: "Güemes 1234", ...claimed, events: [event("claimed", NOW - 5 * MIN)] }),
    id: `OD-${7100000 + ++seq}`,
    ...fields,
  };
  db.omnidrop_orders.push({
    ...shared.toColumns(payload, "seed"),
    payload,
    customer_uid: "uid-cust",
    updated_at: new Date(Date.UTC(2026, 11, 3, 9, 0, 0) + seq).toISOString(),
  });
  return payload.id;
}
const row = (id) => db.omnidrop_orders.find((item) => item.id === id);
/** Sends the stored order with an arrival added, as the phone does. */
const arrive = (username, id, change = {}) => {
  const { payload, updated_at: baseUpdatedAt } = row(id);
  const sent = { ...payload, events: [...payload.events, event(ARRIVED, NOW + 5 * 60 * MIN, "rider_somebody-else")], ...change };
  return call(orders.PATCH, "/api/orders", username, { order: sent, baseUpdatedAt }, "PATCH");
};
const arrivals = (id) => row(id).payload.events.filter(({ status }) => status === ARRIVED);

const taken = seed();
let res = await arrive("rider1", taken, { address: "Other address" });
assert.equal(res.status, 200, JSON.stringify(res.body));
assert.equal(arrivals(taken).length, 1);
assert.equal(arrivals(taken)[0].actor, "rider_rider-demo-001");
assert.ok(Math.abs(Date.parse(arrivals(taken)[0].timestamp) - Date.now()) < MIN);
assert.equal(row(taken).payload.address, "Güemes 1234");
ok("the rider who holds it says it arrived -> 200, in its own name, with the server's time and nothing else changed");
res = await call(orders.GET, "/api/orders", "buyer");
const seen = res.body.orders.find((item) => item.id === taken).payload;
assert.deepEqual([getTrackingStage(seen), isRiderAtStore(seen)], [1, true]);
ok("the customer reads it: 2nd stage, the rider at the store");
db.omnidrop_order_secrets.push({ order_id: taken, pickup_pin_hash: shared.hashSecret(taken, "pickupPin", "4321"), pickup_qr_hash: null, delivery_pin_hash: null, pickup_code_id: null });
res = await call(custody.POST, "/api/orders/custody", "rider1", { orderId: taken, action: "pickup", riderId: "rider-demo-001", pin: "4321" }, "POST");
assert.equal(res.status, 200, JSON.stringify(res.body));
assert.equal(getTrackingStage(row(taken).payload), 2);
ok("the pickup with the store's code works the same after the arrival -> 3rd stage");
await arrive("rider1", taken);
assert.equal(arrivals(taken).length, 1);
ok("after the pickup no arrival is added");

const foreign = seed();
res = await arrive("rider2", foreign);
assert.deepEqual([res.status, res.body.reason, arrivals(foreign).length], [404, "not_found", 0]);
ok("another rider -> 404 not_found");
for (const username of ["buyer", "shop"]) {
  await arrive(username, foreign);
  assert.equal(arrivals(foreign).length, 0);
}
ok("the customer and the store cannot write it: it is dropped");
res = await arrive("rider1", foreign, { claimed: false, riderId: undefined, claimedByRiderId: undefined });
assert.deepEqual([res.status, row(foreign).payload.claimed, arrivals(foreign).length], [200, false, 0]);
ok("a rider who leaves the order leaves no arrival behind");

console.log(results.join("\n"));
console.log(`\n${results.length} checks passed`);
