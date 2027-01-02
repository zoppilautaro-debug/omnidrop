// P1/P2 checks: standard hours of the pilot stores, shared settings that never
// stop syncing, notice of a long wait, a paused or off-shift rider takes no
// order, and nobody changes the address, the phone, the events or the messages
// of somebody else. In-memory Supabase, no network. Run from the project root.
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
const state = await import(`${ROOT}app/api/shared-state/route.ts`);
const { readStoreOperations } = await import(`${ROOT}lib/omnidrop/store-availability-server.ts`);
const { getSupabaseAdminClient } = await import(FAKE);
const hours = await import(`${ROOT}lib/omnidrop/store-availability.ts`);
const { STORES, PILOT_STORE_HOURS } = await import(`${ROOT}lib/omnidrop/data.ts`);
const { sharedStateDelay, waitingFor, WAIT_NOTICE_MINUTES } = await import(`${ROOT}lib/omnidrop/sync-rules.ts`);
const { orderText, storeTagline } = await import(`${ROOT}lib/omnidrop/saved-notes.ts`);

const results = [];
const ok = (label) => results.push(`ok  ${label}`);

// ===== P1-4: standard hours =====
const at = (text) => Date.parse(`${text}:00-03:00`); // Mar del Plata
const EMPTY = { storeSchedules: {}, storeOpeningStates: {}, storePauses: {}, storeClosures: {}, storeOpeningMetrics: {} };
const status = (id, now, data = {}) =>
  hours.availabilityFor({ ...EMPTY, ...data, storeSchedules: hours.withStandardHours(data.storeSchedules) }, id, now).status;
assert.deepEqual(Object.keys(PILOT_STORE_HOURS).sort(), STORES.map((store) => store.id).sort());
for (const [id, schedule] of Object.entries(hours.withStandardHours())) assert.equal(hours.validSchedule(schedule), true, id);
ok("the 6 pilot stores have valid standard hours");

// Tuesday 2027-01-05, Sunday 2027-01-10.
assert.deepEqual(["2027-01-05T03:00", "2027-01-05T08:10", "2027-01-05T08:30", "2027-01-05T20:59", "2027-01-05T21:00"].map((t) => status("greenleaf", at(t))),
  ["closed", "opening_soon", "open", "open", "closed"]);
assert.deepEqual(["2027-01-10T13:59", "2027-01-10T14:00"].map((t) => status("greenleaf", at(t))), ["open", "closed"]);
assert.deepEqual(["2027-01-05T00:10", "2027-01-05T00:15", "2027-01-05T23:59"].map((t) => status("polarscoop", at(t))), ["open", "closed", "open"]);
ok("they open and close by themselves, with no confirmation, also past midnight and on Sundays");

const NIGHT = at("2027-01-05T03:00");
const DAY = at("2027-01-05T12:00");
const manual = { greenleaf: { enabled: false, weekly: Array.from({ length: 7 }, () => []) } };
assert.equal(status("greenleaf", NIGHT, { storeSchedules: manual }), "open");
const own = { greenleaf: { enabled: true, weekly: PILOT_STORE_HOURS.greenleaf, since: 1 } };
assert.equal(status("greenleaf", DAY, { storeSchedules: own }), "awaiting_confirmation");
let changed = hours.changeHours({}, "greenleaf", { type: "schedule", schedule: { enabled: true, weekly: PILOT_STORE_HOURS.greenleaf } }, DAY, true);
assert.equal(changed.storeSchedules.greenleaf.enabled, true);
assert.equal(changed.storeSchedules.greenleaf.automatic, undefined);
assert.equal(Object.keys(changed.storeSchedules).length, 1);
ok("what the store saves wins (manual, or its own hours with confirmation); only its own schedule is saved");
assert.equal(hours.availabilityFor(EMPTY, "greenleaf", NIGHT).status, "open");
ok("the open demo has no standard hours: it can be tried at any time");

const read = await readStoreOperations(getSupabaseAdminClient());
assert.equal(read.hours.storeSchedules.risebake.automatic, true);
assert.equal(hours.availabilityFor(read.hours, "risebake", NIGHT).status, "closed");
ok("the server applies the same hours to quotes, orders and payments");

// ===== P1-2: shared settings =====
assert.deepEqual([0, 1, 2, 3, 4, 500].map(sharedStateDelay), [8000, 16000, 32000, 60000, 60000, 60000]);
ok("retries: 8 s, 16 s, 32 s and then every minute, for ever; back to 8 s after a good answer");

// ===== P1-4: notice of a long wait =====
const minutes = (count) => count * 60_000;
const waits = (order, passed) => waitingFor({ createdAt: 0, events: [], ...order }, minutes(passed));
assert.equal(WAIT_NOTICE_MINUTES, 5);
assert.deepEqual([waits({ status: "new" }, 4.9), waits({ status: "new" }, 5), waits({ status: "preparing" }, 50)], [null, "store", null]);
const ready = { status: "ready", events: [{ status: "ready", timestamp: new Date(minutes(20)).toISOString() }] };
assert.deepEqual([waits(ready, 24), waits(ready, 25), waits({ ...ready, claimed: true }, 60)], [null, "rider", null]);
ok("the customer is told after 5 minutes without a store or without a rider, and not before");

