// Bloque 7A + 7C + 7D check: rider device token, link, poll, rider-location. In-memory Supabase. Run from the project root.
import { register } from "node:module";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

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
// Shared fake: missing columns are named "table.column".
const missingColumns = {
  add: (column) => controls.missingColumns.add(`omnidrop_users.${column}`),
  delete: (column) => controls.missingColumns.delete(`omnidrop_users.${column}`),
};
const shared = await import(`${ROOT}app/api/orders/shared.ts`);
const link = await import(`${ROOT}app/api/rider-device/link/route.ts`);
const poll = await import(`${ROOT}app/api/rider-device/poll/route.ts`);
const location = await import(`${ROOT}app/api/rider-location/route.ts`);
const status = await import(`${ROOT}app/api/rider-device/status/route.ts`);

db.omnidrop_users.push(
  { pi_uid: "uid-admin", username: "founder", role: "admin", actor_id: null, verification_status: "pi_verified" },
  { pi_uid: "uid-rider", username: "rider1", role: "rider", actor_id: "rider-demo-001", verification_status: "pi_verified" },
  { pi_uid: "uid-rider-nolink", username: "rider0", role: "rider", actor_id: null, verification_status: "pi_verified" },
  { pi_uid: "uid-cust", username: "buyer", role: "customer", actor_id: null, verification_status: "pi_verified" },
  { pi_uid: "uid-cust2", username: "buyer2", role: "customer", actor_id: null, verification_status: "pi_verified" },
  { pi_uid: "uid-merch", username: "shop", role: "merchant", actor_id: "greenleaf", verification_status: "pi_verified" },
);
const exp = () => Math.floor(Date.now() / 1000) + 3600;
const session = (uid) => shared.signSession({ uid, username: uid, exp: exp() });
const call = async (fn, url, { method = "GET", headers = {}, body } = {}) => {
  const res = await fn(new Request(`https://omnidrop.example${url}`, {
    method, headers: { "content-type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined,
  }));
  return { status: res.status, body: await res.json() };
};
const bearer = (uid) => ({ authorization: `Bearer ${session(uid)}` });
const device = (token) => ({ [shared.RIDER_DEVICE_HEADER]: token });
const out = [];
const ok = (msg) => out.push(`ok  ${msg}`);

function order(id, { status = "ready", claimedBy = null, customerUid = "uid-cust", createdAt = 0 } = {}) {
  const payload = {
    id, storeId: "greenleaf", customer: "@buyer", customerPhone: "+54 223 555-0000", address: "Calle Falsa 123",
    total: 9.5, status, claimed: Boolean(claimedBy), claimedByRiderId: claimedBy ?? undefined, events: [],
  };
  db.omnidrop_orders.push({
    id, payload, status, customer_uid: customerUid, claimed_by_rider_id: claimedBy,
    address: payload.address, customer_phone: payload.customerPhone, total_pi: 9.5,
    created_at: new Date(Date.UTC(2026, 11, 3, 10, createdAt)).toISOString(), updated_at: new Date().toISOString(),
  });
}

// (a) tokens are not interchangeable
const devTok = shared.signRiderDevice({ kind: "rider_device", uid: "uid-rider", riderId: "rider-demo-001", did: "did-test" });
const sesTok = session("uid-rider");
assert.equal(shared.verifySession(devTok), null);
assert.equal(shared.verifyRiderDevice(sesTok), null);
assert.ok(shared.verifySession(sesTok));
assert.ok(shared.verifyRiderDevice(devTok));
ok("(a) device token fails verifySession; session token fails verifyRiderDevice; each passes its own check");
const expired = shared.signRiderDevice({ kind: "rider_device", uid: "uid-rider", riderId: "rider-demo-001", did: "d1", exp: 1 });
assert.equal(shared.verifyRiderDevice(expired), null);
const dated = shared.signRiderDevice({ kind: "rider_device", uid: "uid-rider", riderId: "rider-demo-001", did: "d1", exp: exp() });
assert.equal(shared.verifyRiderDevice(dated).did, "d1");
const noDid = shared.signRiderDevice({ kind: "rider_device", uid: "uid-rider", riderId: "rider-demo-001", exp: exp() });
assert.equal(shared.verifyRiderDevice(noDid), null);
assert.equal(shared.verifyRiderDevice(devTok).exp, undefined);
ok("(7C) token without exp accepted; past exp rejected; future exp accepted; 7A token without did rejected");
assert.equal(shared.verifyRiderDevice(devTok.slice(0, -2) + (devTok.endsWith("AA") ? "BB" : "AA")), null);
assert.equal(shared.verifyRiderDevice("x".repeat(2049)), null);
ok("(a) expired, tampered and oversized device tokens rejected");
let r = await call(poll.GET, "/api/rider-device/poll", { headers: { authorization: `Bearer ${devTok}` } });
assert.deepEqual([r.status, r.body.reason], [401, "invalid_device_token"]);
r = await call(poll.GET, "/api/rider-device/poll", { headers: device(sesTok) });
assert.deepEqual([r.status, r.body.reason], [401, "invalid_device_token"]);
ok("(a) poll with session as Bearer or session in device header -> 401 invalid_device_token");
r = await call(location.GET, "/api/rider-location", { headers: { authorization: `Bearer ${devTok}` } });
assert.equal(r.status, 401);
ok("(a) device token sent as a session Bearer -> 401 on rider-location GET");

// (b) link
r = await call(link.POST, "/api/rider-device/link", { method: "POST", headers: bearer("uid-rider"), body: { riderId: "rider-demo-999" } });
assert.equal(r.status, 200, JSON.stringify(r.body));
assert.equal(r.body.riderId, "rider-demo-001");
assert.equal(r.body.expiresAt, null);
const riderDevice = r.body.token;
const riderClaims = shared.verifyRiderDevice(riderDevice);
assert.equal(riderClaims.riderId, "rider-demo-001");
const riderRow = db.omnidrop_users.find((u) => u.pi_uid === "uid-rider");
assert.match(riderClaims.did, /^[0-9a-f-]{36}$/);
assert.equal(riderRow.rider_device_id, riderClaims.did);
assert.ok(riderRow.rider_device_linked_at);
ok("(b) rider links -> 200, own riderId (body riderId ignored), expiresAt null, did stored in rider_device_id");
r = await call(link.POST, "/api/rider-device/link", { method: "POST", headers: bearer("uid-cust") });
assert.deepEqual([r.status, r.body.reason], [403, "role_forbidden"]);
ok("(b) customer -> 403 role_forbidden");
r = await call(link.POST, "/api/rider-device/link", { method: "POST", headers: bearer("uid-rider-nolink") });
assert.deepEqual([r.status, r.body.reason], [403, "role_not_linked"]);
ok("(b) rider without actor_id -> 403 role_not_linked");
r = await call(link.POST, "/api/rider-device/link", { method: "POST", headers: bearer("uid-admin"), body: { riderId: "rider-demo-002" } });
assert.deepEqual([r.status, r.body.riderId], [200, "rider-demo-002"]);
const adminDevice = r.body.token;
r = await call(link.POST, "/api/rider-device/link", { method: "POST", headers: bearer("uid-admin"), body: { riderId: "bad id!" } });
assert.deepEqual([r.status, r.body.reason], [422, "invalid_rider"]);
ok("(b) admin links any rider -> 200; bad riderId -> 422 invalid_rider");
r = await call(link.POST, "/api/rider-device/link", { method: "POST" });
assert.equal(r.status, 401);
r = await call(link.POST, "/api/rider-device/link", { method: "POST", headers: device(riderDevice) });
assert.equal(r.status, 401);
ok("(b) no session / device token instead of session -> 401");

// (c) poll
order("OD-P1", { createdAt: 1 });
order("OD-P2", { createdAt: 2 });
order("OD-MINE", { claimedBy: "rider-demo-001", createdAt: 3 });
order("OD-OTHER", { claimedBy: "rider-demo-002", customerUid: "uid-cust2", createdAt: 4 });
order("OD-NEW", { status: "new", createdAt: 5 });
order("OD-DONE", { status: "delivered", claimedBy: "rider-demo-001", createdAt: 6 });
order("OD-COOKING", { status: "preparing", createdAt: 7 });
r = await call(poll.GET, "/api/rider-device/poll", { headers: device(riderDevice) });
assert.equal(r.status, 200, JSON.stringify(r.body));
assert.equal(r.body.riderId, "rider-demo-001");
assert.deepEqual(r.body.available.map((o) => o.id).sort(), ["OD-COOKING", "OD-P1", "OD-P2"]);
assert.ok(r.body.available.every((o) => Object.keys(o).sort().join() === "createdAt,id" && typeof o.createdAt === "number"));
assert.deepEqual(r.body.assigned, [{ id: "OD-MINE", status: "ready" }]);
const raw = JSON.stringify(r.body);
for (const pii of ["Calle Falsa", "555-0000", "@buyer", "9.5", "payload", "uid-cust"]) assert.ok(!raw.includes(pii), pii);
ok("(c) poll -> available: the ready ones and the one a store is preparing, not a new one (only id+createdAt ms), assigned [OD-MINE ready], no address/phone/customer/amount");
db.omnidrop_users.find((u) => u.pi_uid === "uid-rider").actor_id = "rider-demo-777";
r = await call(poll.GET, "/api/rider-device/poll", { headers: device(riderDevice) });
assert.deepEqual([r.status, r.body.reason], [403, "role_forbidden"]);
db.omnidrop_users.find((u) => u.pi_uid === "uid-rider").actor_id = "rider-demo-001";
db.omnidrop_users.find((u) => u.pi_uid === "uid-rider").verification_status = "suspended";
r = await call(poll.GET, "/api/rider-device/poll", { headers: device(riderDevice) });
assert.deepEqual([r.status, r.body.reason], [403, "suspended"]);
db.omnidrop_users.find((u) => u.pi_uid === "uid-rider").verification_status = "pi_verified";
ok("(c) device token stops working when the account is relinked to another rider (403) or suspended (403)");

// (d) rider-location POST
const pos = (riderId) => ({ riderId, latitude: -38.0, longitude: -57.55 });
r = await call(location.POST, "/api/rider-location", { method: "POST", headers: device(riderDevice), body: pos("rider-demo-001") });
assert.equal(r.status, 200, JSON.stringify(r.body));
assert.equal(db.omnidrop_rider_locations.find((l) => l.rider_id === "rider-demo-001").updated_by, "device:uid-rider");
ok("(d) device token, own rider -> 200, updated_by device:uid-rider");
r = await call(location.POST, "/api/rider-location", { method: "POST", headers: device(riderDevice), body: pos("rider-demo-002") });
assert.deepEqual([r.status, r.body.reason], [403, "rider_mismatch"]);
ok("(d) device token, other rider -> 403 rider_mismatch");
r = await call(location.POST, "/api/rider-location", { method: "POST", headers: device("garbage.token"), body: pos("rider-demo-001") });
assert.equal(r.status, 401);
ok("(d) invalid device token -> 401 (no fallback to session)");
r = await call(location.POST, "/api/rider-location", { method: "POST", headers: device(adminDevice), body: pos("rider-demo-002") });
assert.equal(r.status, 200);
ok("(d) admin-linked device token for rider-demo-002 -> 200");
r = await call(location.POST, "/api/rider-location", { method: "POST", headers: bearer("uid-admin"), body: pos("rider-demo-003") });
assert.equal(r.status, 200, JSON.stringify(r.body));
assert.equal(db.omnidrop_rider_locations.find((l) => l.rider_id === "rider-demo-003").updated_by, "pi:uid-admin");
ok("(d) admin Pi session writes any rider -> 200 (updated_by pi:uid-admin)");
r = await call(location.POST, "/api/rider-location", { method: "POST", headers: bearer("uid-rider"), body: pos("rider-demo-001") });
assert.equal(r.status, 200);
r = await call(location.POST, "/api/rider-location", { method: "POST", headers: bearer("uid-rider"), body: pos("rider-demo-002") });
assert.deepEqual([r.status, r.body.reason], [403, "rider_mismatch"]);
r = await call(location.POST, "/api/rider-location", { method: "POST", headers: bearer("uid-cust"), body: pos("rider-demo-002") });
assert.deepEqual([r.status, r.body.reason], [403, "role_forbidden"]);
ok("(d) rider Pi session own -> 200, other -> 403; customer POST -> 403 role_forbidden (unchanged)");

// (e) customer GET
const fresh = new Date().toISOString();
db.omnidrop_rider_locations.splice(0);
for (const id of ["rider-demo-001", "rider-demo-002", "rider-demo-003"]) {
  db.omnidrop_rider_locations.push({ rider_id: id, order_id: null, latitude: -38, longitude: -57.5, accuracy_m: 5, updated_at: fresh });
}
// The customer sees its rider only once the order is picked up (PIN checked): the way to the store stays private.
for (const id of ["OD-MINE", "OD-OTHER"]) { const o = db.omnidrop_orders.find((row) => row.id === id); o.picked_up = o.payload.pickedUp = true; }
r = await call(location.GET, "/api/rider-location", { headers: bearer("uid-cust") });
assert.equal(r.status, 200, JSON.stringify(r.body));
assert.deepEqual(r.body.locations.map((l) => l.riderId), ["rider-demo-001"]);
ok("(e) customer sees only rider-demo-001 (holder of its own ready order, picked up)");
r = await call(location.GET, "/api/rider-location", { headers: bearer("uid-cust2") });
assert.deepEqual(r.body.locations.map((l) => l.riderId), ["rider-demo-002"]);
db.omnidrop_orders.find((o) => o.id === "OD-OTHER").status = "delivered";
r = await call(location.GET, "/api/rider-location", { headers: bearer("uid-cust2") });
assert.deepEqual([r.status, r.body.locations], [200, []]);
ok("(e) other customer sees only its rider; after delivery -> empty list");
r = await call(location.GET, "/api/rider-location", { headers: bearer("uid-admin") });
assert.equal(r.body.locations.length, 3);
r = await call(location.GET, "/api/rider-location", { headers: bearer("uid-rider") });
assert.deepEqual(r.body.locations.map((l) => l.riderId), ["rider-demo-001"]);
r = await call(location.GET, "/api/rider-location", { headers: bearer("uid-merch") });
assert.deepEqual([r.status, r.body.reason], [403, "role_forbidden"]);
ok("(e) admin GET all 3; rider GET own; merchant GET -> 403 role_forbidden (unchanged)");

// (f) Bloque 7C: revocation, status, schema not updated
const fresh2 = () => new Date().toISOString();
db.omnidrop_rider_locations.splice(0);
// Bloque 7D: earlier polls stamped the heartbeat; start (f) without it.
db.omnidrop_users.find((u) => u.pi_uid === "uid-rider").rider_device_seen_at = null;
r = await call(status.GET, "/api/rider-device/status", { headers: bearer("uid-rider") });
// R8 added gpsFresh and shiftActive to the answer; Bloque 2a appAlive and shiftState.
assert.deepEqual(r.body, {
  ok: true, riderId: "rider-demo-001", linked: true, lastSeenAt: null, online: false, gpsFresh: false, shiftActive: false,
  appAlive: false, shiftState: "offline",
});
ok("(f) status before any phone position -> linked true, lastSeenAt null, online false");
r = await call(location.POST, "/api/rider-location", { method: "POST", headers: bearer("uid-rider"), body: pos("rider-demo-001") });
r = await call(status.GET, "/api/rider-device/status", { headers: bearer("uid-rider") });
assert.deepEqual([r.body.lastSeenAt, r.body.online], [null, false]);
ok("(f) position from a Pi session (not the phone) does not count as lastSeen");
r = await call(location.POST, "/api/rider-location", { method: "POST", headers: device(riderDevice), body: pos("rider-demo-001") });
assert.equal(r.status, 200);
// The fake stamps a fixed clock; the real table gets now() from the trigger.
db.omnidrop_rider_locations.find((l) => l.rider_id === "rider-demo-001").updated_at = fresh2();
r = await call(status.GET, "/api/rider-device/status", { headers: bearer("uid-rider") });
assert.equal(r.body.online, true);
assert.equal(r.body.gpsAt, r.body.lastSeenAt);
assert.ok(typeof r.body.lastSeenAt === "number" && Math.abs(Date.now() - r.body.lastSeenAt) < 5000);
ok("(f) after a device position -> online true, lastSeenAt ms");
// The stale GPS fix still belongs to this link.
riderRow.rider_device_linked_at = new Date(Date.now() - 180e3).toISOString();
db.omnidrop_rider_locations.find((l) => l.rider_id === "rider-demo-001").updated_at = new Date(Date.now() - 121e3).toISOString();
r = await call(status.GET, "/api/rider-device/status", { headers: bearer("uid-rider") });
assert.deepEqual([typeof r.body.lastSeenAt, r.body.online], ["number", false]);
ok("(f) device position older than 120 s -> online false");
r = await call(status.GET, "/api/rider-device/status", { headers: bearer("uid-admin") });
assert.deepEqual([r.status, r.body.reason], [422, "invalid_rider"]);
r = await call(status.GET, "/api/rider-device/status?riderId=rider-demo-002", { headers: bearer("uid-admin") });
assert.deepEqual([r.status, r.body.riderId, r.body.linked], [200, "rider-demo-002", true]);
r = await call(status.GET, "/api/rider-device/status", { headers: bearer("uid-cust") });
assert.deepEqual([r.status, r.body.reason], [403, "role_forbidden"]);
r = await call(status.GET, "/api/rider-device/status", { headers: bearer("uid-rider-nolink") });
assert.deepEqual([r.status, r.body.reason], [403, "role_not_linked"]);
r = await call(status.GET, "/api/rider-device/status", { headers: { authorization: `Bearer ${riderDevice}` } });
assert.equal(r.status, 401);
r = await call(status.GET, "/api/rider-device/status", { headers: device(riderDevice) });
assert.equal(r.status, 401);
ok("(f) status: admin needs ?riderId (422) then 200; customer 403; unlinked rider 403; device token as session -> 401");
r = await call(link.POST, "/api/rider-device/link", { method: "POST", headers: { authorization: `Bearer ${riderDevice}` } });
assert.equal(r.status, 401);
ok("(f) device token never passes as a session (link with it as Bearer -> 401)");

db.omnidrop_users.find((u) => u.pi_uid === "uid-rider").rider_device_seen_at = null;
r = await call(link.POST, "/api/rider-device/link", { method: "POST", headers: bearer("uid-rider") });
assert.equal(r.status, 200);
const riderDevice2 = r.body.token;
assert.notEqual(shared.verifyRiderDevice(riderDevice2).did, riderClaims.did);
r = await call(poll.GET, "/api/rider-device/poll", { headers: device(riderDevice) });
assert.deepEqual([r.status, r.body.reason], [401, "device_revoked"]);
r = await call(location.POST, "/api/rider-location", { method: "POST", headers: device(riderDevice), body: pos("rider-demo-001") });
assert.deepEqual([r.status, r.body.reason], [401, "device_revoked"]);
r = await call(poll.GET, "/api/rider-device/poll", { headers: device(riderDevice2) });
assert.equal(r.status, 200);
ok("(f) re-link -> old token 401 device_revoked (poll + location), new token 200");
db.omnidrop_users.find((u) => u.pi_uid === "uid-rider").verification_status = "suspended";
r = await call(poll.GET, "/api/rider-device/poll", { headers: device(riderDevice2) });
assert.deepEqual([r.status, r.body.reason], [403, "suspended"]);
r = await call(link.POST, "/api/rider-device/link", { method: "POST", headers: bearer("uid-rider") });
assert.deepEqual([r.status, r.body.reason], [403, "suspended"]);
db.omnidrop_users.find((u) => u.pi_uid === "uid-rider").verification_status = "pi_verified";
ok("(f) suspended -> current token 403 suspended; link 403");

missingColumns.add("rider_device_id");
r = await call(poll.GET, "/api/rider-device/poll", { headers: device(riderDevice2) });
assert.deepEqual([r.status, r.body.reason], [503, "schema_update_required"]);
r = await call(link.POST, "/api/rider-device/link", { method: "POST", headers: bearer("uid-rider") });
assert.deepEqual([r.status, r.body.reason], [503, "schema_update_required"]);
r = await call(status.GET, "/api/rider-device/status", { headers: bearer("uid-rider") });
assert.deepEqual([r.status, r.body.linked, r.body.schemaUpdateRequired], [200, false, true]);
r = await call(location.GET, "/api/rider-location", { headers: bearer("uid-admin") });
assert.equal(r.status, 200);
missingColumns.delete("rider_device_id");
ok("(f) SQL not run: poll/link 503 schema_update_required; status linked false + schemaUpdateRequired; session routes unaffected");

// (g) Bloque 7D: shift reported by Pi Browser, heartbeat, poll shift
const userRow = (uid) => db.omnidrop_users.find((u) => u.pi_uid === uid);
const shiftOf = async (tok) => (await call(poll.GET, "/api/rider-device/poll", { headers: device(tok) })).body.shift;
const setShift = (uid, body) => call(status.POST, "/api/rider-device/status", { method: "POST", headers: bearer(uid), body });
assert.deepEqual(await shiftOf(riderDevice2), { active: false, pausedUntil: null });
ok("(g) no shift reported yet -> poll shift { active false, pausedUntil null }");
r = await setShift("uid-rider", { online: true, pausedUntil: null, riderId: "rider-demo-999" });
assert.equal(r.status, 200, JSON.stringify(r.body));
assert.equal(userRow("uid-rider").rider_shift.online, true);
assert.equal(userRow("uid-rider").rider_shift.riderId, "rider-demo-001");
assert.deepEqual(await shiftOf(riderDevice2), { active: true, pausedUntil: null });
ok("(g) rider reports shift on -> stored on its own row (body riderId ignored); poll active true");
const later = Date.now() + 10 * 60e3;
await setShift("uid-rider", { online: true, pausedUntil: later });
assert.deepEqual(await shiftOf(riderDevice2), { active: false, pausedUntil: later });
await setShift("uid-rider", { online: true, pausedUntil: Date.now() - 1000 });
assert.deepEqual(await shiftOf(riderDevice2), { active: true, pausedUntil: null });
ok("(g) pause in the future -> active false + pausedUntil; pause already over -> active true");
await setShift("uid-rider", { online: false, pausedUntil: later });
assert.deepEqual(await shiftOf(riderDevice2), { active: false, pausedUntil: null });
assert.equal(userRow("uid-rider").rider_shift.pausedUntil, null);
ok("(g) shift ended -> active false (pausedUntil dropped)");
r = await setShift("uid-rider", { pausedUntil: null });
assert.deepEqual([r.status, r.body.reason], [422, "invalid_body"]);
r = await setShift("uid-cust", { online: true });
assert.deepEqual([r.status, r.body.reason], [403, "role_forbidden"]);
r = await setShift("uid-rider-nolink", { online: true });
assert.deepEqual([r.status, r.body.reason], [403, "role_not_linked"]);
r = await setShift("uid-admin", { online: true });
assert.deepEqual([r.status, r.body.reason], [422, "invalid_rider"]);
r = await call(status.POST, "/api/rider-device/status", { method: "POST", headers: device(riderDevice2), body: { online: true } });
assert.equal(r.status, 401);
r = await call(status.POST, "/api/rider-device/status", { method: "POST", body: { online: true } });
assert.equal(r.status, 401);
ok("(g) shift POST: no online -> 422; customer 403; unlinked rider 403; admin without riderId 422; device token or no session -> 401");
r = await setShift("uid-admin", { online: true, riderId: "rider-demo-002" });
assert.equal(r.status, 200);
assert.deepEqual(await shiftOf(adminDevice), { active: true, pausedUntil: null });
assert.deepEqual(await shiftOf(riderDevice2), { active: false, pausedUntil: null });
ok("(g) admin shift on for rider-demo-002 -> its own phone active; the rider's phone unaffected");

db.omnidrop_rider_locations.splice(0);
userRow("uid-rider").rider_device_seen_at = null;
r = await call(status.GET, "/api/rider-device/status", { headers: bearer("uid-rider") });
assert.deepEqual([r.body.lastSeenAt, r.body.online], [null, false]);
await call(poll.GET, "/api/rider-device/poll", { headers: device(riderDevice2) });
assert.ok(userRow("uid-rider").rider_device_seen_at);
r = await call(status.GET, "/api/rider-device/status", { headers: bearer("uid-rider") });
assert.equal(r.body.online, true);
ok("(g) heartbeat: a poll with no GPS stamps rider_device_seen_at -> status online true (Iniciar turno gate)");
userRow("uid-rider").rider_device_seen_at = new Date(Date.now() - 121e3).toISOString();
r = await call(status.GET, "/api/rider-device/status", { headers: bearer("uid-rider") });
assert.equal(r.body.online, false);
ok("(g) heartbeat older than 120 s -> online false");
r = await call(poll.GET, "/api/rider-device/poll", { headers: device(riderDevice) });
assert.deepEqual([r.status, r.body.reason], [401, "device_revoked"]);
ok("(g) replaced credential still 401 device_revoked (the app shows the exact reason)");

missingColumns.add("rider_shift");
r = await call(poll.GET, "/api/rider-device/poll", { headers: device(riderDevice2) });
assert.deepEqual([r.status, r.body.reason], [503, "schema_update_required"]);
r = await setShift("uid-rider", { online: true });
assert.deepEqual([r.status, r.body.reason], [503, "schema_update_required"]);
missingColumns.delete("rider_shift");
missingColumns.add("rider_device_seen_at");
r = await call(poll.GET, "/api/rider-device/poll", { headers: device(riderDevice2) });
assert.equal(r.status, 200);
r = await call(status.GET, "/api/rider-device/status", { headers: bearer("uid-rider") });
assert.deepEqual([r.status, r.body.schemaUpdateRequired], [200, true]);
missingColumns.delete("rider_device_seen_at");
ok("(g) 7D SQL not run: poll + shift POST 503 schema_update_required; heartbeat failure never blocks poll; status flags it");

// (h) Bloque 2a: the phone is the only writer, old readings, order tag, source
const rows = () => db.omnidrop_rider_locations;
const row001 = () => rows().find((l) => l.rider_id === "rider-demo-001");
const place = (riderId, by) => {
  rows().splice(0);
  rows().push({ rider_id: riderId, order_id: null, latitude: -38.1, longitude: -57.6, accuracy_m: 5, updated_at: fresh2(), updated_by: by });
};
place("rider-demo-001", "device:uid-rider");
userRow("uid-rider").rider_device_seen_at = fresh2();
r = await call(location.POST, "/api/rider-location", { method: "POST", headers: bearer("uid-rider"), body: pos("rider-demo-001") });
assert.deepEqual([r.status, r.body.ok, r.body.ignored], [200, true, "device_is_source"]);
assert.deepEqual([row001().latitude, row001().updated_by], [-38.1, "device:uid-rider"]);
ok("(h) phone signalling (heartbeat < 120 s): Pi Browser write -> 200 ignored device_is_source, row untouched");
r = await call(location.POST, "/api/rider-location", { method: "POST", headers: bearer("uid-admin"), body: pos("rider-demo-001") });
assert.deepEqual([r.status, r.body.ignored, row001().updated_by], [200, "device_is_source", "device:uid-rider"]);
ok("(h) admin console writing for that rider -> also ignored (one writer per rider)");
userRow("uid-rider").rider_device_seen_at = new Date(Date.now() - 121e3).toISOString();
r = await call(location.POST, "/api/rider-location", { method: "POST", headers: bearer("uid-rider"), body: pos("rider-demo-001") });
assert.deepEqual([r.status, r.body.ignored, row001().updated_by], [200, undefined, "pi:uid-rider"]);
ok("(h) phone silent for more than 120 s -> the Pi Browser write is stored (fallback)");
r = await call(location.POST, "/api/rider-location", { method: "POST", headers: bearer("uid-admin"), body: pos("rider-demo-009") });
assert.deepEqual([r.status, r.body.ignored], [200, undefined]);
ok("(h) demo rider without a Pi account -> admin write stored, as before");

userRow("uid-rider").rider_device_seen_at = fresh2();
place("rider-demo-001", "device:uid-rider");
r = await call(location.POST, "/api/rider-location", { method: "POST", headers: device(riderDevice2), body: { ...pos("rider-demo-001"), fixAgeMs: 25_000 } });
assert.deepEqual([r.status, r.body.ignored, row001().latitude], [200, "stale_fix", -38.1]);
ok("(h) phone reading 25 s old (fixAgeMs) -> 200 ignored stale_fix, never stored as fresh");
r = await call(location.POST, "/api/rider-location", { method: "POST", headers: device(riderDevice2), body: { ...pos("rider-demo-001"), fixAgeMs: 3_000 } });
assert.deepEqual([r.status, r.body.ignored, row001().latitude], [200, undefined, -38.0]);
place("rider-demo-001", "device:uid-rider");
r = await call(location.POST, "/api/rider-location", { method: "POST", headers: device(riderDevice2), body: pos("rider-demo-001") });
assert.deepEqual([r.status, row001().latitude], [200, -38.0]);
ok("(h) reading 3 s old -> stored; no fixAgeMs at all (APK v1.1) -> stored as before");

const open001 = db.omnidrop_orders.filter((o) => o.claimed_by_rider_id === "rider-demo-001" && o.status === "ready");
for (const o of open001) o.status = "delivered";
order("OD-B2A", { claimedBy: "rider-demo-001" });
r = await call(location.POST, "/api/rider-location", { method: "POST", headers: device(riderDevice2), body: pos("rider-demo-001") });
assert.deepEqual([r.status, row001().order_id], [200, "OD-B2A"]);
ok("(h) phone sends no orderId -> tagged with the rider's open order (no longer cleared)");
r = await call(location.POST, "/api/rider-location", { method: "POST", headers: device(riderDevice2), body: { ...pos("rider-demo-001"), orderId: "OD-404" } });
assert.equal(row001().order_id, null);
ok("(h) phone sends an order that is not its own open one -> saved without order (R7 unchanged)");
db.omnidrop_orders.find((o) => o.id === "OD-B2A").status = "delivered";
r = await call(location.POST, "/api/rider-location", { method: "POST", headers: device(riderDevice2), body: pos("rider-demo-001") });
assert.equal(row001().order_id, null);
ok("(h) no open order -> no tag (a delivered order never stays as the tag)");
for (const o of open001) o.status = "ready";

rows().push({ rider_id: "rider-demo-002", order_id: null, latitude: -38, longitude: -57.5, accuracy_m: 5, updated_at: fresh2(), updated_by: "pi:uid-admin" });
rows().push({ rider_id: "rider-demo-003", order_id: null, latitude: -38, longitude: -57.5, accuracy_m: 5, updated_at: fresh2(), updated_by: "demo_sync" });
r = await call(location.GET, "/api/rider-location", { headers: bearer("uid-admin") });
const sources = Object.fromEntries(r.body.locations.map((l) => [l.riderId, l.source]));
assert.deepEqual(sources, { "rider-demo-001": "device", "rider-demo-002": "pi", "rider-demo-003": "demo" });
assert.ok(typeof r.body.serverTime === "number" && Math.abs(Date.now() - r.body.serverTime) < 5000);
assert.equal(JSON.stringify(r.body).includes("uid-"), false);
ok("(h) GET: source device / pi / demo and serverTime; no account id ever leaves");

userRow("uid-rider").rider_device_seen_at = fresh2();
rows().splice(0);
r = await call(status.GET, "/api/rider-device/status", { headers: bearer("uid-rider") });
assert.equal(r.body.gpsAt, undefined);
assert.deepEqual([r.body.appAlive, r.body.gpsFresh], [true, false]);
userRow("uid-rider").rider_device_seen_at = new Date(Date.now() - 121e3).toISOString();
r = await call(status.GET, "/api/rider-device/status", { headers: bearer("uid-rider") });
assert.equal(r.body.appAlive, false);
ok("(h) status appAlive follows the heartbeat only (true without any GPS; false after 120 s)");

const { riderApkAction, riderApkLabel } = await import("../../lib/i18n/rider-apk.ts");
assert.equal(riderApkAction(null), "download");
assert.equal(riderApkAction({ linked: false, versionCode: 5 }), "download");
assert.equal(riderApkAction({ linked: true, lastSeenAt: null, versionCode: 18 }), "current");
assert.equal(riderApkAction({ linked: true, lastSeenAt: null, versionCode: 17 }), "update");
ok("Off shift: APK status uses the linked version even without a live heartbeat");
assert.equal(riderApkAction({ linked: true, lastSeenAt: null }), "download");
assert.equal(riderApkAction({ linked: true, lastSeenAt: 1 }), "update");
const { translate } = await import("../../lib/i18n/resolve.ts");
for (const [locale, action, label] of [["es", "update", "Actualizar app"], ["en", "current", "App up to date"]]) {
  const { default: texts } = await import(`../../lib/i18n/locales/${locale}.ts`);
  assert.equal(riderApkLabel((key) => translate(texts, texts, key), action, false), `${label} · OmniRider`);
}
for (const [code, version] of [[5, "1.2.2"], [6, "1.2.3"], [7, "1.2.4"], [8, "1.2.5"], [9, "1.3.0"], [10, "1.3.1"], [11, "1.4.0"], [12, "1.4.1"], [14, "1.5.0"], [15, "1.5.1"], [16, "1.5.2"], [17, "1.5.3"], [18, "1.5.4"]]) {
  r = await call(poll.GET, "/api/rider-device/poll?versionCode=" + code + "&versionName=" + version, { headers: device(riderDevice2) });
  assert.equal(r.status, 200);
  r = await call(status.GET, "/api/rider-device/status", { headers: bearer("uid-rider") });
  assert.equal(r.body.versionCode, code);
  assert.equal(r.body.versionName, version);
  assert.equal(riderApkAction(r.body), code < 18 ? "update" : "current");
}
riderRow.rider_device_id = "replacement";
r = await call(status.GET, "/api/rider-device/status", { headers: bearer("uid-rider") });
assert.equal(r.body.versionCode, undefined);
ok("APK download, legacy update, current/future versions and link isolation");

console.log(out.join("\n"));
console.log(`\n${out.length} checks passed`);
