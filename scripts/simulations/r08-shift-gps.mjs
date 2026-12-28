// R8 check (+ F6.2: a booked shift ends at its end time unless an order is open):
// the shift expires after 8 h (the longest one) without a report from Pi Browser,
// "app activa" needs a recent phone GPS while on shift (2 min of grace), and
// an admin reads the asked rider's account (demo riders: the admin's own).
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
const poll = await import(`${ROOT}app/api/rider-device/poll/route.ts`);
const status = await import(`${ROOT}app/api/rider-device/status/route.ts`);

const user = (pi_uid, username, role, actor_id, did) => ({
  pi_uid, username, role, actor_id, verification_status: "pi_verified", rider_device_id: did, rider_device_seen_at: null, rider_shift: null,
});
db.omnidrop_users.push(
  user("uid-r1", "rider1", "rider", "rider-demo-001", "dev-r1"),
  user("uid-admin", "founder", "admin", null, "dev-admin"),
);
const account = (uid) => db.omnidrop_users.find((item) => item.pi_uid === uid);
const bearer = (uid) => ({
  authorization: `Bearer ${shared.signSession({ uid, username: account(uid).username, exp: Math.floor(Date.now() / 1000) + 3600 })}`,
});
const deviceToken = shared.signRiderDevice({ kind: "rider_device", uid: "uid-r1", riderId: "rider-demo-001", did: "dev-r1" });
async function call(handler, path, headers, body) {
  const response = await handler(
    new Request(`https://omnidrop.example${path}`, {
      method: body ? "POST" : "GET",
      headers: { "content-type": "application/json", ...headers },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
  );
  return { status: response.status, body: await response.json() };
}
const iso = (ms) => new Date(ms).toISOString();
const MIN = 60_000;
const HOUR = 60 * MIN;
const shift = (uid, ago, extra = {}) => {
  account(uid).rider_shift = { online: true, pausedUntil: null, riderId: "rider-demo-001", updatedAt: Date.now() - ago, ...extra };
};
const beat = (uid, ago = 0) => {
  account(uid).rider_device_seen_at = iso(Date.now() - ago);
};
const gps = (riderId, by, ago = 0) => {
  db.omnidrop_rider_locations.splice(0);
  db.omnidrop_rider_locations.push({ rider_id: riderId, order_id: null, latitude: -38, longitude: -57.5, updated_at: iso(Date.now() - ago), updated_by: by });
};
const pollShift = async () => {
  const r = await call(poll.GET, "/api/rider-device/poll", { [shared.RIDER_DEVICE_HEADER]: deviceToken });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.shift.active;
};
const riderStatus = async () => (await call(status.GET, "/api/rider-device/status", bearer("uid-r1"))).body;
const results = [];
const ok = (label) => results.push(`ok  ${label}`);

// ----- M8a: the shift expires -----
shift("uid-r1", 8 * HOUR + MIN);
assert.equal(await pollShift(), false);
ok("M8 shift reported over 8 h ago and never ended -> the phone gets 'off shift' (GPS and alerts stop)");
shift("uid-r1", 8 * HOUR - MIN);
assert.equal(await pollShift(), true);
ok("shift reported less than 8 h ago -> still active");
shift("uid-r1", 13 * HOUR);
let r = await call(status.POST, "/api/rider-device/status", bearer("uid-r1"), { online: true });
assert.equal(r.status, 200, JSON.stringify(r.body));
assert.equal(await pollShift(), true);
ok("Pi Browser reports the shift again (opening it) -> renewed, active");
shift("uid-r1", 0, { online: false });
assert.equal(await pollShift(), false);
ok("shift ended in Pi Browser -> off (unchanged)");
account("uid-r1").rider_shift = { online: true, pausedUntil: null };
assert.equal(await pollShift(), false);
ok("shift without a report time (malformed) -> not active");

// ----- M8b: "app activa" -----
db.omnidrop_rider_locations.splice(0);
account("uid-r1").rider_shift = null;
beat("uid-r1");
let s = await riderStatus();
assert.deepEqual([s.online, s.shiftActive, s.gpsFresh], [true, false, false]);
ok("off shift: the heartbeat alone -> app activa (so 'Iniciar turno' still works before GPS)");
shift("uid-r1", 10 * MIN);
s = await riderStatus();
assert.deepEqual([s.online, s.shiftActive, s.gpsFresh], [false, true, false]);
ok("M8 on shift 10 min, heartbeat but no phone GPS -> NOT app activa");
shift("uid-r1", 1 * MIN);
s = await riderStatus();
assert.deepEqual([s.online, s.gpsFresh], [true, false]);
ok("on shift for 1 min (grace of 2 min) without GPS yet -> app activa");
shift("uid-r1", 10 * MIN);
gps("rider-demo-001", "device:uid-r1", 20_000);
s = await riderStatus();
assert.deepEqual([s.online, s.gpsFresh], [true, true]);
ok("on shift with a phone position 20 s ago -> app activa, gpsFresh");
gps("rider-demo-001", "pi:uid-r1", 20_000);
s = await riderStatus();
assert.deepEqual([s.online, s.gpsFresh], [false, false]);
ok("on shift, the only recent position came from Pi Browser (not the phone) -> NOT app activa");
gps("rider-demo-001", "device:uid-r1", 5 * MIN);
s = await riderStatus();
assert.deepEqual([s.online, s.gpsFresh], [false, false]);
ok("on shift, last phone position 5 min ago -> NOT app activa");
shift("uid-r1", 10 * MIN, { pausedUntil: Date.now() + 10 * MIN });
s = await riderStatus();
assert.deepEqual([s.online, s.shiftActive], [true, false]);
ok("paused shift (GPS off on purpose) -> the heartbeat is enough");
shift("uid-r1", 13 * HOUR);
s = await riderStatus();
assert.deepEqual([s.online, s.shiftActive], [true, false]);
ok("expired shift -> shiftActive false, heartbeat is enough");
beat("uid-r1", 5 * MIN);
account("uid-r1").rider_shift = null;
db.omnidrop_rider_locations.splice(0);
s = await riderStatus();
assert.equal(s.online, false);
ok("no heartbeat for 5 min -> not app activa (unchanged)");

// ----- Bloque 2a: appAlive and the derived shift state -----
db.omnidrop_rider_locations.splice(0);
beat("uid-r1");
account("uid-r1").rider_shift = null;
s = await riderStatus();
assert.deepEqual([s.shiftState, s.appAlive, s.online], ["offline", true, true]);
ok("2a off shift, phone signalling -> shiftState offline, appAlive");
shift("uid-r1", 1 * MIN);
s = await riderStatus();
assert.equal(s.shiftState, "starting");
ok("2a on shift for 1 min, no phone GPS yet -> starting");
shift("uid-r1", 10 * MIN);
s = await riderStatus();
assert.deepEqual([s.shiftState, s.appAlive, s.online], ["degraded", true, false]);
ok("2a on shift, app answering but no recent GPS -> degraded, appAlive true, online still false (start gate unchanged)");
gps("rider-demo-001", "device:uid-r1", 20_000);
s = await riderStatus();
assert.deepEqual([s.shiftState, s.online], ["available", true]);
ok("2a on shift with recent phone GPS and no order -> available");
db.omnidrop_orders.push({ id: "OD-R8", status: "ready", claimed_by_rider_id: "rider-demo-001", payload: {} });
s = await riderStatus();
assert.equal(s.shiftState, "on_delivery");
db.omnidrop_orders.find((o) => o.id === "OD-R8").status = "delivered";
s = await riderStatus();
assert.equal(s.shiftState, "available");
ok("2a holding an open order -> on_delivery; once delivered -> available");
shift("uid-r1", 10 * MIN, { pausedUntil: Date.now() + 10 * MIN });
s = await riderStatus();
assert.equal(s.shiftState, "paused");
ok("2a paused shift -> paused");
beat("uid-r1", 5 * MIN);
shift("uid-r1", 10 * MIN);
db.omnidrop_rider_locations.splice(0);
s = await riderStatus();
assert.deepEqual([s.shiftState, s.appAlive], ["degraded", false]);
ok("2a on shift, app silent for 5 min -> degraded, appAlive false ('Abrí la app')");
account("uid-r1").rider_shift = null;

// ----- menor: admin reads the asked rider -----
beat("uid-r1");
account("uid-admin").rider_device_id = null;
const adminStatus = async (riderId) =>
  (await call(status.GET, `/api/rider-device/status?riderId=${riderId}`, bearer("uid-admin"))).body;
s = await adminStatus("rider-demo-001");
assert.deepEqual([s.linked, s.online], [true, true]);
ok("admin (no phone of its own) asks about rider-demo-001 -> that rider's phone: linked, active");
account("uid-r1").rider_device_id = null;
account("uid-admin").rider_device_id = "dev-admin";
s = await adminStatus("rider-demo-001");
assert.equal(s.linked, false);
ok("rider-demo-001 has no phone, the admin has one -> 'not linked' (never the admin's phone)");
beat("uid-admin");
s = await adminStatus("rider-demo-009");
assert.deepEqual([s.linked, s.online], [true, true]);
ok("demo rider without a Pi account -> the admin's own phone, as before (founder decision)");
account("uid-r1").rider_shift = null;
r = await call(status.POST, "/api/rider-device/status", bearer("uid-admin"), { riderId: "rider-demo-001", online: true });
assert.equal(r.status, 200, JSON.stringify(r.body));
assert.equal(account("uid-r1").rider_shift, null);
assert.equal(account("uid-admin").rider_shift.online, true);
ok("admin starts a shift in the rider console -> saved on the admin's account, the real rider's shift untouched");

// ----- F6.2: the booked shift ends at its end time (endsAt) -----
db.omnidrop_orders.splice(0);
account("uid-r1").rider_device_id = "dev-r1";
db.omnidrop_orders.push({ id: "OD-F62", status: "ready", claimed_by_rider_id: null, created_at: iso(Date.now()), payload: {} });
const pollBody = async () => (await call(poll.GET, "/api/rider-device/poll", { [shared.RIDER_DEVICE_HEADER]: deviceToken })).body;
shift("uid-r1", 0);
let p = await pollBody();
assert.deepEqual([p.shift.active, p.available.length], [true, 1]);
ok("F6.2 shift stored without endsAt (old report) -> active and offered orders, as before");
const until = Date.now() + 30 * MIN;
const reportBreak = async extra => {
  await call(status.POST, "/api/rider-device/status", bearer("uid-r1"), { online: true, endsAt: until, ...extra });
  return pollBody();
};
p = await reportBreak({ pausePending: true });
assert.deepEqual([p.shift.active, p.available.length], [true, 0]);
ok("Pending break keeps GPS but suppresses offers");
p = await reportBreak({ pausedUntil: until });
assert.deepEqual([p.shift.active, p.shift.pausedUntil, p.available.length], [false, until, 0]);
assert.equal(account("uid-r1").rider_shift.online, true);
assert.equal(shared.shiftActive(account("uid-r1").rider_shift, until).active, false);
ok("Pause through closing never restarts GPS in the grace period");
p = await reportBreak({ pausedUntil: null });
assert.deepEqual([p.shift.active, p.available.length], [true, 1]);
ok("Resuming restores GPS and offers before closing");
shift("uid-r1", 0, { endsAt: Date.now() + 30 * MIN });
p = await pollBody();
assert.deepEqual([p.shift.active, p.available.length], [true, 1]);
ok("F6.2 30 min left -> active, orders offered");
shift("uid-r1", 0, { endsAt: Date.now() + 4 * MIN });
p = await pollBody();
assert.deepEqual([p.shift.active, p.available.length], [true, 0]);
ok("F6.2 last 5 min -> still active (GPS on) but no orders offered (the phone never rings)");
shift("uid-r1", 0, { endsAt: Date.now() - 1 * MIN });
assert.equal(await pollShift(), true);
ok("F6.2 1 min after the end -> still active (2 min grace for the phone clock)");
shift("uid-r1", 0, { endsAt: Date.now() - 3 * MIN });
p = await pollBody();
assert.deepEqual([p.shift.active, p.available.length], [false, 0]);
assert.equal((await riderStatus()).shiftActive, false);
ok("F6.2 3 min after the end, no open order -> off for the phone and R8, even with Pi Browser closed");
db.omnidrop_orders.push({ id: "OD-F62B", status: "ready", claimed_by_rider_id: "rider-demo-001", created_at: iso(Date.now()), payload: {} });
assert.equal(await pollShift(), true);
assert.equal((await riderStatus()).shiftActive, true);
ok("F6.2 ended but holding an open order -> stays active until delivery (Finalizando al entregar)");
db.omnidrop_orders.find((o) => o.id === "OD-F62B").status = "delivered";
assert.equal(await pollShift(), false);
ok("F6.2 the last order delivered -> off");
const savedEnd = async (body) => {
  await call(status.POST, "/api/rider-device/status", bearer("uid-r1"), body);
  const { endsAt } = account("uid-r1").rider_shift;
  return endsAt === null ? null : Math.round((endsAt - Date.now()) / MIN);
};
assert.equal(await savedEnd({ online: true, endsAt: Date.now() + 3 * HOUR }), 180);
assert.equal(await savedEnd({ online: true, endsAt: Date.now() + 48 * HOUR }), 480);
assert.equal(await savedEnd({ online: true }), 480);
assert.equal(await savedEnd({ online: false, endsAt: Date.now() + HOUR }), null);
ok("8 h at most: a later end, or none, is saved as 8 h from the report; off shift there is no end");
account("uid-r1").rider_shift = null;
db.omnidrop_orders.splice(0);

const grid = await import(`${ROOT}lib/omnidrop/data.ts`);
const bands = grid.SHIFT_BANDS;
assert.deepEqual(bands.map(b => grid.formatShiftRange(b.startTime, b.durationHours)),
  ["08:00 – 12:30", "12:00 – 16:30", "16:00 – 20:30", "20:00 – 00:30"]);
for (const { dayOfWeek } of grid.SHIFT_WEEK_DAYS) {
  for (const band of bands) {
    assert.equal(band.durationHours, 4.5);
    assert.ok(grid.RIDER_ZONES.some(z => grid.getBaseShiftCapacity(dayOfWeek, band.id, z.id) > 0));
  }
}
ok("All seven days have four 270-minute bands with coverage through 00:30");

const noon = { dayOfWeek: 1, band: "midday", zone: "centro" };
const afternoon = { ...noon, band: "afternoon" };
const night = { ...noon, band: "night" };
assert.ok(grid.hasBandBooking([noon], 1, "midday"));
assert.ok(!grid.hasBandBooking([noon], 2, "midday"));
assert.ok(!grid.hasBandBooking([noon], 1, "afternoon"));
assert.equal(grid.bookedShiftEnd([afternoon, noon], noon, 12 * HOUR), 20.5 * HOUR);
assert.equal(grid.bookedShiftEnd([night, noon], noon, 12 * HOUR), 16.5 * HOUR);
assert.equal(grid.bookedShiftEnd([afternoon, night], afternoon, 16 * HOUR), 24.5 * HOUR);
assert.equal(grid.bookedShiftEnd([noon, { ...afternoon, dayOfWeek: 2 }], noon, 12 * HOUR), 16.5 * HOUR);
ok("Duplicate day/band blocked across zones, consecutive bookings share the handoff, gaps end the shift");

console.log(results.join("\n"));
console.log(`\n${results.length} checks passed`);