// ===== P2: riders without an active shift =====
for (const [uid, role, actorId] of [["ana", "customer", null], ["shop", "merchant", "greenleaf"], ["leo", "rider", "rider-demo-001"]]) {
  db.omnidrop_users.push({ pi_uid: uid, username: uid, role, actor_id: actorId, verification_status: "pi_verified", rider_shift: null });
}
const leo = db.omnidrop_users.at(-1);
async function call(handler, who, body, method = "PATCH") {
  const token = shared.signSession({ uid: who, username: who, exp: Math.floor(Date.now() / 1000) + 3600 });
  const response = await handler(new Request("https://omnidrop.example/api", {
    method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, ...(body && { body: JSON.stringify(body) }),
  }));
  return { status: response.status, body: await response.json() };
}
let seq = 0;
function seed(fields = {}) {
  const payload = {
    id: `OD-${7000000 + ++seq}`, storeId: "greenleaf", customer: "@ana", customerPhone: "+54 223 555 0101", address: "Güemes 1234",
    deliveryCoordinates: { latitude: -38.0123, longitude: -57.5456 }, items: "gl-1:1:1.2", total: 1.7, riderFeePi: 0.3, distanceKm: 2.4,
    status: "ready", claimed: false, pickedUp: false, createdAt: Date.now(),
    events: [{ status: "new", actor: "@ana", timestamp: new Date().toISOString() }], ...fields,
  };
  db.omnidrop_orders.push({ ...shared.toColumns(payload, "seed"), payload, customer_uid: "ana", updated_at: new Date().toISOString() });
  return payload.id;
}
const row = (id) => db.omnidrop_orders.find((item) => item.id === id);
const send = (who, id, fields) => call(orders.PATCH, who, { order: { ...row(id).payload, ...fields }, baseUpdatedAt: row(id).updated_at });
const MINE = { claimed: true, riderId: "rider-demo-001", claimedByRiderId: "rider-demo-001" };
const onShift = (extra = {}) => ({ online: true, pausedUntil: null, updatedAt: Date.now(), ...extra });

const free = seed();
for (const [shift, reason, label] of [
  [null, "rider_off_shift", "never started"], [onShift({ online: false }), "rider_off_shift", "finished"],
  [onShift({ updatedAt: Date.now() - 13 * 3_600_000 }), "rider_off_shift", "silent for 13 hours"],
  [onShift({ endsAt: Date.now() - minutes(10) }), "rider_off_shift", "booked shift over"],
  [onShift({ pausedUntil: Date.now() + minutes(10) }), "rider_paused", "paused"], [onShift({ pausePending: true }), "rider_paused", "pause asked"],
]) {
  leo.rider_shift = shift;
  const res = await send("leo", free, MINE);
  assert.deepEqual([res.status, res.body.reason, res.body.order?.payload.claimed], [422, reason, false], label);
  assert.equal(row(free).payload.claimed, false, label);
}
ok("rider without a shift, finished, silent, over or paused -> 422 with the order as it is, still free");

leo.rider_shift = onShift();
db.omnidrop_shared_state.push({ key: "platform_config", value: { actorStatuses: { "rider-demo-001": false } }, updated_at: new Date().toISOString() });
let res = await send("leo", free, MINE);
assert.deepEqual([res.status, res.body.reason, row(free).payload.claimed], [422, "rider_suspended", false]);
db.omnidrop_shared_state.length = 0;
controls.fail.push({ table: "omnidrop_shared_state", op: "select" });
res = await send("leo", free, MINE);
assert.deepEqual([res.status, res.body.reason, row(free).payload.claimed], [503, "rider_status_unavailable", false]);
ok("rider suspended in /admin -> 422; if the server cannot check it -> 503 and the order stays free");

const before = structuredClone(row(free).payload);
res = await send("leo", free, { ...MINE, address: "Otra 1", customerPhone: "1", total: 1.7, events: [...before.events,
  { status: "claimed", actor: "rider_rider-demo-002", timestamp: new Date().toISOString() }, { status: "delivered", actor: "@ana", timestamp: new Date().toISOString() }] });
assert.equal(res.status, 200, JSON.stringify(res.body));
let saved = row(free).payload;
assert.deepEqual([saved.claimedByRiderId, saved.address, saved.customerPhone], ["rider-demo-001", "Güemes 1234", "+54 223 555 0101"]);
assert.deepEqual(saved.events.map((event) => [event.status, event.actor]), [["new", "@ana"], ["claimed", "rider_rider-demo-001"]]);
ok("rider on shift takes it -> 200; the address and phone stay, the event is signed by the server and a false one is dropped");

