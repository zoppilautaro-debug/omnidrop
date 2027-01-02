// v1.5.1 check: what the apps hear with the phone locked (GET /api/device-alerts); v1.5.3: OmniRider too.
// They listen only while the store is online, the customer has an order on its way or the rider is on shift, they get
// only ids and kinds, and never an order of somebody else. In-memory Supabase, no network.
// Run from the project root:
// node --no-warnings --experimental-strip-types scripts/simulations/device-alerts.mjs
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
const { GET } = await import(`${ROOT}app/api/device-alerts/route.ts`);
const results = [];
const ok = (label) => results.push(`ok  ${label}`);

const user = (username, role, actor_id = null) =>
  db.omnidrop_users.push({ pi_uid: `uid-${username}`, username, role, actor_id, verification_status: "pi_verified" });
user("shop", "merchant", "greenleaf");
user("team", "admin");
user("courier", "rider", "rider-demo-001");
user("ana", "customer");
user("beto", "customer");

/** As the phone asks: with the cookie of its page. */
const ask = async (username, query) => {
  const token = username && shared.signSession({ uid: `uid-${username}`, username, exp: Math.floor(Date.now() / 1000) + 3600 });
  const response = await GET(new Request(`https://omnidrop.example/api/device-alerts?${query}`, {
    headers: token ? { cookie: `theme=x; ${shared.SESSION_COOKIE}=${token}` } : {},
  }));
  const body = await response.json();
  return { status: response.status, reason: body.reason, active: body.active, next: body.nextCheckMs, alerts: body.alerts, body };
};
const ids = (answer) => answer.alerts.map(({ id, kind, loud }) => `${id} ${kind} ${loud ? "loud" : "quiet"}`).sort();
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const order = (id, fields = {}, payload = {}) => {
  const row = {
    id, store_id: "greenleaf", customer_uid: "uid-ana", status: "new", created_at: ago(1), updated_at: ago(1),
    payload: { customer: "@ana", address: "Calle 1", customerPhone: "+54 2235551234", total: 3, events: [], ...payload }, ...fields,
  };
  db.omnidrop_orders.push(row);
  return row;
};
const settings = (key, value) => {
  const row = db.omnidrop_shared_state.find((item) => item.key === key);
  if (row) row.value = value;
  else db.omnidrop_shared_state.push({ key, value, updated_at: ago(0) });
};

// ----- who may ask -----
assert.equal((await ask(null, "app=merchant")).status, 401);
for (const [username, query] of [["courier", "app=merchant&store=greenleaf"], ["ana", "app=merchant&store=greenleaf"], ["shop", "app=rider"], ["ana", "app=rider"], ["team", "app=merchant"]]) {
  const answer = await ask(username, query);
  assert.deepEqual([answer.status, answer.reason], [403, "role_not_linked"], `${username} ${query}`);
}
ok("no session -> 401; only a store and a rider hear orders, and the team has to say which store it opened");

