// R10 check: rate limits on /api/session (per IP), /api/quotes (per user, in
// the database) and /api/pi/approve (per user; no cancel at Pi), none in
// demo_local; "Cerrar sesión en todos los dispositivos" closes every session
// (cookie and Bearer copy) of that user and works without the R10 SQL.
// In-memory Supabase and Pi API. Run from the project root.
import { spawnSync } from "node:child_process";
import { register } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const ENV = process.argv[2] ?? "pi_testnet";
process.env.NEXT_PUBLIC_OMNIDROP_ENV = ENV;
process.env.OMNIDROP_SESSION_SECRET = "only-for-this-local-check";
process.env.PI_API_KEY = "test-pi-key";
delete process.env.PI_PLATFORM_API_URL;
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

// Pi API: /v2/me answers the user of the access token; payments are unknown.
const piCalls = [];
let piMe = null; // overrides the /v2/me answer for one case
globalThis.fetch = async (url) => {
  const href = String(url);
  piCalls.push(href);
  if (href.endsWith("/v2/me") && piMe) return new Response(JSON.stringify(piMe), { status: 200 });
  if (href.endsWith("/v2/me")) return new Response(JSON.stringify({ uid: "uid-1", username: "tester" }), { status: 200 });
  return new Response(JSON.stringify({ error: "payment_not_found" }), { status: 404 });
};

const { db, controls } = await import(FAKE);
const shared = await import(`${ROOT}app/api/orders/shared.ts`);
const session = await import(`${ROOT}app/api/session/route.ts`);
const quotes = await import(`${ROOT}app/api/quotes/route.ts`);
const approve = await import(`${ROOT}app/api/pi/approve/route.ts`);

for (const [uid, username] of [["uid-1", "tester"], ["uid-2", "other"], ["uid-3", "third"], ["uid-4", "fourth"]]) {
  db.omnidrop_users.push({ pi_uid: uid, username, role: "customer", actor_id: null, verification_status: "pi_verified" });
}
const tokenOf = (uid, extra = {}) =>
  shared.signSession({ uid, username: "x", exp: Math.floor(Date.now() / 1000) + 3600, iat: Date.now(), ...extra });
async function call(handler, path, { method = "POST", token, body, ip = "200.0.0.1", cookie } = {}) {
  const headers = { "content-type": "application/json", "x-forwarded-for": `${ip}, 10.0.0.1` };
  if (token) headers.authorization = `Bearer ${token}`;
  if (cookie) headers.cookie = `${shared.SESSION_COOKIE}=${cookie}`;
  const response = await handler(
    new Request(`https://omnidrop.example${path}`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) }),
  );
  return { status: response.status, body: await response.json(), headers: response.headers };
}
const quote = (token) => call(quotes.POST, "/api/quotes", { token, body: {
  mode: "courier",
  pickupCoordinates: { latitude: -38.0055, longitude: -57.5426 },
  deliveryCoordinates: { latitude: -38.0192, longitude: -57.5357 },
} });
const results = [];
const ok = (label) => results.push(`ok  [${ENV}] ${label}`);

if (ENV === "demo_local") {
  for (let i = 0; i < 25; i += 1) {
    const r = await call(session.POST, "/api/session", { body: {} });
    assert.notEqual(r.status, 429);
  }
  ok("25 logins in a minute from one IP -> never limited in the local demo");
  const t = tokenOf("uid-1");
  for (let i = 0; i < 12; i += 1) assert.equal((await quote(t)).status, 201);
  ok("12 quotes in a minute -> never limited in the local demo");
  console.log(results.join("\n"));
  console.log(`${results.length} checks passed`);
  process.exit(0);
}

// ----- /api/session: 20 per minute per IP -----
for (let i = 0; i < 20; i += 1) {
  const r = await call(session.POST, "/api/session", { body: {}, ip: "190.1.1.1" });
  assert.deepEqual([r.status, r.body.reason], [401, "invalid_token"]);
}
let r = await call(session.POST, "/api/session", { body: { accessToken: "tok" }, ip: "190.1.1.1" });
assert.deepEqual([r.status, r.body.reason, r.headers.get("retry-after")], [429, "rate_limited", "60"]);
assert.equal(piCalls.length, 0);
ok("21st login from the same IP in a minute -> 429 rate_limited (wait 60 s), Pi is not asked");
r = await call(session.POST, "/api/session", { body: { accessToken: "tok" }, ip: "190.2.2.2" });
assert.equal(r.status, 200, JSON.stringify(r.body));
ok("another IP -> logs in normally");