leo.rider_shift = onShift({ online: false });
res = await send("leo", free, { claimed: false, riderId: undefined, claimedByRiderId: undefined });
assert.deepEqual([res.status, row(free).payload.claimedByRiderId], [200, undefined]);
ok("a rider without a shift can still give back the order it holds");

// ===== P2: address, phone and events of others =====
const trip = seed({ ...MINE, pickedUp: true, events: [
  { status: "new", actor: "@ana", timestamp: "2026-12-24T12:00:00.000Z" }, { status: "ready", actor: "merchant_greenleaf", timestamp: "2026-12-24T12:10:00.000Z" }] });
const kept = structuredClone(row(trip).payload);
for (const who of ["ana", "shop", "leo"]) {
  res = await send(who, trip, {
    address: "Otra 999", customerPhone: "+1 000", description: "x", deliveryCoordinates: { latitude: -38.1, longitude: -57.6 },
    events: [{ status: "new", actor: "@otro", timestamp: "2020-01-01T00:00:00.000Z" }, { status: "cancelled", actor: "@ana", timestamp: "2020-01-01T00:00:00.000Z" },
      { status: "delivered", actor: "rider_rider-demo-001", timestamp: "2026-12-24T12:30:00.000Z" }],
  });
  assert.equal(res.status, 200, `${who} ${JSON.stringify(res.body)}`);
  saved = row(trip).payload;
  for (const key of ["address", "customerPhone", "customer", "description", "deliveryCoordinates", "events", "status"]) assert.deepEqual(saved[key], kept[key], `${who} ${key}`);
}
ok("during a delivery, customer, store and rider cannot change the address, phone, point or events");

const message = (id, sender, text) => ({ id, sender, text, timestamp: new Date().toISOString() });
res = await send("ana", trip, { chatMessages: [message("a", "customer", "hola"), message("b", "rider", "falso")] });
assert.equal(res.status, 200);
res = await send("leo", trip, { chatMessages: [message("a", "customer", "cambiado"), message("c", "rider", "llego")] });
assert.deepEqual(row(trip).payload.chatMessages.map((item) => [item.sender, item.text]), [["customer", "hola"], ["rider", "llego"]]);
ok("each one writes only its own chat messages and cannot change or delete the others");

const cooking = seed({ status: "new" });
res = await send("shop", cooking, { status: "preparing", prepTimeMinutes: 20, address: "Otra 5", events: [...row(cooking).payload.events,
  { status: "preparing", actor: "merchant_greenleaf", timestamp: new Date().toISOString() }] });
assert.equal(res.status, 200, JSON.stringify(res.body));
saved = row(cooking).payload;
assert.deepEqual([saved.status, saved.prepTimeMinutes, saved.address, saved.events.length], ["preparing", 20, "Güemes 1234", 2]);
ok("the store accepts with its preparation time; the address stays");

// ===== Hours through the shared state =====
// 13:00 here (fake-supabase.mjs): a store with no saved hours is open.
const live = async () => hours.availabilityFor((await readStoreOperations(getSupabaseAdminClient())).hours, "greenleaf", Date.now()).status;
const act = (action) => call(state.PATCH, "shop", { key: "merchant_operations", sections: { hoursAction: { storeId: "greenleaf", ...action } } });
const steps = [await live()];
for (const type of ["close", "open"]) {
  res = await act({ type });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  steps.push(await live());
}
assert.deepEqual(steps, ["open", "closed", "open"]);
const written = db.omnidrop_shared_state.find((item) => item.key === "merchant_operations").value;
assert.deepEqual([written.storeSchedules, written.storeOpeningMetrics], [{}, {}]);
ok("the store closes for today and opens again on the standard hours; they are not saved and give no punctuality score");

// ===== Texts =====
const t = (key) => `[${key}]`;
assert.equal(orderText("rider.hidden.address", t), "[rider.hidden.address]");
assert.deepEqual([orderText("Güemes 1234", t), orderText(undefined, t)], ["Güemes 1234", ""]);
const [store] = STORES;
assert.equal(storeTagline(store, t), `[customer.storeTaglines.${store.id}]`);
assert.equal(storeTagline({ ...store, tagline: "Verdura de quinta" }, t), "Verdura de quinta");
// An own store that only wrote its category reads as the category, once: "Cafetería", not "Cafetería · Cafeteria".
const cafe = (tagline) => storeTagline({ id: "own-123456789abc", type: "coffee", tagline }, () => "Cafetería");
assert.deepEqual(["", "Cafeteria", "CAFETERÍA", "Café de especialidad"].map(cafe), ["Cafetería", "Cafetería", "Cafetería", "Café de especialidad"]);
ok("hidden data and the stores' lines come from the catalog; what a store writes is shown as written");

console.log(results.join("\n"));
console.log(`\n${results.length} checks passed`);
