import assert from "node:assert/strict";
import { deliveredBy, riderEarnings } from "../../lib/omnidrop/rider-earnings.ts";

const hour = 3600000;
const monday = new Date(2026, 11, 21).getTime();
const now = monday + 2 * hour;
const base = { status: "delivered", claimed: true, riderId: "one", riderFeePi: 0.5 };
assert.equal(deliveredBy(base, "two"), false);
assert.equal(deliveredBy({ ...base, claimedByRiderId: "two" }, "one"), false);
assert.equal(deliveredBy({ ...base, riderId: undefined, claimedByRiderId: "one" }, "one"), true);
assert.equal(deliveredBy({ ...base, riderId: undefined }, "one"), false);
assert.equal(deliveredBy({ ...base, status: "ready" }, "one"), false);
const old = [
  { ...base, id: "OD-3433448530", deliveredAt: monday - 1 },
  { ...base, id: "archive", events: [{ status: "delivered", timestamp: "2026-09-01T12:00:00Z" }] },
];
const fee = order => order.riderFeePi;
const before = riderEarnings(old, fee, [], "one", now);
assert.equal(before.activity.length, 2);
assert.equal(before.current.count, 0);
assert.equal(before.closedWeeks.length, 2);
assert.equal(before.perHour, null);
const sessions = [
  { riderId: "one", startedAt: monday - hour, endedAt: monday + hour },
  { riderId: "one", startedAt: monday + hour / 2, endedAt: now + hour },
  { riderId: "two", startedAt: monday, endedAt: now },
];
const result = riderEarnings([...old, { ...base, id: "current", deliveredAt: monday, riderPerformanceBonusPi: 0.25 },
  { ...base, id: "unknown", createdAt: monday }], fee, sessions, "one", now);
assert.equal(result.activity[0].order.id, "current");
assert.equal(result.activity.at(-1).at, null);
assert.equal(result.current.count, 1);
assert.equal(result.current.earnings, 0.75);
assert.equal(result.closedWeeks[0].earnings, 0.5);
assert.equal(result.weekHours, 2);
assert.equal(result.perHour, 0.375);
assert.equal(riderEarnings(old, fee, sessions.slice(2), "one", now).weekHours, 0);
assert.equal(riderEarnings(old, fee, [...sessions, { startedAt: monday, endedAt: now }], "one", now).perHour, null);
console.log("18 checks passed");