// ----- new user, Pi answers without username -----
piMe = { uid: "uid-new-12345678", credentials: {} };
r = await call(session.POST, "/api/session", { body: { accessToken: "tok" }, ip: "190.5.5.5" });
assert.deepEqual([r.status, r.body.user?.uid, r.body.user?.username, r.body.user?.role], [200, "uid-new-12345678", "pioneer_uid-new-", "customer"]);
piMe = { username: "nouid" };
r = await call(session.POST, "/api/session", { body: { accessToken: "tok" }, ip: "190.5.5.6" });
assert.deepEqual([r.status, r.body.reason], [502, "pi_invalid_response"]);
piMe = null;
ok("new user without username from Pi -> registered as customer with a display name; no uid -> 502");

// ----- sign out on every device -----
const login = async (ip) => {
  const res = await call(session.POST, "/api/session", { body: { accessToken: "tok" }, ip });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.sessionToken;
};
const systemNow = Date.now;
const fixedNow = systemNow();
Date.now = () => fixedNow;
const phone = await login("190.3.3.3");
const pc = await login("190.4.4.4");
const oldStyle = shared.signSession({ uid: "uid-1", username: "tester", exp: Math.floor(Date.now() / 1000) + 3600 });
const otherUser = tokenOf("uid-2");
const me = (opts) => call(session.GET, "/api/session", { method: "GET", ...opts });
for (const token of [phone, pc, oldStyle]) assert.equal((await me({ token })).status, 200);
assert.equal((await me({ cookie: pc })).status, 200);
ok("before: phone (Bearer), PC (cookie) and a session from before R10 all work");
assert.equal(shared.verifySession(phone).iat, fixedNow);
r = await call(session.DELETE, "/api/session", { method: "DELETE", token: phone });
assert.deepEqual([r.status, r.body.allDevices], [200, true], JSON.stringify(r.body));
assert.match(r.headers.get("set-cookie") ?? "", /omnidrop_session=;/);
assert.equal(Date.parse(db.omnidrop_users.find((u) => u.pi_uid === "uid-1").session_valid_after), fixedNow);
ok("'Cerrar sesión en todos los dispositivos' from the phone -> 200, cookie cleared, moment saved");
for (const opts of [{ token: phone }, { token: pc }, { cookie: pc }, { token: oldStyle }]) {
  r = await me(opts);
  assert.deepEqual([r.status, r.body.reason], [401, "session_revoked"]);
}
r = await quote(pc);
assert.deepEqual([r.status, r.body.reason], [401, "session_revoked"]);
ok("after: phone, PC (Bearer and cookie) and the old session -> 401 session_revoked, also on /api/quotes");
assert.equal((await me({ token: otherUser })).status, 200);
ok("another user's session -> untouched");
const fresh = await login("190.5.5.5");
assert.ok(shared.verifySession(fresh).iat > fixedNow);
assert.equal((await me({ token: fresh })).status, 200);
Date.now = systemNow;
ok("fixed clock: same-ms logout revokes old tokens and permits a strictly newer login");
assert.equal((await quote(fresh)).status, 201);
ok("signing in again with Pi afterwards -> new session works");
r = await call(session.DELETE, "/api/session", { method: "DELETE" });
assert.deepEqual([r.status, r.body.allDevices], [200, false]);
ok("sign out without a session -> 200, only the cookie is cleared (unchanged)");

// ----- /api/quotes: 10 per minute, 60 per hour per user -----
const t2 = tokenOf("uid-2");
for (let i = 0; i < 10; i += 1) assert.equal((await quote(t2)).status, 201);
r = await quote(t2);
assert.deepEqual([r.status, r.body.reason, r.body.retryAfterSeconds], [429, "rate_limited", 60]);
ok("11th quote in a minute -> 429 rate_limited (wait 60 s), nothing saved");
const count2 = () => db.omnidrop_quotes.filter((q) => q.customer_uid === "uid-2").length;
assert.equal(count2(), 10);
for (const q of db.omnidrop_quotes) if (q.customer_uid === "uid-2") q.created_at = new Date(Date.now() - 2 * 60_000).toISOString();
assert.equal((await quote(t2)).status, 201);
ok("a minute later -> quotes again");
const t3 = tokenOf("uid-3");
for (let i = 0; i < 60; i += 1) {
  db.omnidrop_quotes.push({ id: `Q-h${i}`, customer_uid: "uid-3", city_id: "mar-del-plata", payload: {}, total_pi: 1, expires_at: new Date().toISOString(), used_order_ids: [], created_at: new Date(Date.now() - (5 + i % 50) * 60_000).toISOString() });
}
r = await quote(t3);
assert.deepEqual([r.status, r.body.retryAfterSeconds], [429, 600]);
ok("60 quotes in the last hour -> 429 (wait 10 min)");
for (const q of db.omnidrop_quotes) if (q.customer_uid === "uid-3") q.created_at = new Date(Date.now() - 61 * 60_000).toISOString();
assert.equal((await quote(t3)).status, 201);
ok("older than an hour -> not counted");
controls.fail.push({ table: "omnidrop_quotes", op: "select" });
assert.equal((await quote(tokenOf("uid-4"))).status, 201);
ok("the database cannot count (temporary error) -> the quote goes on (not blocked)");

