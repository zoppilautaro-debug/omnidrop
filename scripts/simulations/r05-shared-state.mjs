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

const { db, controls } = await import(FAKE);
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
// Who changed the commission, when, and from what to what: written by the server.
const changes = () => stored("platform_config").commissionHistory.map(({ by, from, to }) => [by, from, to]);
assert.deepEqual(changes(), [["@founder", 5, 10]]);
assert.ok(Math.abs(stored("platform_config").commissionHistory[0].at - Date.now()) < 60_000);
await write("founder", "platform_config", { platformCommissionPercent: 10, treasuryReservePercent: 20 });
assert.equal(changes().length, 1);
await write("founder", "platform_config", { platformCommissionPercent: 7 });
await write("founder", "platform_config", { platformCommissionPercent: 10 });
assert.deepEqual(changes(), [["@founder", 7, 10], ["@founder", 10, 7], ["@founder", 5, 10]]);
res = await write("founder", "platform_config", { commissionHistory: [] });
assert.equal(changes().length, 3, JSON.stringify(res.body));
ok("each change of the commission stays written with its author; the same value writes nothing, and nobody erases it");

// ----- C5: a merchant writes only its own store -----
res = await write("shop", "merchant_operations", {
  storePauses: { greenleaf: { since: 10, until: null } },
  storeClosures: { cornerrx: 99 },
  storeDetails: { cornerrx: { phone: "666" }, greenleaf: { name: "Verde" } },
});
assert.equal(res.status, 200, JSON.stringify(res.body));
let ops = stored("merchant_operations");
assert.deepEqual(ops.storePauses, { cornerrx: { since: 1, until: null } , greenleaf: { since: 10, until: null } });
assert.deepEqual(ops.storeClosures, { risebake: 5 });
assert.deepEqual(ops.storeDetails, { cornerrx: { phone: "111" }, greenleaf: { name: "Verde" } });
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
assert.equal(view.body.state.platform_config.value.commissionHistory.length, 3);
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
assert.deepEqual([platform.treasuryOperationsPercent, platform.commissionHistory], [undefined, undefined]);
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
res = await call(orders.POST, "/api/orders", "buyer", { order: mandado, quoteId: "Q-COURIER", secrets: { pickupPin: "4321", deliveryPin: "1234" } }, "POST");
assert.equal(res.status, 201, JSON.stringify(res.body));
const saved = db.omnidrop_orders.find((row) => row.id === mandado.id).payload;
assert.deepEqual([saved.total, saved.freeDelivery], [0.4, undefined]);
ok("real-payment mandado with the $OMNI coupon -> server charges π 0.4 and drops the coupon mark");

// HOR-1: Monday in Buenos Aires. A Sunday shift continues across the weekly boundary.
const { changeHours, availabilityFor, validSchedule, eligibleWindows } = await import(`${ROOT}lib/omnidrop/store-availability.ts`);
const monday = Date.parse("2026-12-21T08:00:00-03:00");
const weekly = [[{ start: "08:00", end: "14:00" }], [], [], [], [], [], [{ start: "23:00", end: "02:00" }]];
const schedule = { enabled: true, weekly };
const id = "greenleaf";
const at = (data, time) => availabilityFor(data, id, time);
let hours = changeHours({}, id, { type: "open" }, monday);
assert.equal(at(hours, monday).canAcceptOrders, true);
assert.equal(availabilityFor(hours, id, monday, false).status, "suspended");
assert.equal(validSchedule({ enabled: true, weekly: [[{start:"01:00",end:"04:00"}], ...weekly.slice(1)] }), false);
hours = changeHours(hours, id, { type: "schedule", schedule }, monday - 86400000);
assert.equal(at(hours, monday - 60000).status, "opening_soon");
assert.equal(at(hours, monday).status, "awaiting_confirmation");
assert.equal(at(hours, monday - 7 * 3600000).status, "awaiting_confirmation");
assert.equal(at(hours, monday - 6 * 3600000).status, "closed");
hours = changeHours(hours, id, { type: "open" }, monday);
hours = changeHours(hours, id, { type: "open" }, monday + 1000);
assert.equal(hours.storeOpeningMetrics[id].onTime, 1);
const eligible = time => eligibleWindows(hours.storeSchedules[id], hours.storeOpeningMetrics[id], time);
assert.equal(eligible(monday), 2); // Sunday missed, Monday confirmed.
assert.equal(eligible(monday + 7 * 86400000 + 6 * 60000), 4);
assert.equal(at(hours, monday).nextClosingAt, monday + 6 * 3600000);
assert.equal(at(hours, monday + 6 * 3600000).canAcceptOrders, false);
assert.equal(at(hours, monday + 7 * 86400000).status, "awaiting_confirmation");
const paused = changeHours(hours, id, { type: "pause", minutes: 15 }, monday);
assert.equal(at(paused, monday).canAcceptOrders, false);
assert.equal(at(paused, monday + 900000).canAcceptOrders, true);
const extra = changeHours(hours, id, { type: "open" }, monday + 7 * 3600000);
assert.equal(at(extra, monday + 7 * 3600000).canAcceptOrders, true);
assert.equal(at(extra, monday + 8 * 3600000).canAcceptOrders, false);
ok("HOR-1 weekly boundaries, overnight overlap, confirmation, pause, exception and score");

const hoursWrite = (action, storeId = id) => write("shop", "merchant_operations", { hoursAction: { storeId, ...action } });
assert.equal((await hoursWrite({ type: "open" }, "cornerrx")).status, 403);
assert.equal((await hoursWrite({ type: "schedule", schedule: { enabled: true, weekly: [] } })).status, 422);
assert.equal((await write("shop", "merchant_operations", { storeOpeningMetrics: {} })).status, 422);
assert.equal((await hoursWrite({ type: "schedule", schedule })).status, 200);
assert.equal((await hoursWrite({ type: "close" })).status, 200);
assert.ok(stored("merchant_operations").storeSchedules.greenleaf.enabled);
assert.ok(stored("merchant_operations").storeOpeningStates.greenleaf.closedUntil);
assert.deepEqual((await read("buyer")).body.state.merchant_operations.value.storeOpeningMetrics, {});
ok("HOR-1 per-store writes and private metrics");

const quotesApi = await import(`${ROOT}app/api/quotes/route.ts`);
const cartQuote = () => call(quotesApi.POST, "/api/quotes", "buyer", { items: [{productId: "gl-3", qty: 1}], deliveryCoordinates: { latitude: -38.0055, longitude: -57.5426 } }, "POST");
const beforeQuotes = db.omnidrop_quotes.length;
controls.fail.push({ table: "omnidrop_shared_state", op: "select" });
const unavailable = await cartQuote();
assert.deepEqual([unavailable.status, unavailable.body.reason], [503,"availability_unavailable"]);
const closedQuote = await cartQuote();
assert.deepEqual([closedQuote.status, closedQuote.body.reason], [422,"store_paused"]);
assert.equal(db.omnidrop_quotes.length, beforeQuotes);
assert.equal((await hoursWrite({ type: "open" })).status, 200);
assert.equal((await cartQuote()).status, 201);
ok("HOR-1 quote fails closed on read error and closure, recovers on opening");

console.log(results.join("\n"));
console.log(`\n${results.length} checks passed`);