// ----- OmniStore -----
let r = await ask("shop", "app=merchant&store=");
assert.deepEqual([r.status, r.active, r.next, r.alerts], [200, true, 10_000, []]);
ok("store online with nothing waiting -> it listens, and asks again in 10 s");
const waiting = order("OD-1");
order("OD-2", { store_id: "cornerrx" });
order("OD-3", { status: "preparing" });
r = await ask("shop", "app=merchant&store=cornerrx");
assert.deepEqual(ids(r), ["OD-1 order loud"]);
ok("a new order rings until it is answered; another store's code gives this store nothing of it");
assert.deepEqual([Object.keys(r.body).sort(), Object.keys(r.alerts[0]).sort()], [["active", "alerts", "nextCheckMs", "ok"], ["id", "kind", "loud"]]);
ok("only ids and kinds travel: no name, address, phone nor amount");
assert.deepEqual(ids(await ask("team", "app=merchant&store=cornerrx")), ["OD-2 order loud"]);
ok("the team hears the store it opened by its code");
settings("platform_config", { actorStatuses: { greenleaf: false } });
assert.equal((await ask("shop", "app=merchant")).active, true);
waiting.status = "preparing";
r = await ask("shop", "app=merchant");
assert.deepEqual([r.active, r.next, r.alerts], [false, 900_000, []]);
settings("platform_config", {});
const weekly = Array.from({ length: 7 }, () => [{ start: "18:00", end: "21:00" }]);
settings("merchant_operations", { storeSchedules: { greenleaf: { enabled: true, automatic: true, weekly } } });
r = await ask("shop", "app=merchant");
assert.deepEqual([r.active, r.next], [false, 900_000]);
settings("merchant_operations", {});
ok("suspended or closed -> it rests and looks again within 15 min, but first rings what was already waiting");
controls.fail.push({ table: "omnidrop_shared_state", op: "select" });
r = await ask("shop", "app=merchant");
assert.deepEqual([r.status, r.reason], [503, "availability_unavailable"]);
controls.fail.length = 0;
ok("the server cannot tell -> 503: the phone keeps what it had and asks again");

// ----- OmniDrop -----
db.omnidrop_orders.length = 0;
r = await ask("ana", "app=customer");
assert.deepEqual([r.status, r.active, r.next, r.alerts], [200, false, null, []]);
ok("customer with nothing on its way -> it stops listening by itself");
db.omnidrop_checkout_intents.push({ id: "CI-1", customer_uid: "uid-ana", status: "open", payload: {}, expires_at: ago(-10) });
assert.equal((await ask("ana", "app=customer")).active, true);
db.omnidrop_checkout_intents[0].expires_at = ago(1);
assert.equal((await ask("ana", "app=customer")).active, false);
ok("a purchase on its way to Pi Browser -> it already listens; one that expired does not count");
const mine = order("OD-4");
order("OD-5", { customer_uid: "uid-beto", status: "preparing" }, { customer: "@beto" });
r = await ask("ana", "app=customer");
assert.deepEqual([r.active, r.next, r.alerts], [true, 10_000, []]);
mine.status = "preparing";
assert.deepEqual(ids(await ask("ana", "app=customer")), ["OD-4:preparing preparing quiet"]);
Object.assign(mine, { status: "ready" });
Object.assign(mine.payload, {
  pickedUp: true,
  chatMessages: [
    { id: "M-1", sender: "rider", text: "Hola", timestamp: ago(31) },
    { id: "M-2", sender: "customer", text: "Hola", timestamp: ago(2) },
    { id: "M-3", sender: "rider", text: "Estoy en la puerta", timestamp: ago(1) },
  ],
});
r = await ask("ana", "app=customer");
assert.deepEqual(ids(r), ["OD-4:M-3 message loud", "OD-4:onTheWay onTheWay quiet"]);
assert.equal(JSON.stringify(r.body).includes("puerta"), false);
ok("the rider's message rings, its steps are a plain notice; never an old message, its own, the text or another customer's order");
mine.status = "delivered";
r = await ask("ana", "app=customer");
assert.deepEqual([r.active, r.next, r.alerts], [false, null, []]);
ok("delivered -> it stops listening");
const cancelled = (actor, minutes = 1) => ({ status: "cancelled", events: [{ status: "new", actor: "@ana", timestamp: ago(60) }, { status: "cancelled", actor, timestamp: ago(minutes) }] });
for (const [actor, minutes, expected] of [["merchant", 1, ["OD-4:cancelled cancelled loud"]], ["customer", 1, []], ["@ana", 1, []], ["merchant", 31, []]]) {
  const { status, events } = cancelled(actor, minutes);
  Object.assign(mine, { status, updated_at: ago(minutes) });
  mine.payload.events = events;
  assert.deepEqual(ids(await ask("ana", "app=customer")), expected, `${actor} ${minutes}`);
}
ok("cancelled by the store -> it rings; by the customer, or half an hour ago -> it does not");

