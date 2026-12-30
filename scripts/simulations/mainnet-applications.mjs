// Early sign-up of stores and riders in Mainnet: the real route, with signed test
// sessions and in-memory Supabase. No network, no real keys.
import { spawnSync } from "node:child_process";
import { register } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const otherEnv = process.argv[2];
process.env.NEXT_PUBLIC_OMNIDROP_ENV = otherEnv ?? "pi_mainnet";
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
const route = await import(`${ROOT}app/api/applications/route.ts`);
const orders = await import(`${ROOT}app/api/orders/route.ts`);
const operator = await import(`${ROOT}app/api/operator-access/route.ts`);

let checks = 0;
const ok = (name) => { checks += 1; console.log(`ok ${checks} - ${name}`); };
const TABLE = "omnidrop_shared_state";
for (const [uid, role] of [["ana", "customer"], ["beto", "customer"], ["caro", "customer"], ["root", "admin"], ["mod", "moderator"]]) {
  db.omnidrop_users.push({ pi_uid: uid, username: uid, role, actor_id: null, verification_status: "pi_verified", session_valid_after: null });
}
const users = () => JSON.stringify(db.omnidrop_users);
const token = (uid) => shared.signSession({ uid, username: uid, exp: Math.floor(Date.now() / 1000) + 3600, iat: Date.now() });
async function call(uid, body, { handler = route, path = "/api/applications", query = "", headers = {} } = {}) {
  const res = await handler[body ? "POST" : "GET"](new Request(`https://omnidrop.example${path}${query}`, {
    method: body ? "POST" : "GET",
    headers: { "content-type": "application/json", ...(uid && { authorization: `Bearer ${token(uid)}` }), ...headers },
    body: body && JSON.stringify(body),
  }));
  return { status: res.status, body: await res.json() };
}
const form = {
  action: "submit", module: "merchant", name: "Ana Test", detail: "Test store, Test 123", city: "Test city",
  email: "ana@example.com", contact: "+54 223 555-0100", terms: true, consent: true,
};
const setSwitch = (value) => {
  db[TABLE] = db[TABLE].filter((row) => row.key !== "feature:mainnet_signup");
  if (value) db[TABLE].push({ key: "feature:mainnet_signup", value, updated_at: new Date().toISOString() });
};
/** A minute later: the limit of 6 sendings per minute starts again. */
const realNow = Date.now;
let shift = 0;
Date.now = () => realNow() + shift;
const aMinute = () => { shift += 61_000; };
const saved = () => db[TABLE].filter((row) => row.key.startsWith("mainnet_application:"));

if (otherEnv) {
  setSwitch({ mode: "on" });
  for (const answer of [await call("ana"), await call("ana", form), await call("root", undefined, { query: "?review=1" })]) {
    assert.deepEqual([answer.status, answer.body.reason], [403, "mainnet_only"]);
  }
  assert.equal(saved().length, 0);
  process.exit(0);
}

// ===== The switch =====
for (const value of [null, { mode: "off" }, { mode: "ON" }, { mode: true }, "on", { mode: "test" }, { mode: "test", users: "ana" }]) {
  setSwitch(value);
  aMinute();
  assert.deepEqual((await call("ana")).body, { ok: true, open: false, applications: [] });
  assert.equal((await call("ana", form)).status, 403);
}
assert.equal(saved().length, 0);
ok("published off: no row or any other value keeps it closed and saves nothing");
setSwitch({ mode: "test", users: ["@Ana"] });
assert.equal((await call("ana")).body.open, true);
assert.equal((await call("beto")).body.open, false);
assert.equal((await call("beto", form)).status, 403);
ok("test mode opens it only for the listed Pi users");
setSwitch({ mode: "on" });
controls.fail.push({ table: TABLE, op: "select" });
assert.equal((await call("ana")).body.open, false);
controls.fail.push({ table: TABLE, op: "select" });
assert.equal((await call("ana", form)).status, 403);
ok("if the switch cannot be read, it is closed");

// ===== Sending =====
assert.equal((await call(null)).status, 401);
assert.equal((await call(null, form)).status, 401);
assert.equal((await call("ana", form, { headers: { "sec-fetch-site": "cross-site" } })).status, 403);
ok("without a Pi session, or from another site, nothing is saved");
for (const wrong of [
  { consent: false }, { consent: "true" }, { terms: false }, { terms: "true" }, { terms: undefined }, { contact: "123" }, { contact: "javascript:1234567" },
  { email: undefined }, { email: "ana" }, { email: "ana@example" }, { city: undefined }, { city: " " }, { name: " " }, { detail: "x".repeat(161) }, { module: "admin" },
]) {
  aMinute();
  assert.equal((await call("caro", { ...form, ...wrong })).status, 422);
}
assert.equal(saved().length, 0);
ok("both boxes, an email, a phone, the city and every field are required");
let last;
for (let i = 0; i < 7; i += 1) last = await call("caro", { ...form, name: "" });
assert.equal(last.status, 429);
ok("sending is limited per account");
const before = users();
let ticks = 0;
controls.latency = () => (ticks += 1) % 3;
const both = await Promise.all([call("ana", form), call("ana", form)]);
controls.latency = null;
assert.deepEqual(both.map((a) => a.status).sort(), [201, 409]);
assert.equal(saved().length, 1);
ok("two taps give one application");
assert.equal((await call("ana", { ...form, module: "rider", detail: "Test city, bike" })).status, 201);
const mine = (await call("ana")).body.applications;
assert.deepEqual(mine.map((a) => [a.module, a.status]).sort(), [["merchant", "pending"], ["rider", "pending"]]);
assert.ok(!/555|example\.com|Test city/.test(JSON.stringify(mine)));
assert.deepEqual((await call("beto")).body.applications, []);
ok("each person sees only its own applications, without the personal data");

