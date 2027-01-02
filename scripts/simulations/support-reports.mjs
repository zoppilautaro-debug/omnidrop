// v1.5.2: a rider or a merchant reports a problem with the sound or the app, and the team answers it in /admin.
// The real route with signed test sessions and in-memory Supabase: no network, no real keys.
// Each environment runs in its own process (it is read once at load).
import { spawnSync } from "node:child_process";
import { register } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const otherEnv = process.argv[2];
process.env.NEXT_PUBLIC_OMNIDROP_ENV = otherEnv ?? "pi_testnet";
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
const support = await import(`${ROOT}app/api/support/route.ts`);
const state = await import(`${ROOT}app/api/shared-state/route.ts`);

const TABLE = "omnidrop_shared_state";
let checks = 0;
const ok = (name) => { checks += 1; console.log(`ok ${checks} - ${name}`); };
/** Ten minutes later the limit of the reports starts again. */
const realNow = Date.now;
let shift = 0;
Date.now = () => realNow() + shift;
const later = () => { shift += 601_000; };
function account(uid, role = "customer", actor_id = null) {
  db.omnidrop_users.push({ pi_uid: uid, username: uid, role, actor_id, verification_status: "pi_verified", session_valid_after: null });
}
const token = (uid, app) => shared.signSession({ uid, username: uid, exp: Math.floor(Date.now() / 1000) + 3600, iat: Date.now(), ...(app && { app: true }) });
async function call(uid, body, { app = false, path = "", headers = {}, route = support } = {}) {
  const method = body ? "POST" : "GET";
  const res = await route[method](new Request(`https://omnidrop.example/api/support${path}`, {
    method, headers: { "content-type": "application/json", ...(uid && { authorization: `Bearer ${token(uid, app)}` }), ...headers },
    body: body && JSON.stringify(body),
  }));
  return { status: res.status, body: await res.json() };
}
const expect = (res, status, reason) => assert.deepEqual([res.status, res.body.reason], [status, reason], JSON.stringify(res.body));
const phone = {
  app: "OmniRider 1.5.2 (16)", model: "Xiaomi 23053RN02A", android: "14", silence: 840,
  checks: { sound: true, listening: true, linked: false, notifications: true, background: false, gps: true, battery: true, autostart: null, noLimits: null, lockScreen: null },
};
const report = { action: "report", source: "rider", details: "Sonó corto dos veces", phone };
const send = (uid, more = {}, options) => call(uid, { ...report, ...more }, options);
const act = (uid, action, id, text, options) => call(uid, { action, id, text }, options);
const inbox = (uid, options) => call(uid, undefined, { ...options, path: "?inbox=1" });
const rows = () => db[TABLE].filter((item) => item.key.startsWith("support_ticket:"));

account("founder", "admin"); account("mod", "moderator"); account("sup", "support");
account("leo", "rider", "rider-demo-001"); account("shop", "merchant", "greenleaf"); account("nico"); account("buyer");

if (otherEnv) {
  for (const uid of ["leo", "founder"]) {
    expect(await send(uid), 403, "testnet_only");
    expect(await call(uid), 403, "testnet_only");
    expect(await inbox(uid), 403, "testnet_only");
  }
  assert.equal(rows().length, 0);
  process.exit(0);
}
for (const env of ["pi_mainnet", "demo_local"]) {
  const run = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", fileURLToPath(import.meta.url), env], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
}
ok("only in the pilot: Mainnet has no inbox and the demo keeps its tickets in the browser");

// ===== Who sends and what is kept =====
expect(await send(null), 401, "unauthorized");
expect(await send("leo", {}, { headers: { "sec-fetch-site": "cross-site" } }), 403, "cross_site");
for (const wrong of [
  { source: "customer" }, { source: undefined }, { details: 7 }, { details: "x".repeat(501) }, { phone: undefined }, { phone: [] }, { phone: { ...phone, app: "" } },
  { phone: { ...phone, model: "x".repeat(81) } }, { action: "delete" }, { action: undefined },
]) expect(await send("leo", wrong), 422, "invalid_request");
assert.equal(rows().length, 0);
ok("a report needs a session, its own page and the right fields");

let res = await send("leo", {
  details: "Sonó corto\n\u202edos veces", uid: "founder", user: "founder", id: "TICKET-1", actorId: "rider-demo-002", storeId: "greenleaf", resolvedAt: 1,
  phone: { ...phone, token: "secret-token", location: "-38.0,-57.5", checks: { ...phone.checks, sound: "yes", other: true, __proto__: { x: 1 } } },
}, { app: true });
assert.equal(res.status, 201);
const ID = res.body.id;
assert.match(ID, /^TICKET-[0-9A-F]{8}$/);
const [saved] = rows();
const { createdAt, ...kept } = saved.value;
const { sound: _sound, ...readChecks } = phone.checks;
assert.deepEqual([saved.key, saved.updated_by, kept], [`support_ticket:${ID}`, "pi:leo", {
  id: ID, uid: "leo", user: "leo", source: "rider", riderId: "rider-demo-001", details: "Sonó corto dos veces", phone: { ...phone, checks: readChecks },
}]);
assert.ok(Math.abs(createdAt - Date.now()) < 60_000 && !JSON.stringify(saved).includes("secret") && !JSON.stringify(saved).includes("-38.0"));
ok("it keeps who really reports and what the phone said of itself: no other name, credential nor place, also if they come");

