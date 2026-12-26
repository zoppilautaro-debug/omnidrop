// Paged order history of GET /api/orders: without parameters the answer is the
// same as always; with limit, offset or before every old order can be reached,
// once each, also when several share their creation time, and nobody sees more
// than its own orders.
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

for (const [uid, role, actor_id] of [
  ["founder", "admin"], ["helper", "support"], ["buyer", "customer"], ["other", "customer"],
  ["shop", "merchant", "greenleaf"], ["r1", "rider", "rider-demo-001"], ["r20", "rider", "rider-demo-020"],
]) {
  db.omnidrop_users.push({ pi_uid: uid, username: uid, role, actor_id: actor_id ?? null, verification_status: "pi_verified" });
}
async function get(uid, query = "") {
  const token = uid && shared.signSession({ uid, username: uid, exp: Math.floor(Date.now() / 1000) + 3600 });
  const response = await orders.GET(
    new Request(`https://omnidrop.example/api/orders${query}`, { headers: token ? { authorization: `Bearer ${token}` } : {} }),
  );
  return { status: response.status, body: await response.json() };
}
const ids = (res) => res.body.orders.map((order) => order.id);

const HOUR = 3_600_000;
const NOW = Date.now();
let count = 0;
/** One stored order. Its created_at is written as Supabase answers it: "+00:00" and microseconds. */
function seed(hoursAgo, fields = {}) {
  const id = `OD-${5000000 + ++count}`;
  const createdAt = NOW - hoursAgo * HOUR;
  const payload = {
    id, storeId: "greenleaf", customer: "@buyer", customerPhone: "+54 223 555 0101", address: "Güemes 1234, depto 5B",
    items: "gl-1:1:1.2", total: 1.7, riderFeePi: 0.3, status: "delivered", claimed: true, pickedUp: true,
    riderId: "rider-demo-001", claimedByRiderId: "rider-demo-001", createdAt,
    events: [{ status: "new", actor: "@buyer", timestamp: new Date(createdAt).toISOString() }],
    ...fields,
  };
  db.omnidrop_orders.push({
    ...shared.toColumns(payload, "seed"),
    created_at: new Date(createdAt).toISOString().replace("Z", "456+00:00"),
    payload,
    customer_uid: payload.customer.slice(1),
    updated_at: new Date(NOW).toISOString(),
  });
  return id;
}
/** Every page from the newest to the last one. */
async function walk(uid, limit) {
  const seen = [];
  let before = "";
  for (let turn = 0; turn < 500; turn += 1) {
    const res = await get(uid, `?limit=${limit}${before && `&before=${before}`}`);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.ok(res.body.orders.length <= limit);
    seen.push(...ids(res));
    if (res.body.nextBefore === null) return seen;
    // Written straight into the address, without encoding: it must survive.
    before = res.body.nextBefore;
    assert.match(before, /^[A-Za-z0-9_.:-]+$/);
  }
  throw new Error("endless pages");
}
let checks = 0;
const ok = (label) => {
  checks += 1;
  console.log(`ok  ${label}`);
};

// 400 delivered orders in the last 200 hours, in carts of 4 with the same creation time.
for (let index = 0; index < 400; index += 1) seed(Math.floor(index / 4) * 2 + 1, index % 7 === 0 ? { customer: "@other" } : {});
const open = seed(300, { status: "ready", claimed: false, pickedUp: false, riderId: undefined, claimedByRiderId: undefined });
const foreign = seed(310, { storeId: "cornerrx", riderId: "rider-demo-020", claimedByRiderId: "rider-demo-020" });
const all = db.omnidrop_orders.map((row) => row.id);

// --- Without parameters: as always ----------------------------------------
let res = await get("founder");
assert.deepEqual(Object.keys(res.body).sort(), ["complete", "ok", "orders"]);
const recent = db.omnidrop_orders.filter((row) => row.status === "ready" || Date.parse(row.created_at) >= NOW - 24 * HOUR);
assert.deepEqual(ids(res).sort(), recent.map((row) => row.id).sort());
assert.ok(ids(res).includes(open) && ids(res).length < 60);
assert.deepEqual(Object.keys(res.body.orders[0]).sort(), ["custody", "id", "own", "payload", "updatedAt"]);
assert.deepEqual(ids(await get("founder", "?")), ids(res));
assert.deepEqual(ids(await get("founder", "?anything=1")), ids(res));
ok("no parameters: open orders and the last 24 h, each saying whether it is of this account");

for (let index = 0; index < 160; index += 1) seed(0.5, { storeId: "pawsome", customer: "@other" });
assert.equal(res.body.complete, true);
res = await get("founder");
// Not the whole list: a missing order says nothing.
assert.deepEqual([ids(res).length, res.body.complete], [150, false]);
assert.equal((await walk("founder", 150)).length, 562);
ok("no parameters: still at most 150; with pages the other 412 can be read too");

// --- Pages ----------------------------------------------------------------
const everything = db.omnidrop_orders.map((row) => row.id).sort();
for (const limit of [150, 50, 7, 3]) {
  const seen = await walk("founder", limit);
  assert.equal(new Set(seen).size, seen.length, `limit ${limit}: repeated orders`);
  assert.deepEqual([...seen].sort(), everything, `limit ${limit}`);
}
ok("pages of 150, 50, 7 or 3: every order once, also when a page ends in the middle of a cart");

