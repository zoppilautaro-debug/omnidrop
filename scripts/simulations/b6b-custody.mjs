// Bloque 6C check: who may run custody (pickup/delivery) on the server.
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
const custody = await import(`${ROOT}app/api/orders/custody/route.ts`);

db.omnidrop_users.push(
  { pi_uid: "uid-admin", username: "founder", role: "admin", actor_id: null, verification_status: "pi_verified" },
  { pi_uid: "uid-rider", username: "rider1", role: "rider", actor_id: "rider-demo-001", verification_status: "pi_verified" },
  { pi_uid: "uid-mod", username: "mod", role: "moderator", actor_id: null, verification_status: "pi_verified" },
  { pi_uid: "uid-cust", username: "buyer", role: "customer", actor_id: null, verification_status: "pi_verified" },
);
const tokenFor = (uid, username) =>
  shared.signSession({ uid, username, exp: Math.floor(Date.now() / 1000) + 3600 });

function readyOrder(id, riderId) {
  const payload = {
    id,
    storeId: "greenleaf",
    customer: "@buyer",
    address: "Centro",
    items: "gl-1:1:1.2",
    total: 1.7,
    status: "ready",
    claimed: true,
    riderId,
    claimedByRiderId: riderId,
    pickedUp: false,
    createdAt: Date.now(),
    events: [],
  };
  db.omnidrop_orders.push({
    id,
    payload,
    customer_uid: "uid-cust",
    updated_at: new Date(Date.UTC(2026, 11, 2, 10, 0, 0) + db.omnidrop_orders.length).toISOString(),
  });
  db.omnidrop_order_secrets.push({
    order_id: id,
    pickup_pin_hash: shared.hashSecret(id, "pickupPin", "1234"),
    pickup_qr_hash: null,
    delivery_pin_hash: null,
    pickup_code_id: null,
  });
}

async function pickup(uid, username, orderId, riderId, pin) {
  const response = await custody.POST(
    new Request("https://omnidrop.example/api/orders/custody", {
      method: "POST",
      headers: { authorization: `Bearer ${tokenFor(uid, username)}`, "content-type": "application/json" },
      body: JSON.stringify({ orderId, action: "pickup", riderId, pin }),
    }),
  );
  return { status: response.status, body: await response.json() };
}

const results = [];
readyOrder("OD-C1", "rider-demo-002");
readyOrder("OD-C2", "rider-demo-001");
readyOrder("OD-C3", "rider-demo-002");
readyOrder("OD-C4", "rider-demo-002");
readyOrder("OD-C5", "rider-demo-002");
readyOrder("OD-C6", "rider-demo-002");

let res = await pickup("uid-admin", "founder", "OD-C1", "rider-demo-002", "1234");
assert.equal(res.status, 200, JSON.stringify(res.body));
assert.equal(db.omnidrop_orders.find((row) => row.id === "OD-C1").payload.pickedUp, true);
results.push("ok  admin, any rider, right pickup code -> 200 (picked up)");

res = await pickup("uid-admin", "founder", "OD-C5", "rider-demo-002", "9999");
assert.deepEqual([res.status, res.body.reason], [403, "invalid_credentials"]);
results.push("ok  admin with a wrong pickup code -> 403 invalid_credentials (codes still checked)");

res = await pickup("uid-rider", "rider1", "OD-C2", "rider-demo-001", "1234");
assert.equal(res.status, 200, JSON.stringify(res.body));
results.push("ok  rider linked to rider-demo-001, own order -> 200");

res = await pickup("uid-rider", "rider1", "OD-C3", "rider-demo-002", "1234");
assert.deepEqual([res.status, res.body.reason], [403, "rider_mismatch"]);
results.push("ok  rider acting as another rider -> 403 rider_mismatch");

res = await pickup("uid-cust", "buyer", "OD-C4", "rider-demo-002", "1234");
assert.deepEqual([res.status, res.body.reason], [403, "role_forbidden"]);
results.push("ok  customer -> 403 role_forbidden");

res = await pickup("uid-mod", "mod", "OD-C6", "rider-demo-002", "1234");
assert.deepEqual([res.status, res.body.reason], [403, "role_forbidden"]);
results.push("ok  moderator -> 403 role_forbidden (only admin was added)");

console.log(results.join("\n"));
console.log(`\n${results.length} checks passed`);