// ----- OmniRider, with the session of its page: no GPS linked, no location allowed -----
db.omnidrop_orders.length = 0;
const account = (username) => db.omnidrop_users.find((row) => row.username === username);
const shift = (fields = {}) => ({
  online: true, pausedUntil: null, endsAt: Date.now() + 4 * 3_600_000, riderId: "rider-demo-001", updatedAt: Date.now(), ...fields,
});
const offered = order("OD-6", { status: "preparing" });
order("OD-7", { status: "ready", claimed_by_rider_id: "rider-demo-002" });
order("OD-8");
for (const saved of [undefined, null, { ...shift(), online: false }, shift({ updatedAt: Date.now() - 9 * 3_600_000 })]) {
  account("courier").rider_shift = saved;
  r = await ask("courier", "app=rider");
  assert.deepEqual([r.status, r.active, r.next, r.alerts], [200, false, null, []], JSON.stringify(saved));
}
ok("rider off shift, or with a shift of yesterday -> it does not listen");
account("courier").rider_shift = shift();
r = await ask("courier", "app=rider");
assert.deepEqual([r.active, r.next, ids(r)], [true, 10_000, ["OD-6 order loud"]]);
assert.equal(account("courier").rider_device_id, undefined);
assert.deepEqual([Object.keys(r.body).sort(), Object.keys(r.alerts[0]).sort()], [["active", "alerts", "nextCheckMs", "ok"], ["id", "kind", "loud"]]);
ok("on shift without its phone linked -> what nobody took rings; not what another rider has nor what the store did not accept");
// The founder's own test of 02/01/2027: the admin account, working as a rider.
assert.equal((await ask("team", "app=rider")).active, false);
account("team").rider_shift = shift({ riderId: "rider-demo-003" });
assert.deepEqual(ids(await ask("team", "app=rider")), ["OD-6 order loud"]);
ok("the team on shift as the rider it chose -> the same");
const until = (ms) => Date.now() + ms;
for (const [pause, low, high] of [[600_000, 595_000, 600_000], [5_000, 60_000, 60_000]]) {
  account("courier").rider_shift = shift({ pausedUntil: until(pause) });
  r = await ask("courier", "app=rider");
  assert.deepEqual([r.active, r.alerts, r.next >= low && r.next <= high], [false, [], true], String(r.next));
}
ok("in a pause -> it rests and looks again when it ends, never before a minute");
account("courier").rider_shift = shift({ endsAt: until(240_000) });
assert.deepEqual([(await ask("courier", "app=rider")).active, ids(await ask("courier", "app=rider"))], [true, []]);
account("courier").rider_shift = shift({ pausePending: true });
assert.deepEqual(ids(await ask("courier", "app=rider")), []);
account("courier").rider_shift = shift();
const held = ["OD-9", "OD-10", "OD-11"].map((id) => order(id, { status: "ready", claimed_by_rider_id: "rider-demo-001" }));
assert.deepEqual([(await ask("courier", "app=rider")).active, ids(await ask("courier", "app=rider"))], [true, []]);
held[0].status = "delivered";
assert.deepEqual(ids(await ask("courier", "app=rider")), ["OD-6 order loud"]);
offered.claimed_by_rider_id = "rider-demo-002";
assert.deepEqual(ids(await ask("courier", "app=rider")), []);
ok("last 5 minutes, a pause on its way or three open orders -> it listens without ringing; taken by another rider -> it stops");
controls.fail.push({ table: "omnidrop_orders", op: "select" });
assert.notEqual((await ask("courier", "app=rider")).status, 200);
controls.fail.length = 0;
ok("the server cannot read the orders -> an error: the phone keeps what it had and asks again");

console.log(results.join("\n"));
console.log(`\n${results.length} checks passed`);
