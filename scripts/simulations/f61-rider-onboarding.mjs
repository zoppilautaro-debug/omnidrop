// F6.1 check: when the rider onboarding modal shows and which step it is on.
// Shown to real riders whose phone never signalled (lastSeenAt missing); it
// closes only after the app's first signal, never because a credential was
// generated; "Ahora no" hides it; unknown or failed status never blocks.
// Run from the project root:
// node --no-warnings --experimental-strip-types scripts/simulations/f61-rider-onboarding.mjs
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const ROOT = pathToFileURL(`${process.cwd()}/`).href;
const { riderOnboardingStep, ONBOARDING_POLL_MS } = await import(`${ROOT}lib/omnidrop/rider-onboarding.ts`);
const base = { eligible: true, status: { linked: false, lastSeenAt: null }, dismissed: false, installConfirmed: false, hasCredential: false };
const step = (changes = {}) => riderOnboardingStep({ ...base, ...changes });
const results = [];
const ok = (label) => results.push(`ok  ${label}`);

assert.equal(step(), "install");
ok("real rider, phone never signalled -> modal on step 1 (Instalar)");
assert.equal(step({ installConfirmed: true }), "link");
ok("'Ya descargué e instalé la app' checked -> step 2 (Vincular)");
assert.equal(step({ installConfirmed: true, hasCredential: true, status: { linked: true, lastSeenAt: null } }), "waiting");
ok("credential generated (server already says 'linked') -> still open, waiting for the app");
assert.equal(step({ hasCredential: true }), "waiting");
ok("credential kept from before a reload -> straight to waiting (no second credential)");
assert.equal(step({ hasCredential: true, status: { linked: true, lastSeenAt: Date.now() } }), "done");
ok("the app's first signal (lastSeenAt) -> done ('¡Listo!', then it closes)");
assert.equal(step({ status: { linked: true, lastSeenAt: Date.now() - 86_400_000 } }), "done");
ok("rider whose phone signalled before (even days ago) -> never shown again");
assert.equal(step({ dismissed: true }), "hidden");
assert.equal(step({ dismissed: true, hasCredential: true }), "hidden");
ok("'Ahora no' -> hidden for this session (starting a shift still needs the app)");
for (const status of [null, { ok: false, reason: "users_store_unavailable" }, { linked: false, schemaUpdateRequired: true }]) {
  assert.equal(step({ status }), "hidden");
}
ok("status unknown, server error or database update missing -> hidden (never blocks a rider)");
assert.equal(step({ eligible: false }), "hidden");
ok("demo, admin or not on Testnet -> hidden");
assert.equal(ONBOARDING_POLL_MS, 5000);
ok("while open, the status is asked every 5 s");

console.log(results.join("\n"));
console.log(`\n${results.length} checks passed`);
