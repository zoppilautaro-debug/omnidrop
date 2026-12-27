// Etapa 2A: linking OmniDrop for Android with a short code, typed or (v1.5.0) in the link of
// the app. The real route with signed test sessions and in-memory Supabase: no network, no real keys.
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
const otherEnv = process.argv[2];
process.env.NEXT_PUBLIC_OMNIDROP_ENV = otherEnv ?? "pi_testnet";
import { register } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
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
const { POST } = await import(`${ROOT}app/api/device-link/route.ts`);
const sessionRoute = await import(`${ROOT}app/api/session/route.ts`);

let checks = 0;
const ok = (name) => { checks += 1; console.log(`ok ${checks} - ${name}`); };
const PHONE = "Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/UQ1A; wv) AppleWebKit/537.36 OmniDropAndroid/1.3.1";
let ip = 0;
/** Each phone has its own address, so the limits of one test do not reach another. */
const newIp = () => `10.0.0.${(ip += 1)}`;
async function call(body, { from = "10.9.9.9", headers = {} } = {}) {
  const res = await POST(new Request("https://omnidrop.example/api/device-link", {
    method: "POST",
    headers: { "content-type": "application/json", "user-agent": PHONE, "x-forwarded-for": from, "x-real-ip": from, ...headers },
    body: JSON.stringify(body),
  }));
  const text = await res.text();
  return { status: res.status, body: JSON.parse(text), text, cookie: res.headers.get("set-cookie") };
}
const pi = (uid) => ({
  headers: { authorization: `Bearer ${shared.signSession({ uid, username: uid, exp: Math.floor(Date.now() / 1000) + 3600, iat: Date.now() })}` },
});
function account(uid, role = "customer", more = {}) {
  const row = { pi_uid: uid, username: uid, role, actor_id: null, verification_status: "pi_verified", session_valid_after: null, ...more };
  db.omnidrop_users.push(row);
  return row;
}
/** A phone that asked for a code; with a role, one of the three apps. */
async function phone(role) {
  const from = newIp();
  const headers = role && { "user-agent": `${PHONE.replace("1.3.1", "1.5.0")} OmniDropRole/${role}` };
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const { status, body } = await call({ action: "start", challenge }, { from, headers });
  assert.equal(status, 201);
  return { from, verifier, challenge, code: body.code, redeem: (over = {}) => call({ action: "redeem", code: body.code, verifier, ...over }, { from }) };
}
const row = (code) => db.omnidrop_shared_state.find((item) => item.key === `device_link:${code}`);
const cookieOf = (answer) => /omnidrop_session=([^;]+)/.exec(answer.cookie)[1];
const me = async (token) => {
  const res = await sessionRoute.GET(new Request("https://omnidrop.example/api/session", { headers: { cookie: `omnidrop_session=${token}` } }));
  return { status: res.status, body: await res.json() };
};
/** Runs fn with the clock moved on. */
async function later(ms, fn) {
  const now = Date.now;
  Date.now = () => now() + ms;
  try { return await fn(); } finally { Date.now = now; }
}

account("ana");
account("beto");
account("eva");

if (otherEnv) {
  for (const action of ["start", "preview", "approve", "redeem"]) {
    const refused = await call({ action, code: "ABCDEF", challenge: "x".repeat(43), verifier: "x".repeat(43) }, pi("ana"));
    assert.deepEqual([refused.status, refused.body.reason, refused.cookie], [403, "testnet_only", null]);
  }
  assert.equal(db.omnidrop_shared_state.length, 0);
  process.exit(0);
}

// ===== The whole way =====
const first = await phone();
assert.match(first.code, /^[A-HJKMNP-Z2-9]{6}$/);
assert.ok(!JSON.stringify(db.omnidrop_shared_state).includes(first.verifier));
ok("the phone gets a clear 6-character code and the verifier is not stored");

const waiting = await first.redeem();
assert.deepEqual([waiting.status, waiting.body.status, waiting.cookie], [200, "pending", null]);
ok("before the yes there is no session");

for (const action of ["preview", "approve"]) assert.equal((await call({ action, code: first.code })).status, 401);
const seen = await call({ action: "preview", code: ` ${first.code.slice(0, 3)}-${first.code.slice(3).toLowerCase()} ` }, pi("ana"));
assert.deepEqual(seen.body, { ok: true, device: "Android 14; Pixel 7", username: "ana" });
assert.equal(row(first.code).value.status, "pending");
ok("Pi Browser needs a Pi session, and looking at the code confirms nothing");

assert.equal((await call({ action: "approve", code: first.code }, pi("ana"))).status, 200);
assert.equal((await call({ action: "approve", code: first.code }, pi("beto"))).status, 404);
assert.equal(row(first.code).value.uid, "ana");
ok("one approval only: another account cannot take the code over");