// ===== Reviewing =====
for (const uid of ["ana", "mod"]) {
  assert.equal((await call(uid, undefined, { query: "?review=1" })).status, 403);
  assert.equal((await call(uid, { action: "review", module: "merchant", uid: "ana", decision: "approve" })).status, 403);
}
const all = (await call("root", undefined, { query: "?review=1" })).body.applications;
assert.deepEqual([all.length, all[0].username, all[0].contact, all[0].email, all[0].city], [2, "ana", form.contact, form.email, form.city]);
assert.match(all[0].termsVersion, /^OD-ALTA-/);
assert.ok(Math.abs(realNow() - Date.parse(all[0].termsAt)) < 60_000);
ok("only the Propietario reads and reviews them, with how to reach each person and what it accepted");
db[TABLE].push({ key: "mainnet_application:rider:before", value: {
  uid: "before", username: "before", module: "rider", name: "Before", detail: "Test city, bike", contact: "+54 223 555-0199",
  status: "pending", submittedAt: "2026-12-26T00:00:00.000Z", consentAt: "2026-12-26T00:00:00.000Z",
}, updated_at: "2026-12-26T00:00:00.000Z" });
const older = (await call("root", undefined, { query: "?review=1" })).body.applications.find((a) => a.uid === "before");
assert.deepEqual([older.contact, older.email, older.city, older.termsAt], ["+54 223 555-0199", null, null, null]);
db[TABLE] = db[TABLE].filter((row) => row.key !== "mainnet_application:rider:before");
ok("the ones from before these fields are still listed");
assert.equal((await call("root", { action: "review", module: "merchant", uid: "ana", decision: "approve" })).body.status, "approved");
assert.equal((await call("ana")).body.applications.find((a) => a.module === "merchant").status, "approved");
assert.equal(users(), before);
ok("a pre-approval changes no account: no role, store or rider");
const order = await call("ana", { order: { id: "OD-1" } }, { handler: orders, path: "/api/orders" });
assert.deepEqual([order.status, order.body.reason], [403, "mainnet_blocked"]);
assert.equal((await call("ana", { action: "login", module: "merchant", level: "owner", pin: "x", username: "ana" }, { handler: operator, path: "/api/operator-access" })).status, 403);
assert.equal(db.omnidrop_orders.length + db.omnidrop_payments.length, 0);
ok("R6 goes on: a pre-approved account creates no order and opens no panel");
assert.equal((await call("root", { action: "review", module: "merchant", uid: "ana", decision: "reject" })).body.status, "rejected");
assert.equal((await call("root", { action: "review", module: "rider", uid: "beto", decision: "approve" })).status, 404);
assert.equal((await call("root", { action: "review", module: "rider", uid: "ana", decision: "delete" })).status, 422);
ok("a review can be corrected, and wrong ones are refused");
ticks = 0;
controls.latency = () => (ticks += 1) % 2;
const crossed = await Promise.all(["approve", "reject"].map((decision) => call("root", { action: "review", module: "rider", uid: "ana", decision })));
controls.latency = null;
assert.ok(crossed.some((a) => a.status === 200) && crossed.every((a) => [200, 409].includes(a.status)));
ok("crossed reviews never answer with an error");

// ===== Apart from the pilot, and off again =====
assert.ok(!db[TABLE].some((row) => row.key.startsWith("operator_request:")));
db.omnidrop_users.find((user) => user.pi_uid === "beto").verification_status = "suspended";
assert.equal((await call("beto", form)).status, 403);
ok("the pilot's sign-ups are not touched, and a suspended account cannot apply");
setSwitch({ mode: "off" });
assert.deepEqual((await call("ana")).body, { ok: true, open: false, applications: [] });
assert.equal(saved().length, 2);
assert.equal((await call("root", undefined, { query: "?review=1" })).body.applications.length, 2);
ok("switched off, the screen closes at once and what was received is kept");
for (const env of ["pi_testnet", "demo_local"]) {
  const run = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", fileURLToPath(import.meta.url), env], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  ok(`${env}: it does not exist`);
}
console.log(`\n${checks} checks passed`);