const whole = await walk("founder", 150);
const byOffset = [];
for (let offset = 0; offset < whole.length; offset += 40) byOffset.push(...ids(await get("founder", `?limit=40&offset=${offset}`)));
assert.deepEqual(byOffset, whole);
res = await get("founder", "?limit=40&offset=5000");
assert.deepEqual([res.status, res.body.orders, res.body.nextBefore], [200, [], null]);
assert.deepEqual(ids(await get("founder", "?offset=0")), whole.slice(0, 150));
ok("offset gives the same order as the cursor, and past the end there is an empty page");

const cut = db.omnidrop_orders.find((row) => row.id === all[200]).created_at.replace("+00:00", "Z");
const older = ids(await get("founder", `?limit=10&before=${cut}`));
assert.ok(older.every((id) => db.omnidrop_orders.find((row) => row.id === id).created_at < cut.replace("Z", "+00:00")));
assert.equal(older.length, 10);
assert.deepEqual(ids(await get("founder", `?limit=10&before=${encodeURIComponent(cut.replace("Z", "+00:00"))}`)), older);
// The exact end: a full last page announces nothing else.
res = await get("r20", "?limit=1");
assert.deepEqual([ids(res), res.body.nextBefore], [[foreign], null]);
ok("before also takes a plain time; a last page that is exactly full does not promise another one");

// An order created while somebody reads does not move the next pages.
const first = await get("founder", "?limit=20");
const late = seed(0, { storeId: "pawsome" });
const second = await get("founder", `?limit=20&before=${first.body.nextBefore}`);
assert.deepEqual([...ids(first), ...ids(second)], whole.slice(0, 40));
db.omnidrop_orders.splice(db.omnidrop_orders.findIndex((row) => row.id === late), 1);
ok("a new order arriving between two pages neither repeats nor skips any");

// --- Who sees what ----------------------------------------------------------
const owner = (field, value) => db.omnidrop_orders.filter((row) => row[field] === value).map((row) => row.id).sort();
assert.deepEqual((await walk("buyer", 30)).sort(), owner("customer_uid", "buyer"));
assert.deepEqual((await walk("shop", 30)).sort(), owner("store_id", "greenleaf"));
assert.deepEqual((await walk("helper", 150)).sort(), everything);
const mine = await walk("r1", 30);
assert.deepEqual([...mine].sort(), owner("claimed_by_rider_id", "rider-demo-001"));
assert.ok(!mine.includes(open) && !mine.includes(foreign));
assert.ok(ids(await get("r20")).includes(open) && !(await walk("r20", 30)).includes(open));
assert.equal((await get(null, "?limit=5")).status, 401);
ok("customer, store and rider page only through their own orders; staff through all; no session -> 401");

// The Android app lists what the same Pi account paid in Pi Browser; the account itself never leaves.
assert.ok((await get("buyer")).body.orders.every((order) => order.own === true));
for (const uid of ["founder", "shop", "r1"]) assert.ok((await get(uid)).body.orders.every((order) => order.own === false), uid);
const bought = seed(0.2, { customer: "@founder" });
assert.deepEqual((await get("founder")).body.orders.filter((order) => order.own).map((order) => order.id), [bought]);
assert.ok(!JSON.stringify((await get("founder")).body).includes("customer_uid"));
db.omnidrop_orders.splice(db.omnidrop_orders.findIndex((row) => row.id === bought), 1);
ok("own: the customer's orders on any device; staff receives all of them but only its purchases are its own");

const page = await get("r1", "?limit=150");
const text = JSON.stringify(page.body);
for (const hidden of ["@buyer", "@other", "Güemes", "0101"]) assert.ok(!text.includes(hidden), hidden);
assert.deepEqual([page.body.orders[0].payload.riderFeePi, page.body.orders[0].payload.total], [0.3, 1.7]);
const active = seed(0.1, { status: "ready" });
const held = (await get("r1", "?limit=150")).body.orders.find((order) => order.id === active);
assert.deepEqual([held.payload.customer, held.payload.address], ["@buyer", "Güemes 1234, depto 5B"]);
assert.ok(JSON.stringify((await get("shop", "?limit=5")).body).includes("@buyer"));
ok("a rider's history has the amounts but no customer name, address or phone; the order it is carrying keeps them");

// --- Values that are not a page ---------------------------------------------
const cursor = first.body.nextBefore;
for (const query of [
  "?limit=0", "?limit=151", "?limit=-1", "?limit=abc", "?limit=", "?limit=1e2", "?limit=5.5",
  "?offset=-1", "?offset=x", "?offset=", "?offset=1234567", "?before=", "?before=yesterday", "?before=2026-12-22",
  `?before=${cursor}),or(status.eq.new`, `?before=${encodeURIComponent(`${cursor},id.gte.0`)}`,
  "?before=2026-99-99T00:00:00Z", `?before=${cursor}%00`, `?before=${encodeURIComponent(`${cut}_a b`)}`,
]) {
  res = await get("founder", query);
  assert.deepEqual([res.status, res.body.reason], [422, "invalid_page"], query);
}
controls.fail.push({ table: "omnidrop_orders", op: "select" });
assert.ok((await get("founder", "?limit=5")).status >= 500);
ok("an invalid limit, offset or cursor -> 422, and no filter can be written through it; a failed read is not an empty page");

console.log(`${checks} checks passed`);