const stolen = await first.redeem({ verifier: randomBytes(32).toString("base64url") });
const unknown = await first.redeem({ code: "ZZZZZZ" });
assert.deepEqual([stolen.status, stolen.text, stolen.cookie], [unknown.status, unknown.text, null]);
assert.equal(stolen.status, 404);
ok("the code without the phone's verifier is worth nothing, and answers like an unknown one");

const linked = await first.redeem();
assert.deepEqual(linked.body, { ok: true, status: "linked" });
assert.match(linked.cookie, /HttpOnly/i);
assert.ok(!linked.text.includes(cookieOf(linked)));
assert.equal((await me(cookieOf(linked))).body.user.uid, "ana");
ok("the approved phone gets an HttpOnly cookie of that account, never in the answer");

assert.equal((await first.redeem()).status, 404);
ok("the code works once");

// ===== One tap: the code comes in the link of the app, and the yes gives a key =====
const yes = (code, uid = "eva", via = "link") => call({ action: "approve", code, via }, pi(uid));
{
  const p = await phone("merchant");
  const question = await call({ action: "preview", code: p.code, via: "link" }, pi("eva"));
  assert.deepEqual(question.body, { ok: true, device: "Android 14; Pixel 7 · OmniStore", username: "eva", app: "merchant" });
  const said = await yes(p.code);
  assert.match(said.body.key, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(said.body.app, "merchant");
  assert.ok(!JSON.stringify(db.omnidrop_shared_state).includes(said.body.key));
  ok("one tap: the yes says which app asked and gives a key, stored only as a hash");

  // Someone else's code sent as a link: their phone has the verifier, but the key went to the phone that said yes.
  for (const key of [undefined, "", "x", 7, null, randomBytes(32).toString("base64url")]) {
    const waiting = await p.redeem({ key });
    assert.deepEqual([waiting.status, waiting.body, waiting.cookie], [200, { ok: true, status: "pending" }, null]);
  }
  const noVerifier = await p.redeem({ key: said.body.key, verifier: randomBytes(32).toString("base64url") });
  assert.deepEqual([noVerifier.status, noVerifier.cookie], [404, null]);
  ok("one tap: the phone that asked gets nothing without the key, and the key nothing without that phone");

  assert.equal((await yes(p.code, "beto")).status, 404);
  assert.equal((await call({ action: "preview", code: p.code }, pi("beto"))).status, 404);
  assert.equal((await call({ action: "preview", code: p.code }, pi("eva"))).status, 200);
  const again = await yes(p.code);
  assert.notEqual(again.body.key, said.body.key);
  assert.equal((await p.redeem({ key: said.body.key })).body.status, "pending");
  const linked = await p.redeem({ key: again.body.key });
  assert.deepEqual(linked.body, { ok: true, status: "linked" });
  assert.equal((await me(cookieOf(linked))).body.user.uid, "eva");
  ok("one tap: the same account may say yes again, only its last key works, and no other account can");

  assert.equal((await p.redeem({ key: again.body.key })).status, 404);
  assert.equal((await call({ action: "preview", code: p.code }, pi("eva"))).status, 404);
  assert.equal((await yes(p.code)).status, 404);
  ok("one tap: the key works once, and Pi Browser learns there is nothing left to do");
}
{
  const p = await phone("rider");
  await yes(p.code);
  const typed = await yes(p.code, "eva", "typed");
  assert.deepEqual([typed.status, typed.body.key], [200, undefined]);
  assert.ok((await p.redeem()).cookie);
  ok("plan B: typing the same code links without the key");

  const old = await phone();
  assert.equal((await yes(old.code)).status, 404);
  assert.equal(row(old.code).value.status, "pending");
  ok("a code of an app without a way back cannot be confirmed from a link, only typed");
}
{
  const p = await phone("customer");
  let n = 0;
  controls.latency = () => (n += 1) % 3;
  const answers = await Promise.all([yes(p.code, "eva"), yes(p.code, "beto")]);
  const { body: { key } } = answers.find((a) => a.status === 200);
  const taken = await Promise.all([p.redeem({ key }), p.redeem({ key }), p.redeem()]);
  controls.latency = null;
  assert.deepEqual(answers.map((a) => a.status).sort(), [200, 404]);
  assert.equal(taken.filter((a) => a.cookie).length, 1);
  ok("one tap: crossed answers keep one account and give one session");
}

// ===== Production cookie =====
{
  const options = (() => {
    const before = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try { return shared.sessionCookieOptions(shared.APP_SESSION_TTL_SECONDS); } finally {
      if (before === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = before;
    }
  })();
  assert.deepEqual([options.httpOnly, options.secure, options.maxAge], [true, true, 30 * 24 * 3600]);
  ok("in production the cookie is also Secure, for 30 days");
}

// ===== Three apps =====
{
  const { ANDROID_APPS, RELEASE_TAG, appRoleOf } = await import(`${ROOT}lib/omnidrop/android-apps.ts`);
  assert.equal(appRoleOf(PHONE), null);
  assert.equal(appRoleOf(`${PHONE} OmniDropRole/admin`), null);
  assert.deepEqual(Object.values(ANDROID_APPS).map((app) => app.name), ["OmniDrop", "OmniStore", "OmniRider"]);
  // Every download leads to the file of its own role; the customer screens never offer the Rider one.
  assert.deepEqual(Object.values(ANDROID_APPS).map((app) => app.url.split("/").slice(-2).join("/")),
    ["omnidrop-cliente.apk", "omnidrop-comercios.apk", "omnidrop-pi-rider.apk"].map((file) => `${RELEASE_TAG}/${file}`));
  assert.equal(new Set(Object.values(ANDROID_APPS).map((app) => app.sha256).filter((hash) => /^[0-9a-f]{64}$/.test(hash))).size, 3);
  // The ways back from Pi Browser: the same links in the page and in the apps, each one only in its own.
  const { canReturnToApp, linkedAddress, NATIVE_RETURN } = await import(`${ROOT}lib/omnidrop/native-app.ts`);
  const manifest = (role) => readFileSync(new URL(`rider-companion/android/app/src/${role}/AndroidManifest.xml`, ROOT), "utf8");
  const opens = (role, address) => {
    const [, scheme, host] = /^([a-z-]+):\/\/(\w+)/.exec(address);
    return manifest(role).includes(`android:scheme="${scheme}" android:host="${host}"`);
  };
  const roles = Object.keys(ANDROID_APPS);
  assert.deepEqual(roles.filter((role) => opens(role, NATIVE_RETURN)), ["customer"]);
  const key = randomBytes(32).toString("base64url");
  for (const role of roles) assert.deepEqual(roles.filter((other) => opens(other, linkedAddress(role, key))), [role]);
  // The apps read the key with the pattern of PilotOrigin.java.
  const pattern = /Pattern\.compile\("([^"]+)"\)/.exec(readFileSync(new URL("rider-companion/android/app/src/main/java/com/omnidrop/pi/rider/PilotOrigin.java", ROOT), "utf8"))[1].replaceAll("\\\\", "\\");
  for (const role of roles) assert.equal(new RegExp(`^${pattern}$`).exec(linkedAddress(role, key))[1], key);
  assert.deepEqual([undefined, "", "x", "1.3.1", "1.4.1", "1.4.2", "1.5.0", "2.0"].map(canReturnToApp), [false, false, false, false, false, true, true, true]);
  assert.equal((await import(`${ROOT}lib/i18n/rider-apk.ts`)).COMPANION_APK_URL, ANDROID_APPS.rider.url);
  assert.doesNotMatch(readFileSync(new URL("components/omnidrop/native-entry.tsx", ROOT), "utf8"), /COMPANION_APK_URL|ANDROID_APPS\.rider/);
  for (const role of ["customer", "merchant", "rider"]) {
    // The name under the icon is the one the web says, and no language changes it.
    const folder = new URL(`rider-companion/android/app/src/${role}/res/`, ROOT);
    assert.match(readFileSync(new URL("values/app.xml", folder), "utf8"), new RegExp(`name="app_name" translatable="false">${ANDROID_APPS[role].name}<`));
    const agent = `${PHONE.replace("1.3.1", "1.4.0")} OmniDropRole/${role}`;
    assert.equal(appRoleOf(agent), role);
    const verifier = randomBytes(32).toString("base64url");
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    const { body } = await call({ action: "start", challenge }, { from: newIp(), headers: { "user-agent": agent } });
    assert.equal(row(body.code).value.device, `Android 14; Pixel 7 · ${ANDROID_APPS[role].name}`);
  }
  ok("each app names itself when it asks for a link; v1.3.1 and Pi Browser have no fixed module");
}

// ===== Two redemptions crossed: one winner =====
{
  const p = await phone();
  await call({ action: "approve", code: p.code }, pi("ana"));
  let n = 0;
  controls.latency = () => (n += 1) % 3;
  const both = await Promise.all([p.redeem(), p.redeem(), p.redeem()]);
  controls.latency = null;
  assert.equal(both.filter((a) => a.cookie).length, 1);
  ok("crossed redemptions give one session");
}
{
  const p = await phone();
  let n = 0;
  controls.latency = () => (n += 1) % 3;
  const both = await Promise.all(["ana", "beto"].map((uid) => call({ action: "approve", code: p.code }, pi(uid))));
  controls.latency = null;
  assert.deepEqual(both.map((a) => a.status).sort(), [200, 404]);
  assert.equal(row(p.code).value.uid, both[0].status === 200 ? "ana" : "beto");
  ok("crossed approvals keep the first account");
}

// ===== Five minutes =====
{
  const p = await phone(), q = await phone();
  await call({ action: "approve", code: q.code }, pi("ana"));
  await later(5 * 60_000 + 1000, async () => {
    assert.equal((await call({ action: "approve", code: p.code }, pi("ana"))).status, 404);
    assert.equal((await q.redeem()).status, 404);
  });
  ok("after 5 minutes it can be neither confirmed nor used");
  row(p.code).updated_at = new Date(Date.now() - 11 * 60_000).toISOString();
  db.omnidrop_shared_state.push({ key: "platform_config", value: {}, updated_at: "2020-01-01T00:00:00.000Z" });
  await phone();
  assert.equal(row(p.code), undefined);
  assert.ok(db.omnidrop_shared_state.some((item) => item.key === "platform_config"));
  ok("old codes are cleaned and nothing else is");
}

// ===== Accounts =====
{
  const user = account("caro");
  const p = await phone();
  await call({ action: "approve", code: p.code }, pi("caro"));
  user.verification_status = "suspended";
  const refused = await p.redeem();
  assert.deepEqual([refused.status, refused.cookie], [403, null]);
  ok("an account suspended after the yes gets no session");
  user.verification_status = "pi_verified";
  user.session_valid_after = new Date(Date.now() + 1).toISOString();
  assert.equal((await p.redeem()).status, 404);
  ok("signing out on every device cancels a code not used yet");
}
{
  const user = account("dani");
  const p = await phone();
  await call({ action: "approve", code: p.code }, pi("dani"));
  const token = cookieOf(await p.redeem());
  const q = await phone();
  const chained = await call({ action: "approve", code: q.code }, { headers: { cookie: `omnidrop_session=${token}` } });
  assert.deepEqual([chained.status, chained.body.reason], [403, "pi_browser_required"]);
  ok("a session of the app cannot link another phone");
  await later(13 * 3600_000, async () => {
    assert.equal((await me(token)).status, 200);
    for (const role of ["admin", "moderator", "support"]) {
      user.role = role;
      assert.equal((await me(token)).status, 401);
      const denied = await shared.resolveActor(new Request("https://omnidrop.example/x", { headers: { cookie: `omnidrop_session=${token}` } }), (await import(FAKE)).getSupabaseAdminClient());
      assert.equal(denied.response.status, 401);
    }
    user.role = "customer";
  });
  ok("customers stay signed in; the staff confirms again every 12 hours");
  await later(31 * 24 * 3600_000, async () => assert.equal((await me(token)).status, 401));
  ok("the session ends after 30 days");
  user.session_valid_after = new Date(Date.now() + 1000).toISOString();
  assert.equal((await me(token)).status, 401);
  ok("signing out on every device closes the app too");
}

// ===== The GPS credential stays apart =====
{
  const p = await phone();
  const token = randomBytes(32).toString("base64url");
  const refused = await call({ action: "approve", code: p.code }, { headers: { authorization: `Bearer ${token}` } });
  assert.equal(refused.status, 401);
  await call({ action: "approve", code: p.code }, pi("ana"));
  const answer = await p.redeem();
  assert.ok(!/device|gps|credential/i.test(answer.text));
  assert.equal(db.omnidrop_rider_locations.length, 0);
  ok("a GPS credential confirms nothing, and linking creates none");
}

// ===== Limits and failures =====
{
  const p = await phone();
  let last;
  for (let i = 0; i < 13; i += 1) last = await call({ action: "preview", code: "ZZZZZZ" }, pi("beto"));
  assert.equal(last.status, 429);
  ok("guessing codes is limited per account");
  controls.fail.push({ table: "omnidrop_shared_state", op: "select" });
  assert.equal((await p.redeem()).status, 503);
  assert.equal((await p.redeem()).body.status, "pending");
  ok("a database failure does not spend the code");
  const from = newIp();
  for (let i = 0; i < 21; i += 1) last = await call({ action: "start", challenge: p.challenge }, { from });
  assert.equal(last.status, 429);
  assert.equal((await call({ action: "start", challenge: "short" }, { from: newIp() })).status, 422);
  assert.equal((await call({ action: "other" })).status, 422);
  ok("asking for codes is limited per address, and bad requests are refused");
}

// ===== Testnet only (R6) =====
// The environment is fixed when the modules load: each one runs in its own process.
for (const env of ["pi_mainnet", "demo_local"]) {
  const run = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", fileURLToPath(import.meta.url), env], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  ok(`${env}: no code and no session`);
}

console.log(`\n${checks} checks passed`);
