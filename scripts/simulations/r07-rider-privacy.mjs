// R7 check: a rider sees a summary (no customer data) before claiming, the
// stored customer data is never overwritten by a rider, the rider's own
// orders survive the list limit (filter in the database) and the order tag
// of a rider position must be an open order of that rider.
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

const { db } = await import(FAKE);
const shared = await import(`${ROOT}app/api/orders/shared.ts`);
const orders = await import(`${ROOT}app/api/orders/route.ts`);
const location = await import(`${ROOT}app/api/rider-location/route.ts`);

db.omnidrop_users.push(
  { pi_uid: "uid-cust", username: "buyer", role: "customer", actor_id: null, verification_status: "pi_verified" },
  { pi_uid: "uid-shop", username: "shop", role: "merchant", actor_id: "greenleaf", verification_status: "pi_verified" },
  { pi_uid: "uid-r1", username: "rider1", role: "rider", actor_id: "rider-demo-001", verification_status: "pi_verified" },
  { pi_uid: "uid-r2", username: "rider2", role: "rider", actor_id: "rider-demo-002", verification_status: "pi_verified" },
  { pi_uid: "uid-admin", username: "founder", role: "admin", actor_id: null, verification_status: "pi_verified" },
);
for (const user of db.omnidrop_users) if (user.role === "rider") user.rider_shift = { online: true, pausedUntil: null, updatedAt: Date.now() };
const users = Object.fromEntries(db.omnidrop_users.map((user) => [user.username, user.pi_uid]));
async function call(handler, path, who, body, method = "GET") {
  const token = shared.signSession({ uid: users[who], username: who, exp: Math.floor(Date.now() / 1000) + 3600 });
  const response = await handler(
    new Request(`https://omnidrop.example${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
  );
  return { status: response.status, body: await response.json() };
}

const NOW = Date.now();
let seq = 0;
let tick = 0;
/** Stores an order with its columns, as the routes would. */
function seed(fields = {}) {
  const id = `OD-${5000000 + ++seq}`;
  const payload = {
    id,
    storeId: "greenleaf",
    customer: "@buyer",
    customerPhone: "+54 223 555 0101",
    address: "Güemes 1234, depto 5B",
    deliveryCoordinates: { latitude: -38.012345, longitude: -57.545678 },
    items: "gl-1:1:1.2",
    total: 1.7,
    riderFeePi: 0.3,
    distanceKm: 2.4,
    status: "ready",
    claimed: false,
    pickedUp: false,
    createdAt: NOW,
    events: [
      { status: "new", actor: "@buyer", timestamp: new Date(NOW).toISOString() },
      { status: "ready", actor: "merchant_greenleaf", timestamp: new Date(NOW).toISOString() },
    ],
    ...fields,
  };
  db.omnidrop_orders.push({
    ...shared.toColumns(payload, "seed"),
    payload,
    customer_uid: "uid-cust",
    updated_at: new Date(Date.UTC(2026, 11, 3, 9, 0, 0) + ++tick).toISOString(),
  });
  return id;
}
const row = (id) => db.omnidrop_orders.find((item) => item.id === id);
const list = async (who) => (await call(orders.GET, "/api/orders", who)).body.orders;
const find = async (who, id) => (await list(who)).find((item) => item.id === id)?.payload;
const patch = (who, payload, base) => call(orders.PATCH, "/api/orders", who, { order: payload, baseUpdatedAt: base }, "PATCH");
const results = [];
const ok = (label) => results.push(`ok  ${label}`);

// ----- M5: summary before claiming -----
const free = seed();
let seen = await find("rider1", free);
// Keys of the catalog: each rider reads them in its own language.
assert.equal(seen.customer, "nav.customer");
assert.equal(seen.address, "rider.hidden.address");
assert.equal(seen.customerPhone, undefined);
assert.deepEqual(seen.deliveryCoordinates, { latitude: -38.01, longitude: -57.55 });
assert.equal(JSON.stringify(seen).includes("@buyer"), false);
assert.equal(JSON.stringify(seen).includes("Güemes"), false);
assert.equal(JSON.stringify(seen).includes("0101"), false);
assert.deepEqual([seen.items, seen.total, seen.riderFeePi, seen.distanceKm, seen.storeId], ["gl-1:1:1.2", 1.7, 0.3, 2.4, "greenleaf"]);
ok("M5 free order for a rider: no customer, exact address, phone or username; zone ~1 km; store, products, amounts and distance kept");
seen = await find("rider1", seed({ status: "preparing", prepTimeMinutes: 15 }));
assert.deepEqual([seen.status, seen.prepTimeMinutes, seen.customer, seen.address, seen.customerPhone], ["preparing", 15, "nav.customer", "rider.hidden.address", undefined]);
assert.equal(/@buyer|Güemes|0101/.test(JSON.stringify(seen)), false);
assert.equal(await find("rider1", seed({ status: "new" })), undefined);
ok("M5 the same while the store prepares it, with its estimate; an order the store has not accepted is not shown");

const courier = seed({
  storeId: "courier-express",
  items: "",
  isCourier: true,
  pickupAddress: "Rivadavia 2500, casa de Ana",
  pickupCoordinates: { latitude: -38.004321, longitude: -57.551234 },
  description: "Llaves en lo de mi vecina, depto 3B",
});
seen = await find("rider1", courier);
assert.deepEqual(
  [seen.pickupAddress, seen.description, seen.pickupCoordinates],
  ["rider.hidden.pickup", "rider.hidden.detail", { latitude: -38, longitude: -57.55 }],
);
assert.equal(JSON.stringify(seen).includes("Ana"), false);
ok("M5 free mandado: pickup address and errand details hidden (texts of the catalog), pickup zone ~1 km");

// Claim from the summary, exactly as the device would send it.
let res = await patch(
  "rider1",
  { ...seen, claimed: true, riderId: "rider-demo-001", claimedByRiderId: "rider-demo-001" },
  row(courier).updated_at,
);
assert.equal(res.status, 200, JSON.stringify(res.body));
let stored = row(courier).payload;
assert.deepEqual(
  [stored.customer, stored.address, stored.pickupAddress, stored.description, stored.customerPhone, stored.pickupCoordinates.latitude],
  ["@buyer", "Güemes 1234, depto 5B", "Rivadavia 2500, casa de Ana", "Llaves en lo de mi vecina, depto 3B", "+54 223 555 0101", -38.004321],
);
assert.equal(stored.events[0].actor, "@buyer");
ok("claim sent from the summary -> 200; the stored customer data, address, details, phone, coordinates and events stay real");
assert.equal(res.body.order.payload.description, "Llaves en lo de mi vecina, depto 3B");
seen = await find("rider1", courier);
assert.deepEqual([seen.customer, seen.address, seen.description], ["@buyer", "Güemes 1234, depto 5B", "Llaves en lo de mi vecina, depto 3B"]);
ok("after claiming, the rider sees everything (answer and next list)");
assert.equal(await find("rider2", courier), undefined);
ok("another rider no longer sees it");

res = await patch("rider1", { ...row(courier).payload, address: "Otra 1", customer: "@otro", description: "cambiado" }, row(courier).updated_at);
assert.equal(res.status, 200, JSON.stringify(res.body));
stored = row(courier).payload;
assert.deepEqual([stored.address, stored.customer, stored.description], ["Güemes 1234, depto 5B", "@buyer", "Llaves en lo de mi vecina, depto 3B"]);
ok("the holding rider tries to change address, customer and details -> kept as stored");

res = await patch("rider1", { ...(await find("rider1", free)), claimed: true, riderId: "rider-demo-001", claimedByRiderId: "rider-demo-001" }, "2000-01-01T00:00:00.000Z");
assert.deepEqual([res.status, res.body.reason], [409, "conflict"]);
assert.equal(res.body.order.payload.address, "rider.hidden.address");
ok("rejected change on a free order (stale version) -> the answer carries the summary, not the customer data");

// ----- other roles unchanged -----
for (const who of ["buyer", "shop", "founder"]) {
  seen = await find(who, free);
  assert.deepEqual([seen.customer, seen.address, seen.customerPhone], ["@buyer", "Güemes 1234, depto 5B", "+54 223 555 0101"]);
}
ok("customer, merchant and admin still see the full order");

// ----- M5: own orders survive the list limit -----
for (let i = 0; i < 200; i += 1) seed({ claimed: true, riderId: "rider-demo-002", claimedByRiderId: "rider-demo-002" });
const mine = [
  seed({ claimed: true, riderId: "rider-demo-001", claimedByRiderId: "rider-demo-001" }),
  seed({ claimed: true, riderId: "rider-demo-001", claimedByRiderId: "rider-demo-001", pickedUp: true }),
];
const lastFree = seed();
const ids = (await list("rider1")).map((item) => item.id);
for (const id of [...mine, courier, free, lastFree]) assert.ok(ids.includes(id), id);
assert.ok(ids.every((id) => {
  const holder = row(id).claimed_by_rider_id;
  return holder === "rider-demo-001" || (holder == null && ["preparing", "ready"].includes(row(id).status));
}));
ok("200 orders of another rider in the base -> rider1 still gets all its own orders and the free ones, nothing else");

// ----- location tag -----
const post = (who, body) => call(location.POST, "/api/rider-location", who, body, "POST");
const spot = { riderId: "rider-demo-001", latitude: -38, longitude: -57.5 };
const other = seed({ claimed: true, riderId: "rider-demo-002", claimedByRiderId: "rider-demo-002" });
const done = seed({ status: "delivered", claimed: true, riderId: "rider-demo-001", claimedByRiderId: "rider-demo-001", pickedUp: true });
const tagged = async (who, orderId, riderId = "rider-demo-001") => {
  const r = await post(who, { ...spot, riderId, orderId });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return db.omnidrop_rider_locations.find((item) => item.rider_id === riderId).order_id;
};
assert.equal(await tagged("rider1", mine[0]), mine[0]);
ok("location tagged with an own open order -> kept");
assert.equal(await tagged("rider1", other), null);
ok("location tagged with another rider's order -> saved without the order (GPS keeps working)");
assert.equal(await tagged("rider1", "OD-404"), null);
ok("location tagged with an order that does not exist -> saved without the order");
assert.equal(await tagged("rider1", done), null);
ok("location tagged with an own delivered order -> saved without the order");
assert.equal(await tagged("founder", other, "rider-demo-002"), other);
ok("admin writes a rider's position with that rider's order -> kept");

// ----- the customer sees its rider only once the order is picked up -----
db.omnidrop_users.push({ pi_uid: "uid-cust2", username: "buyer2", role: "customer", actor_id: null, verification_status: "pi_verified" });
users.buyer2 = "uid-cust2";
const trip = seed({ claimed: true, riderId: "rider-demo-001", claimedByRiderId: "rider-demo-001" });
row(trip).customer_uid = "uid-cust2";
const riders = async () => (await call(location.GET, "/api/rider-location", "buyer2")).body.locations;
assert.deepEqual(await riders(), []);
ok("customer's order claimed but not picked up yet -> no rider position (the way to the store stays private)");
row(trip).picked_up = true;
row(trip).payload.pickedUp = true;
assert.deepEqual((await riders()).map((item) => [item.riderId, item.orderId]), [["rider-demo-001", null]]);
ok("after the pickup with PIN -> the customer sees its rider's position, without the order id");

console.log(results.join("\n"));
console.log(`\n${results.length} checks passed`);