// ----- /api/pi/approve -----
const t4 = tokenOf("uid-4");
const approveCall = (token, paymentId) =>
  call(approve.POST, "/api/pi/approve", { token, body: { paymentId, quoteId: "Q-x", orders: [] } });
for (let i = 0; i < 30; i += 1) assert.equal((await approveCall(t4, "bad id!")).status, 422);
r = await approveCall(t4, "PAY-ok");
assert.deepEqual([r.status, r.body.reason], [429, "rate_limited"]);
ok("31st approval call in a minute -> 429 rate_limited");
const t1 = fresh;
const recent = (id, minutesAgo) =>
  db.omnidrop_payments.push({ payment_id: id, customer_uid: "uid-1", quote_id: "Q-p", amount_pi: 1, order_ids: [], drafts: null, status: "cancelled", order_status: "pending", created_at: new Date(Date.now() - minutesAgo * 60_000).toISOString() });
for (let i = 0; i < 10; i += 1) recent(`PAY-r${i}`, 3);
piCalls.length = 0;
r = await approveCall(t1, "PAY-NEW-1");
assert.deepEqual([r.status, r.body.reason, r.body.retryAfterSeconds], [429, "rate_limited", 600]);
assert.equal(piCalls.length, 0);
ok("11th new payment in 10 minutes -> 429, before asking Pi: the payment is NOT cancelled (the SDK retries later)");
r = await approveCall(t1, "PAY-r3");
assert.notEqual(r.status, 429);
ok("Pi SDK retrying the approval of an already recorded payment -> not limited");
for (const p of db.omnidrop_payments) p.created_at = new Date(Date.now() - 11 * 60_000).toISOString();
piCalls.length = 0;
r = await approveCall(t1, "PAY-NEW-1");
assert.notEqual(r.status, 429);
assert.ok(piCalls.some((u) => u.includes("PAY-NEW-1")));
ok("10 minutes later -> the new payment is checked with Pi as usual");

// ----- without the R10 SQL -----
controls.missingColumns = new Set(["omnidrop_users.session_valid_after"]);
const t2b = tokenOf("uid-2");
assert.equal((await me({ token: t2b })).status, 200);
assert.equal((await quote(tokenOf("uid-4"))).status, 201);
ok("R10 SQL not run -> sessions and quotes keep working as today");
r = await call(session.DELETE, "/api/session", { method: "DELETE", token: t2b });
assert.deepEqual([r.status, r.body.reason], [503, "session_sql_missing"]);
ok("R10 SQL not run -> 'Cerrar sesión en todos los dispositivos' answers session_sql_missing");
controls.missingColumns = new Set();
const realNow = Date.now;
Date.now = () => realNow() + 6 * 60_000;
r = await call(session.DELETE, "/api/session", { method: "DELETE", token: t2b });
assert.equal(r.status, 200);
Date.now = () => realNow() + 6 * 60_000 + 10;
r = await me({ token: t2b });
assert.deepEqual([r.status, r.body.reason], [401, "session_revoked"]);
Date.now = realNow;
ok("SQL run afterwards -> within 5 minutes the server sees the column and signing out everywhere works");

const child = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", fileURLToPath(import.meta.url), "demo_local"], { encoding: "utf8" });
process.stdout.write(child.stdout);
if (child.status !== 0) {
  process.stderr.write(child.stderr);
  process.exit(1);
}
const childCount = Number(/(\d+) checks passed/.exec(child.stdout)?.[1] ?? 0);
console.log(results.join("\n"));
console.log(`\n${results.length + childCount} checks passed`);
