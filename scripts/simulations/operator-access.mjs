// Testnet operator access, using signed test sessions and in-memory Supabase.
import { scryptSync } from "node:crypto";
import { readFileSync } from "node:fs";
process.env.NEXT_PUBLIC_OMNIDROP_ENV = "pi_testnet";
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
const shared = await import(`${ROOT}app/api/orders/shared.ts`);
const { POST } = await import(`${ROOT}app/api/operator-access/route.ts`);
const exp = () => Math.floor(Date.now() / 1000) + 3600;
const session = (uid) => shared.signSession({ uid, username: uid, exp: exp() });
const call = async (fn, url, { method = "GET", headers = {}, body } = {}) => {
  const res = await fn(new Request(`https://omnidrop.example${url}`, {
    method, headers: { "content-type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined,
  }));
  return { status: res.status, body: await res.json() };
};
const bearer = (uid) => ({ authorization: `Bearer ${session(uid)}` });

const submit = (uid, body) => call(POST, "/api/operator-access", {
  method: "POST", headers: uid ? bearer(uid) : {}, body,
});
function account(uid, role = "customer") {
  const row = { pi_uid: uid, username: uid, role, actor_id: null, verification_status: "pi_verified" };
  db.omnidrop_users.push(row);
  return row;
}
account("admin", "admin");
account("visitor");
let checks = 0;
/** A key from before the rule of new sign-ups (no capital, no number): it still opens its panel. */
const pin = "simulation-only-password";
const newPin = "Simulation-only-1";
const details = {
  name: "Test applicant", detail: "Test store, Test 123", city: "Test city", email: "test@example.com",
  contact: "+54 9 223 555-0100", terms: true, consent: true,
};
const login = { action: "login", level: "owner", module: "merchant", username: "@greenleaf", pin };
assert.equal((await submit(null, login)).status, 401);
// Without the server variable, or with one written wrong, no test access opens: not even with an empty key.
const pilots = {
  greenleaf: "greenleaf", cornerrx: "cornerrx", risebake: "risebake", pawsome: "pawsome",
  sparkgear: "sparkgear", polarscoop: "polarscoop", rider_demo: "rider-demo-001",
};
delete process.env.OMNIDROP_PILOT_KEYS;
assert.equal((await submit("admin", login)).status, 403);
for (const keys of ["", "not json", "[]", '{"greenleaf":7}', '{"greenleaf":":"}', '{"greenleaf":"00:00"}']) {
  process.env.OMNIDROP_PILOT_KEYS = keys;
  assert.equal((await submit("admin", login)).status, 403);
}
// The code of the app carries none of them.
assert.doesNotMatch(readFileSync("app/api/operator-access/pilot.ts", "utf8"), /[0-9a-f]{32}/);
checks++;
// Synthetic keys for this isolated process only.
const salt = "0123456789abcdef".repeat(2);
process.env.OMNIDROP_PILOT_KEYS = JSON.stringify(
  Object.fromEntries(Object.keys(pilots).map((name) => [name, `${salt}:${scryptSync(pin, salt, 32).toString("hex")}`])),
);
// The limit of 15 tries a minute is per account: the rest goes with another one of the team.
account("admin2", "admin");
assert.equal((await submit("admin2", { ...login, username: "constructor" })).status, 403);
assert.equal((await submit("admin2", { ...login, pin: "1234" })).status, 403);
for (const [username, actorId] of Object.entries(pilots)) {
  const body = { ...login, username: "@" + username, module: username === "rider_demo" ? "rider" : "merchant" };
  assert.equal((await submit("visitor", body)).status, 403);
  const result = await submit("admin2", body);
  assert.equal(result.status, 200);
  assert.equal(result.body.actorId, actorId);
  assert.equal(result.body.hash, undefined);
  checks++;
}
assert.equal((await submit("admin", { ...login, module: "rider" })).status, 403);
assert.equal((await submit("admin", { ...login, level: "employee" })).status, 403);
checks++;
for (const [module, level, actorId] of [
  ["merchant", "owner", "greenleaf"], ["merchant", "employee", "cornerrx"], ["rider", "owner", "rider-demo-001"],
]) {
  const uid = module + level;
  const user = account(uid);
  const application = { ...login, ...details, pin: newPin, module, level, action: "register",
    uid: "forged", username: "@forged", status: "approved", actorId, termsVersion: "forged", termsAt: "forged" };
  assert.equal((await submit(uid, application)).status, 201);
  assert.equal((await submit(uid, application)).status, 409);
  const row = db.omnidrop_shared_state.find((item) => item.key === `operator_request:${module}:${uid}`).value;
  const ownStore = module === "merchant" && level === "owner";
  assert.deepEqual([row.status, row.uid, row.username], ["pending", uid, uid]);
  assert.match(String(row.actorId), ownStore ? /^own-[a-z0-9]{12}$/ : /^undefined$/);
  assert.ok(!JSON.stringify(row).includes(newPin));
  assert.deepEqual([row.name, row.detail, row.city, row.email, row.contact],
    [details.name, details.detail, details.city, details.email, details.contact]);
  assert.match(row.termsVersion, /^OD-ALTA-/);
  for (const at of [row.termsAt, row.consentAt]) assert.ok(Math.abs(Date.now() - Date.parse(at)) < 60_000);
  const credentials = { ...login, pin: newPin, module, level, username: "@" + uid };
  assert.equal((await submit(uid, credentials)).status, ownStore ? 200 : 403);
  Object.assign(user, { role: module, actor_id: actorId });
  if (!ownStore) assert.equal((await submit(uid, credentials)).status, 403);
  Object.assign(row, { status: "approved", actorId });
  assert.equal((await submit(uid, { ...credentials, pin: "wrong" })).status, 403);
  assert.equal((await submit(uid, { ...credentials, username: "@forged" })).status, 403);
  const result = await submit(uid, credentials);
  assert.deepEqual([result.status, result.body.actorId, result.body.level], [200, actorId, level]);
  user.actor_id = "wrong";
  assert.equal((await submit(uid, credentials)).status, 403);
  user.verification_status = "suspended";
  assert.equal((await submit(uid, credentials)).status, 403);
  checks++;
}
// A new sign-up needs a key of 8 characters with a capital and a number, how to reach the person and both boxes.
const signUp = (uid, change) => submit(uid, { ...login, ...details, pin: newPin, action: "register", ...change });
const isSaved = (uid) => db.omnidrop_shared_state.some((row) => row.key === `operator_request:merchant:${uid}`);
account("weak");
for (const key of ["Short-1", "Abc1    ", "no-capital-1", "No-number-here", pin]) {
  assert.equal((await signUp("weak", { pin: key })).status, 422, key);
}
assert.equal(isSaved("weak"), false);
for (const [index, key] of ["Abcdefg1", "Ñandubay7", "Ключ-доступа-1"].entries()) {
  account(`strong${index}`);
  assert.equal((await signUp(`strong${index}`, { pin: key })).status, 201, key);
}
checks++;
const wrong = [
  { name: " " }, { detail: "x".repeat(161) }, { city: undefined }, { city: " " }, { city: "x".repeat(81) },
  { email: undefined }, { email: "test" }, { email: "test@example" }, { email: "a b@example.com" }, { email: "a@example.com?bcc=b@example.com" },
  { contact: undefined }, { contact: "12345" }, { contact: "javascript:1234567" }, { contact: "+54 223 555-0100;x" },
  { terms: undefined }, { terms: false }, { terms: "true" }, { consent: undefined }, { consent: "on" },
];
for (const [index, change] of wrong.entries()) {
  const uid = `incomplete${index % 3}`;
  if (index < 3) account(uid);
  assert.equal((await signUp(uid, change)).status, 422, JSON.stringify(change));
  assert.equal(isSaved(uid), false);
}
checks++;
// Approved before these rules: no email, phone nor city, and its own old key.
const old = account("before", "merchant");
old.actor_id = "greenleaf";
db.omnidrop_shared_state.push({ key: "operator_request:merchant:before", value: {
  uid: "before", username: "before", module: "merchant", level: "owner", name: "Before", detail: "Test store", salt: "00",
  hash: scryptSync(pin, "00", 32).toString("hex"), status: "approved", actorId: "greenleaf", submittedAt: "2026-12-20T00:00:00.000Z",
} });
assert.equal((await submit("before", { ...login, username: "@before" })).body.actorId, "greenleaf");
checks++;
controls.fail.push({ table: "omnidrop_shared_state", op: "insert" });
assert.equal((await signUp("visitor")).status, 503);
checks++;
console.log(`${checks} checks passed`);
