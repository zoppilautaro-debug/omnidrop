// F6.2 check: the end of a shift, one rule for the screen and the
// server. More than 5 min left: open; 5 min or less: last call (no new
// orders, no horn); at the end: ended. No end (an old report): always open.
// Pure function, no network. Run from the project root:
// node --no-warnings --experimental-strip-types scripts/simulations/f62-shift-end.mjs
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const ROOT = pathToFileURL(`${process.cwd()}/`).href;
const f = await import(`${ROOT}lib/omnidrop/shift-end.ts`);
const results = [];
const ok = (label) => results.push(`ok  ${label}`);
const MIN = 60_000;
const end = Date.UTC(2026, 11, 3, 22, 0, 0);

assert.equal(f.SHIFT_LAST_CALL_MS, 5 * MIN);
assert.equal(f.shiftEndPhase(end, end - 60 * MIN), "open");
assert.equal(f.shiftEndPhase(end, end - 5 * MIN - 1), "open");
ok("more than 5 min left -> open (orders and horn as usual)");
assert.equal(f.shiftEndPhase(end, end - 5 * MIN), "last_call");
assert.equal(f.shiftEndPhase(end, end - 1), "last_call");
ok("5 min or less left -> last call (no new orders, no horn)");
assert.equal(f.shiftEndPhase(end, end), "ended");
assert.equal(f.shiftEndPhase(end, end + 3 * 60 * MIN), "ended");
ok("at the end time and after it (app reopened later) -> ended");
assert.equal(f.shiftEndPhase(null, end), "open");
assert.equal(f.shiftEndPhase(undefined, end), "open");
assert.equal(f.shiftEndPhase(Number.NaN, end), "open");
ok("no end time (an old report) -> always open");
assert.equal(f.MAX_SHIFT_MS, 8 * 60 * MIN);
ok("no shift lasts more than 8 h");
assert.equal(f.SHIFT_END_GRACE_MS, 2 * MIN);
ok("server grace after the end: 2 min (phone clock slightly off)");

console.log(results.join("\n"));
console.log(`\n${results.length} checks passed`);
