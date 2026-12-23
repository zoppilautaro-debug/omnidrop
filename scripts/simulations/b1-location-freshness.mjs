// Bloque 1 (GPS, verdad visual) check: how fresh a rider position looks.
// Ages on the server clock (Date header), never negative; tiers 15 s / 60 s /
// 120 s; low precision above 100 m; arrival at the store only with a recent
// (30 s) and precise position. Pure functions, no network.
// Run from the project root:
// node --no-warnings --experimental-strip-types scripts/simulations/b1-location-freshness.mjs
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const ROOT = pathToFileURL(`${process.cwd()}/`).href;
const f = await import(`${ROOT}lib/omnidrop/location-freshness.ts`);
/** The texts of the app in one language, as the screens get them. */
async function texts(locale) {
  const { default: map } = await import(`${ROOT}lib/i18n/locales/${locale}.ts`);
  return (key, values = {}) => key.split(".").reduce((node, part) => node[part], map).replace(/\{(\w+)\}/g, (_, name) => values[name]);
}
const results = [];
const ok = (label) => results.push(`ok  ${label}`);
const S = 1000;

// ----- server clock -----
const phone = Date.UTC(2026, 11, 3, 12, 0, 0);
const header = new Date(phone + 90 * S).toUTCString();
assert.equal(f.serverClockOffset(header, phone), 90 * S);
ok("phone 90 s behind the server -> offset +90 s from the Date header");
assert.equal(f.serverClockOffset(null, phone), 0);
assert.equal(f.serverClockOffset("not a date", phone), 0);
ok("Date header missing or unreadable -> offset 0 (phone clock)");
const sent = new Date(phone + 80 * S).toISOString();
assert.equal(f.locationAgeMs(sent, phone + f.serverClockOffset(header, phone)), 10 * S);
ok("position stamped 10 s ago on the server, phone clock 90 s behind -> age 10 s (not -80 s)");
assert.equal(f.locationAgeMs(new Date(phone + 5 * S).toISOString(), phone), 0);
ok("position stamped 'in the future' (clock skew) -> age 0, never negative");
assert.equal(f.locationAgeMs("garbage", phone), null);
ok("unreadable time -> no age (shown as 'sin hora', counts as old)");

// ----- tiers -----
const tiers = [
  [0, "live", "En vivo"],
  [15 * S, "live", "En vivo"],
  [16 * S, "recent", "Hace 16 s"],
  [60 * S, "recent", "Hace 60 s"],
  [61 * S, "weak", "Hace 1–2 min · señal débil"],
  [120 * S, "weak", "Hace 1–2 min · señal débil"],
  [121 * S, "stale", "Sin señal reciente · última hace 2 min"],
  [9 * 60 * S, "stale", "Sin señal reciente · última hace 9 min"],
];
const es = await texts("es");
for (const [age, tier, label] of tiers) {
  assert.equal(f.locationFreshness(age), tier, `${age}`);
  assert.equal(f.freshnessLabel(age, es), label, `${age}`);
}
ok("tiers: <=15 s En vivo, 16-60 s 'Hace X s', 61-120 s señal débil, >120 s sin señal reciente");
assert.equal(f.freshnessLabel(5 * S, await texts("en")), "Live");
assert.match(f.freshnessLabel(30 * S, await texts("zh")), /30.*前/);
ok("the label comes in the language of the app (English, Chinese)");

// ----- precision and arrival -----
assert.equal(f.isLowAccuracy(100), false);
assert.equal(f.isLowAccuracy(101), true);
assert.equal(f.isLowAccuracy(null), false);
ok("precision worse than 100 m -> low-precision notice; unknown precision -> no notice");
assert.equal(f.usableForArrival(30 * S, 20), true);
assert.equal(f.usableForArrival(31 * S, 20), false);
assert.equal(f.usableForArrival(5 * S, 150), false);
assert.equal(f.usableForArrival(null, 10), false);
assert.equal(f.usableForArrival(5 * S, null), true);
ok("arrival at the store: only with a position of 30 s or less and 100 m or better");

console.log(results.join("\n"));
console.log(`\n${results.length} checks passed`);