// The role says which rider or store it is; an account in review has none, and the team says which panel it tries.
assert.equal((await send("shop", { source: "merchant", actorId: "bella-pizza", phone: { ...phone, app: "OmniStore 1.5.2 (16)", model: "", android: "", silence: "14 min" }, details: undefined })).status, 201);
assert.equal("silence" in rows()[1].value.phone, false);
assert.equal((await send("nico", { source: "merchant", actorId: "greenleaf" })).status, 201);
assert.equal((await send("founder", { source: "rider", actorId: "rider-demo-002" }, { app: true })).status, 201);
assert.equal((await send("sup", { source: "merchant", actorId: "not valid" })).status, 201);
assert.deepEqual(rows().slice(1).map(({ value }) => [value.user, value.storeId ?? value.riderId ?? null, value.details]), [
  ["shop", "greenleaf", ""], ["nico", null, report.details], ["founder", "rider-demo-002", report.details], ["sup", null, report.details],
]);
ok("the store or the rider of a ticket is the one of its account, never one that somebody writes");

// ===== Who reads =====
const own = (await call("leo", undefined, { app: true })).body.tickets;
assert.deepEqual([own.map((ticket) => ticket.id), own[0].uid, own[0].phone.model], [[ID], undefined, phone.model]);
assert.deepEqual((await call("buyer")).body, { ok: true, tickets: [] });
for (const uid of ["leo", "shop", "nico", "buyer"]) expect(await inbox(uid), 403, "role_forbidden");
for (const uid of ["founder", "mod", "sup"]) {
  const all = (await inbox(uid)).body.tickets;
  assert.deepEqual([all.length, all.some((ticket) => "uid" in ticket)], [5, false], uid);
  expect(await inbox(uid, { app: true }), 403, "role_forbidden");
}
for (const uid of ["buyer", "founder"]) assert.ok(!JSON.stringify((await call(uid, undefined, { route: state })).body).includes("TICKET-"));
ok("each one reads its own; all of them, only the team and in /admin, never from the apps nor in the shared state");

// ===== The answers =====
for (const uid of ["leo", "shop", "nico", "buyer"]) for (const action of ["review", "reply", "resolve"]) expect(await act(uid, action, ID, "Hola"), 403, "role_forbidden");
expect(await act("founder", "resolve", ID, "", { app: true }), 403, "role_forbidden");
for (const [id, text] of [[undefined, "Hola"], ["a b", "Hola"], [ID, ""], [ID, undefined], [ID, "x".repeat(501)]]) expect(await act("founder", "reply", id, text), 422, "invalid_request");
assert.equal((await act("sup", "review", ID)).status, 200);
assert.equal((await act("mod", "reply", ID, "  Abrí «Revisar los permisos»  ")).status, 200);
assert.equal((await act("founder", "reply", ID, "Listo")).status, 200);
let [mine] = (await call("leo")).body.tickets;
assert.ok(mine.reviewStartedAt >= mine.createdAt && mine.resolvedAt === undefined);
assert.deepEqual(mine.replies.map((item) => [item.author, item.text]), [["operators.roles.moderator", "Abrí «Revisar los permisos»"], ["operators.roles.owner", "Listo"]]);
assert.equal((await act("sup", "resolve", ID)).status, 200);
[mine] = (await call("leo")).body.tickets;
assert.ok(mine.resolvedAt >= mine.reviewStartedAt && mine.replies.length === 2);
for (const action of ["review", "reply", "resolve"]) expect(await act("founder", action, ID, "Otra"), 409, "ticket_closed");
expect(await act("founder", "resolve", "TICKET-00000000"), 409, "ticket_closed");
assert.equal(rows().length, 5);
ok("the team reviews, answers and closes, the person reads it, and a closed or unknown ticket does not change");

const open = rows()[1].value.id;
later();
assert.deepEqual((await Promise.all([act("mod", "reply", open, "Uno"), act("sup", "reply", open, "Dos")])).map((item) => item.status), [200, 200]);
assert.deepEqual(rows()[1].value.replies.map((item) => item.text).sort(), ["Dos", "Uno"]);
for (let i = 0; i < 25; i += 1) await act("founder", "reply", open, `Respuesta ${i}`);
assert.deepEqual([rows()[1].value.replies.length, rows()[1].value.replies.at(-1).text], [20, "Respuesta 24"]);
ok("two answers at once are both kept, and a conversation has an end");

// ===== Limits and failures =====
later();
for (let i = 0; i < 5; i += 1) assert.equal((await send("buyer")).status, 201);
expect(await send("buyer"), 429, "rate_limited");
later();
for (let i = 0; i < 5; i += 1) assert.equal((await send("buyer")).status, 201);
later();
expect(await send("buyer"), 429, "rate_limited");
const first = rows().find(({ value }) => value.uid === "buyer").value.id;
assert.equal((await act("founder", "resolve", first)).status, 200);
later();
assert.equal((await send("buyer")).status, 201);
ok("five every ten minutes and ten without an answer per account; closing one makes room again");

for (const [op, run] of [
  ["select", () => call("leo")], ["select", () => inbox("founder")], ["insert", () => send("leo")], ["select", () => send("leo")], ["update", () => act("founder", "resolve", open)],
]) {
  controls.fail.push({ table: TABLE, op });
  expect(await run(), 503, "support_unavailable");
}
assert.equal((await send("leo")).status, 201);
ok("when the database does not answer it says so, and sending it again works");

console.log(`\n${checks} checks passed`);
