// R5 check: shared state per store, reviews only by admin/moderator, reading
// filtered by role, and the $OMNI free-delivery coupon on real-payment mandados.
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
const state = await import(`${ROOT}app/api/shared-state/route.ts`);
const orders = await import(`${ROOT}app/api/orders/route.ts`);

db.omnidrop_users.push(
  { pi_uid: "uid-shop", username: "shop", role: "merchant", actor_id: "greenleaf", verification_status: "pi_verified" },
  { pi_uid: "uid-cust", username: "buyer", role: "customer", actor_id: null, verification_status: "pi_verified" },
  { pi_uid: "uid-r1", username: "rider1", role: "rider", actor_id: "rider-demo-001", verification_status: "pi_verified" },
  { pi_uid: "uid-admin", username: "founder", role: "admin", actor_id: null, verification_status: "pi_verified" },
  { pi_uid: "uid-mod", username: "mod", role: "moderator", actor_id: null, verification_status: "pi_verified" },
  { pi_uid: "uid-sup", username: "sup", role: "support", actor_id: null, verification_status: "pi_verified" },
);
const users = Object.fromEntries(db.omnidrop_users.map((user) => [user.username, user.pi_uid]));
async function call(handler, path, username, body, method) {
  const token = shared.signSession({ uid: users[username], username, exp: Math.floor(Date.now() / 1000) + 3600 });
  const response = await handler(
    new Request(`https://omnidrop.example${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
  return { status: response.status, body: await response.json() };
}
const write = (username, key, sections) => call(state.PATCH, "/api/shared-state", username, { key, sections }, "PATCH");
const read = (username) => call(state.GET, "/api/shared-state", username, undefined, "GET");
const stored = (key) => db.omnidrop_shared_state.find((row) => row.key === key).value;
const results = [];
const ok = (label) => results.push(`ok  ${label}`);

// ----- Starting state, saved by the admin -----
const promo = (id, storeId, approval, kind = "free_delivery") => ({ id, storeId, title: "Promo", kind, createdAt: 1, approval });
const placement = (id, storeId, approval, extra = {}) => ({
  id, storeId, days: 7, paymentPreference: "omni", createdAt: 1, approval, reviewedAt: approval === "pending" ? null : 2,
  featuredUntil: approval === "approved" ? 9e15 : null, slot: "hero", weekStart: 0, totalAmount: 50, omniCharged: true, ...extra,
});
let res = await write("founder", "merchant_operations", {
  customProducts: [
    { id: "custom-gl-1", storeId: "greenleaf", name: "Pan", unit: "1", price: 1 },
    { id: "custom-rx-1", storeId: "cornerrx", name: "Jarabe", unit: "1", price: 3 },
  ],
  removedProductIds: ["rx-2"],
  stockStatus: { "rx-1": true, "gl-1": true },
  storeDetails: { cornerrx: { phone: "111" } },
  storePauses: { cornerrx: { since: 1, until: null } },
  storeClosures: { risebake: 5 },
  promotions: [promo("p-rx-ok", "cornerrx", "approved"), promo("p-rx-pend", "cornerrx", "pending"), promo("p-rx-no", "cornerrx", "rejected"), promo("p-gl-1", "greenleaf", "rejected")],
  placementRequests: [
    placement("pl-rx-ok", "cornerrx", "approved"),
    placement("pl-rx-no", "cornerrx", "rejected", { rejectionNote: "Texto engañoso" }),
    placement("pl-gl-1", "greenleaf", "rejected", { rejectionNote: "Foto borrosa", omniRefunded: true }),
  ],
});
assert.equal(res.status, 200, JSON.stringify(res.body));
res = await write("founder", "platform_config", {
  platformCommissionPercent: 10,
  treasuryOperationsPercent: 30,
  treasuryReservePercent: 20,
  actorStatuses: { cornerrx: false, "rider-demo-001": false, "rider-demo-002": false },
});
assert.equal(res.status, 200, JSON.stringify(res.body));
ok("admin saves the full shared state -> 200");

// ----- C5: a merchant writes only its own store -----
res = await write("shop", "merchant_operations", {
  storePauses: { greenleaf: { since: 10, until: null } },
  storeClosures: { cornerrx: 99 },
  storeDetails: { cornerrx: { phone: "666" }, greenleaf: { phone: "222" } },
});
assert.equal(res.status, 200, JSON.stringify(res.body));
let ops = stored("merchant_operations");
assert.deepEqual(ops.storePauses, { cornerrx: { since: 1, until: null } , greenleaf: { since: 10, until: null } });
assert.deepEqual(ops.storeClosures, { risebake: 5 });
assert.deepEqual(ops.storeDetails, { cornerrx: { phone: "111" }, greenleaf: { phone: "222" } });
ok("merchant pauses its store and edits its details -> saved; closing or editing another store -> ignored");
ok("merchant sends store pauses without another store's pause -> that pause is kept (not erased)");

res = await write("shop", "merchant_operations", {
  customProducts: [
    { id: "custom-gl-2", storeId: "greenleaf", name: "Queso", unit: "1", price: 2 },
    { id: "custom-rx-1", storeId: "greenleaf", name: "Robado", unit: "1", price: 0.01 },
    { id: "custom-rx-9", storeId: "cornerrx", name: "Falso", unit: "1", price: 0.01 },
  ],
});
ops = stored("merchant_operations");
assert.deepEqual(ops.customProducts.map((product) => `${product.id}@${product.storeId}:${product.price}`).sort(), [
  "custom-gl-2@greenleaf:2",
  "custom-rx-1@cornerrx:3",
]);
ok("merchant replaces its products; adding to another store or reusing its product id -> ignored; other store's products kept");

res = await write("shop", "merchant_operations", {
  removedProductIds: ["gl-2", "rx-1"],
  stockStatus: { "gl-1": false, "rx-1": false },
});
ops = stored("merchant_operations");
assert.deepEqual(ops.removedProductIds.sort(), ["gl-2", "rx-2"]);
assert.deepEqual(ops.stockStatus, { "rx-1": true, "gl-1": false });
ok("merchant removes / runs out of its products -> saved; removing or emptying another store's products -> ignored");

// ----- C5: no self-approval -----
res = await write("shop", "merchant_operations", {
  promotions: [
    promo("p-gl-1", "greenleaf", "approved"),
    promo("p-gl-new", "greenleaf", "approved"),
    promo("p-rx-ok", "greenleaf", "approved"),
    promo("p-rx-pend", "cornerrx", "approved"),
  ],
});
ops = stored("merchant_operations");
const approvals = Object.fromEntries(ops.promotions.map((item) => [`${item.id}@${item.storeId}`, item.approval]));
assert.deepEqual(approvals, {
  "p-rx-ok@cornerrx": "approved",
  "p-rx-pend@cornerrx": "pending",
  "p-rx-no@cornerrx": "rejected",
  "p-gl-1@greenleaf": "rejected",
  "p-gl-new@greenleaf": "pending",
});
ok("merchant self-approves: rejected promotion stays rejected, new one enters pending, approving another store's -> ignored");

res = await write("shop", "merchant_operations", {
  placementRequests: [
    placement("pl-gl-1", "greenleaf", "approved", { featuredUntil: 9e15, rejectionNote: undefined, omniRefunded: false }),
    placement("pl-gl-new", "greenleaf", "approved", { featuredUntil: 9e15, offer: { kind: "free_delivery", text: "", promotionId: "p-x" } }),
  ],
});
ops = stored("merchant_operations");
const own = ops.placementRequests.filter((item) => item.storeId === "greenleaf");
const old = own.find((item) => item.id === "pl-gl-1");
const fresh = own.find((item) => item.id === "pl-gl-new");
assert.deepEqual([old.approval, old.rejectionNote, old.omniRefunded], ["rejected", "Foto borrosa", true]);
assert.deepEqual([fresh.approval, fresh.reviewedAt, fresh.featuredUntil, fresh.offer.promotionId], ["pending", null, null, undefined]);
assert.equal(ops.placementRequests.filter((item) => item.storeId === "cornerrx").length, 2);
ok("merchant self-approves a placement: review (approval, dates, note, refund, linked promotion) kept; new one pending");

expect403: {
  res = await write("shop", "merchant_operations", { adPricing: { hero: {} } });
  assert.deepEqual([res.status, res.body.reason], [403, "role_forbidden"]);
  res = await write("shop", "platform_config", { platformCommissionPercent: 0 });
  assert.deepEqual([res.status, res.body.reason], [403, "role_forbidden"]);
  ok("merchant edits ad prices or platform config -> 403");
}

// ----- reviews: admin and moderator, not support -----
const reviewAll = (approval) =>
  stored("merchant_operations").promotions.map((item) => (item.id === "p-gl-new" ? { ...item, approval } : item));
res = await write("mod", "merchant_operations", { promotions: reviewAll("approved") });
assert.equal(res.status, 200, JSON.stringify(res.body));
assert.equal(stored("merchant_operations").promotions.find((item) => item.id === "p-gl-new").approval, "approved");
ok("Moderador Principal approves a promotion -> 200, approved");
res = await write("founder", "merchant_operations", { promotions: reviewAll("rejected") });
assert.equal(stored("merchant_operations").promotions.find((item) => item.id === "p-gl-new").approval, "rejected");
ok("admin rejects a promotion -> 200, rejected");
res = await write("sup", "merchant_operations", { promotions: reviewAll("approved") });
assert.deepEqual([res.status, res.body.reason], [403, "role_forbidden"]);
ok("Soporte tries to approve -> 403");
res = await write("buyer", "merchant_operations", { storeClosures: {} });
assert.deepEqual([res.status, res.body.reason], [403, "role_forbidden"]);
ok("customer writes merchant operations -> 403");

// demo promotion of the merchant's store stays approved when it first arrives
db.omnidrop_users.push({ pi_uid: "uid-rb", username: "bakery", role: "merchant", actor_id: "risebake", verification_status: "pi_verified" });
users.bakery = "uid-rb";
res = await write("bakery", "merchant_operations", {
  promotions: [{ id: "demo-promo-merienda", storeId: "risebake", title: "Merienda", kind: "discount", discountPercent: 10, createdAt: 1, approval: "approved" }],
});
assert.equal(stored("merchant_operations").promotions.find((item) => item.id === "demo-promo-merienda").approval, "approved");
ok("preloaded demo promotion of its own store -> stays approved (not turned pending)");

// ----- reading filtered by role -----
let view = await read("founder");
assert.equal(view.body.state.platform_config.value.treasuryReservePercent, 20);
assert.equal(view.body.state.merchant_operations.value.placementRequests.find((item) => item.id === "pl-rx-no").rejectionNote, "Texto engañoso");
ok("admin reads everything (treasury, rejection notes)");
view = await read("mod");
assert.equal(view.body.state.platform_config.value.treasuryReservePercent, undefined);
assert.equal(view.body.state.platform_config.value.actorStatuses["rider-demo-002"], false);
assert.ok(view.body.state.merchant_operations.value.promotions.some((item) => item.approval === "pending"));
ok("moderator reads all operations and suspensions, without treasury");
view = await read("shop");
let platform = view.body.state.platform_config.value;
let merchantOps = view.body.state.merchant_operations.value;
assert.equal(platform.treasuryOperationsPercent, undefined);
assert.equal(platform.platformCommissionPercent, 10);
assert.deepEqual(platform.actorStatuses, { cornerrx: false });
assert.deepEqual(merchantOps.promotions.filter((item) => item.storeId === "cornerrx").map((item) => item.id), ["p-rx-ok"]);
assert.ok(merchantOps.promotions.some((item) => item.id === "p-gl-1" && item.approval === "rejected"));
assert.deepEqual(merchantOps.placementRequests.filter((item) => item.storeId === "cornerrx").map((item) => item.id), ["pl-rx-ok"]);
assert.equal(merchantOps.placementRequests.find((item) => item.id === "pl-gl-1").rejectionNote, "Foto borrosa");
ok("merchant reads: no treasury, only store suspensions, others' approved promotions only, others' rejected placements hidden, its own complete");
view = await read("rider1");
platform = view.body.state.platform_config.value;
assert.deepEqual(platform.actorStatuses, { cornerrx: false, "rider-demo-001": false });
ok("rider reads its own suspension and suspended stores, never other riders'");
view = await read("buyer");
merchantOps = view.body.state.merchant_operations.value;
assert.deepEqual(view.body.state.platform_config.value.actorStatuses, { cornerrx: false });
assert.ok(merchantOps.promotions.every((item) => item.approval === "approved"));
assert.ok(merchantOps.placementRequests.every((item) => item.approval !== "rejected" && item.rejectionNote === undefined));
ok("customer reads only approved promotions, no rejected placements or notes, no rider suspensions");
res = await write("shop", "merchant_operations", { storePauses: { greenleaf: { since: 11, until: null } } });
assert.equal(res.body.merchant_operations.value.promotions.some((item) => item.storeId === "cornerrx" && item.approval !== "approved"), false);
ok("merchant's own save answer is filtered too (no other stores' pending/rejected)");

// ----- $OMNI free-delivery coupon on a real-payment mandado -----
db.omnidrop_quotes.push({
  id: "Q-COURIER",
  customer_uid: "uid-cust",
  city_id: "mar-del-plata",
  payload: { mode: "courier", distanceKm: 3, riderFeePi: 0.4, piExchangeRate: 1500 },
  total_pi: 0.4,
  expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
  used_order_ids: [],
});
const mandado = {
  id: "OD-7700001",
  storeId: "courier-express",
  customer: "@buyer",
  address: "Centro",
  pickupAddress: "Güemes 100",
  items: "",
  total: 0,
  status: "ready",
  claimed: false,
  pickedUp: false,
  isCourier: true,
  freeDelivery: true,
  createdAt: Date.now(),
  events: [],
};
res = await call(orders.POST, "/api/orders", "buyer", { order: mandado, quoteId: "Q-COURIER", secrets: { deliveryPin: "1234" } }, "POST");
assert.equal(res.status, 201, JSON.stringify(res.body));
const saved = db.omnidrop_orders.find((row) => row.id === mandado.id).payload;
assert.deepEqual([saved.total, saved.freeDelivery], [0.4, undefined]);
ok("real-payment mandado with the $OMNI coupon -> server charges π 0.4 and drops the coupon mark");

console.log(results.join("\n"));
console.log(`\n${results.length} checks passed`);
