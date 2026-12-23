// Merchant and Rider sign-ups reviewed from /admin: who may read and decide,
// no hash or key in any answer, approval that really opens the login, and
// failures or conflicts that never leave access without an approval.
// Each environment runs in its own process (it is read once at load).
// Run from the project root: node --no-warnings --experimental-strip-types <this file>
import { spawnSync } from "node:child_process";
import { register } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const ENV = process.argv[2];
if (!ENV) {
  let total = 0;
  for (const env of ["demo_local", "pi_mainnet", "pi_testnet"]) {
    const run = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", fileURLToPath(import.meta.url), env], {
      encoding: "utf8",
    });
    process.stdout.write(run.stdout);
    if (run.status !== 0) {
      process.stderr.write(run.stderr);
      process.exit(1);
    }
    total += Number(/(\d+) checks passed/.exec(run.stdout)?.[1] ?? 0);
  }
  console.log(`\n${total} checks passed`);
  process.exit(0);
}

process.env.NEXT_PUBLIC_OMNIDROP_ENV = ENV;
process.env.OMNIDROP_SESSION_SECRET = "only-for-this-local-check";
process.env.OMNIDROP_SYNC_TOKEN = "demo-key";
delete process.env.OMNIDROP_DEMO_SYNC;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;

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
const requests = await import(`${ROOT}app/api/admin/operator-requests/route.ts`);
const access = await import(`${ROOT}app/api/operator-access/route.ts`);

const URL_REVIEW = "/api/admin/operator-requests";
const PIN = "simulation-only-password";
const exp = () => Math.floor(Date.now() / 1000) + 3600;
async function call(handler, path, uid, body) {
  const headers = { "content-type": "application/json" };
  if (uid === "demo-key") headers[shared.SYNC_TOKEN_HEADER] = "demo-key";
  else if (uid) headers.authorization = `Bearer ${shared.signSession({ uid, username: uid, exp: exp() })}`;
  const response = await handler(
    new Request(`https://omnidrop.example${path}`, {
      method: body ? "POST" : "GET",
      headers,
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
  );
  return { status: response.status, body: await response.json() };
}
const list = (uid = "founder") => call(requests.GET, URL_REVIEW, uid);
/** The rate limit counts by reviewer: the last part uses another admin. */
let reviewer = "founder";
const review = (body, uid = reviewer) => call(requests.POST, URL_REVIEW, uid, body);
const approve = (module, uid, actorId) => review({ module, uid, decision: "approve", actorId });
const reject = (module, uid) => review({ module, uid, decision: "reject" });
const apply = (module, uid, level = "owner") =>
  call(access.POST, "/api/operator-access", uid, {
    action: "register", module, level, pin: PIN, name: `Person ${uid}`, detail: "Pilot area",
  });
const login = (module, uid, level = "owner") =>
  call(access.POST, "/api/operator-access", uid, { action: "login", module, level, pin: PIN, username: `@${uid}` });

function account(uid, role = "customer", actor_id = null) {
  const row = { pi_uid: uid, username: uid, role, actor_id, verification_status: "pi_verified" };
  db.omnidrop_users.push(row);
  return row;
}
const stored = (module, uid) => db.omnidrop_shared_state.find((row) => row.key === `operator_request:${module}:${uid}`);
const expect = (res, status, reason) =>
  assert.deepEqual([res.status, res.body.reason], [status, reason], JSON.stringify(res.body));
let checks = 0;
const ok = (label) => {
  checks += 1;
  console.log(`ok  [${ENV}] ${label}`);
};
account("founder", "admin");

if (ENV !== "pi_testnet") {
  account("applicant");
  db.omnidrop_shared_state.push({
    key: "operator_request:merchant:applicant",
    value: { uid: "applicant", module: "merchant", username: "applicant", level: "owner", status: "pending" },
    updated_at: "2026-12-01T00:00:00.000Z",
  });
  expect(await list(), 403, "testnet_only");
  expect(await approve("merchant", "applicant", "greenleaf"), 403, "testnet_only");
  assert.equal(stored("merchant", "applicant").value.status, "pending");
  ok("even the Propietario cannot read or approve outside the Testnet pilot -> 403");
} else {
  // --- Who may call it ----------------------------------------------------
  const maria = account("maria");
  assert.equal((await apply("merchant", "maria")).status, 201);
  for (const [uid, role, actorId] of [
    ["buyer", "customer"], ["shop", "merchant", "cornerrx"], ["courier", "rider", "rider-demo-002"],
    ["mod", "moderator"], ["helper", "support"],
  ]) {
    account(uid, role, actorId ?? null);
    expect(await list(uid), 403, "role_forbidden");
    expect(await review({ module: "merchant", uid: "maria", decision: "approve", actorId: "greenleaf" }, uid), 403, "role_forbidden");
  }
  expect(await list(null), 401, "unauthorized");
  expect(await list("demo-key"), 503, "sync_disabled");
  account("fired", "admin").verification_status = "suspended";
  expect(await list("fired"), 403, "suspended");
  assert.deepEqual([stored("merchant", "maria").value.status, maria.role], ["pending", "customer"]);
  ok("only a live admin session: customer, merchant, rider, moderator, support, demo key and no session are refused");

  // --- What it shows ------------------------------------------------------
  db.omnidrop_shared_state.push(
    { key: "platform_config", value: { treasuryReservePercent: 7 }, updated_at: "2026-12-01T00:00:00.000Z" },
    { key: "operator_request:rider:other", value: { uid: "someone-else", module: "rider", status: "pending" }, updated_at: "2026-12-01T00:00:00.000Z" },
  );
  const secrets = stored("merchant", "maria").value;
  assert.ok(secrets.salt && secrets.hash);
  let res = await list();
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const raw = JSON.stringify(res.body);
  for (const hidden of [secrets.salt, secrets.hash, PIN, "salt", "hash", "treasury"]) assert.ok(!raw.includes(hidden), hidden);
  assert.deepEqual(res.body.requests, [{
    module: "merchant", uid: "maria", username: "maria", level: "owner", name: "Person maria", detail: "Pilot area",
    status: "pending", submittedAt: secrets.submittedAt, actorId: null, reviewedAt: null, reviewedBy: null,
  }]);
  assert.deepEqual(res.body.links.map((link) => [link.module, link.actorId, link.username]).sort(), [
    ["merchant", "cornerrx", "shop"], ["rider", "rider-demo-002", "courier"],
  ]);
  ok("the list has the applicant's data and the current links, never a salt, hash, key or other shared state");

  // --- Approve ------------------------------------------------------------
  expect(await login("merchant", "maria"), 403, "access_denied");
  for (const body of [
    { module: "admin", uid: "maria", decision: "approve", actorId: "greenleaf" },
    { module: "merchant", uid: "maria", decision: "delete", actorId: "greenleaf" },
    { module: "merchant", uid: "maria:x", decision: "approve", actorId: "greenleaf" },
  ]) expect(await review(body), 422, "invalid_request");
  for (const actorId of [undefined, "", "no-such-store", "rider-demo-001"]) {
    expect(await approve("merchant", "maria", actorId), 422, "invalid_actor");
  }
  expect(await approve("rider", "maria", "rider-demo-001"), 404, "request_not_found");
  assert.deepEqual([maria.role, maria.actor_id, stored("merchant", "maria").value.status], ["customer", null, "pending"]);
  ok("a wrong role, decision, store or a missing request changes nothing");

  res = await approve("merchant", "maria", "greenleaf");
  assert.deepEqual([res.status, res.body], [200, { ok: true, status: "approved", actorId: "greenleaf" }]);
  const saved = stored("merchant", "maria");
  assert.deepEqual(
    [saved.value.status, saved.value.actorId, saved.value.reviewedBy, saved.updated_by, maria.role, maria.actor_id],
    ["approved", "greenleaf", "founder", "pi:founder", "merchant", "greenleaf"],
  );
  assert.deepEqual([saved.value.salt, saved.value.hash], [secrets.salt, secrets.hash]);
  res = await login("merchant", "maria");
  assert.deepEqual([res.status, res.body.actorId, res.body.role], [200, "greenleaf", "merchant"], JSON.stringify(res.body));
  ok("approve links the account and its own key opens the store, with no table edited by hand");

  expect(await approve("merchant", "maria", "cornerrx"), 409, "already_reviewed");
  expect(await reject("merchant", "maria"), 409, "already_reviewed");
  assert.equal((await approve("merchant", "maria", "greenleaf")).status, 200);
  assert.equal(maria.actor_id, "greenleaf");
  ok("an approved request is not moved to another store nor rejected; repeating the same approval is harmless");

  account("nico");
  await apply("merchant", "nico", "employee");
  assert.equal((await approve("merchant", "nico", "greenleaf")).status, 200);
  assert.equal((await login("merchant", "nico", "employee")).body.level, "employee");
  expect(await login("merchant", "nico", "owner"), 403, "access_denied");
  ok("an employee can share the owner's store and still enters only as employee");

  // --- Riders -------------------------------------------------------------
  const leo = account("leo");
  await apply("rider", "leo");
  expect(await approve("rider", "leo", "greenleaf"), 422, "invalid_actor");
  expect(await approve("rider", "leo", "rider-demo-002"), 409, "rider_taken");
  assert.deepEqual([leo.role, stored("rider", "leo").value.status], ["customer", "pending"]);
  assert.equal((await approve("rider", "leo", "rider-demo-001")).status, 200);
  assert.equal((await login("rider", "leo")).body.actorId, "rider-demo-001");
  ok("a rider gets a free rider profile, never one another account already uses");

  // --- Reject -------------------------------------------------------------
  const ana = account("ana");
  await apply("merchant", "ana");
  assert.deepEqual((await reject("merchant", "ana")).body, { ok: true, status: "rejected" });
  assert.deepEqual([stored("merchant", "ana").value.status, ana.role, ana.actor_id], ["rejected", "customer", null]);
  expect(await login("merchant", "ana"), 403, "access_denied");
  expect(await apply("merchant", "ana"), 409, "already_registered");
  expect(await reject("merchant", "ana"), 409, "already_reviewed");
  assert.equal((await approve("merchant", "ana", "risebake")).status, 200);
  assert.equal((await login("merchant", "ana")).status, 200);
  ok("a rejected request opens nothing, and can still be approved because the applicant cannot send another");

  // --- Accounts that must not change --------------------------------------
  await apply("merchant", "founder");
  expect(await approve("merchant", "founder", "greenleaf"), 409, "role_conflict");
  assert.deepEqual([db.omnidrop_users[0].role, db.omnidrop_users[0].actor_id], ["admin", null]);
  await apply("rider", "maria");
  expect(await approve("rider", "maria", "rider-demo-001"), 409, "role_conflict");
  assert.deepEqual([maria.role, maria.actor_id], ["merchant", "greenleaf"]);
  await apply("merchant", "shop");
  expect(await approve("merchant", "shop", "greenleaf"), 409, "already_linked");
  assert.equal((await approve("merchant", "shop", "cornerrx")).status, 200);
  const sus = account("sus");
  await apply("merchant", "sus");
  sus.verification_status = "suspended";
  expect(await approve("merchant", "sus", "greenleaf"), 409, "user_suspended");
  assert.equal(sus.role, "customer");
  await apply("merchant", "buyer");
  db.omnidrop_users.splice(db.omnidrop_users.findIndex((row) => row.pi_uid === "buyer"), 1);
  expect(await approve("merchant", "buyer", "greenleaf"), 409, "user_not_found");
  ok("the founder's own admin account, operators with another role or store, suspended and missing accounts are never changed");

  // --- Failures and simultaneous reviews ----------------------------------
  const eva = account("eva");
  await apply("merchant", "eva");
  const before = JSON.stringify(stored("merchant", "eva").value);
  controls.fail.push({ table: "omnidrop_users", op: "update" });
  expect(await approve("merchant", "eva", "pawsome"), 503, "requests_unavailable");
  assert.deepEqual([JSON.stringify(stored("merchant", "eva").value), eva.role], [before, "customer"]);
  controls.fail.push({ table: "omnidrop_shared_state", op: "update" });
  expect(await approve("merchant", "eva", "pawsome"), 503, "requests_unavailable");
  assert.deepEqual([JSON.stringify(stored("merchant", "eva").value), eva.role], [before, "customer"]);
  ok("if either write fails the request stays pending and the account keeps its role");

  // The account write and the way back both fail: approved on paper, with no access until it is approved again.
  controls.fail.push({ table: "omnidrop_users", op: "update" });
  const half = approve("merchant", "eva", "pawsome");
  while (stored("merchant", "eva").value.status !== "approved") await Promise.resolve();
  controls.fail.push({ table: "omnidrop_shared_state", op: "update" });
  expect(await half, 503, "requests_unavailable");
  assert.deepEqual([stored("merchant", "eva").value.status, eva.role], ["approved", "customer"]);
  expect(await login("merchant", "eva"), 403, "access_denied");
  assert.equal((await approve("merchant", "eva", "pawsome")).status, 200);
  assert.equal((await login("merchant", "eva")).status, 200);
  ok("an approval left halfway gives no access, and approving again completes it");

  account("partner", "admin");
  reviewer = "partner";
  const gil = account("gil");
  await apply("merchant", "gil");
  stored("merchant", "gil").updated_at = "2026-12-01T00:00:00.000Z";
  const both = await Promise.all([approve("merchant", "gil", "pawsome"), reject("merchant", "gil")]);
  assert.deepEqual(both.map((item) => item.status).sort(), [200, 409], JSON.stringify(both));
  const approved = both[0].status === 200;
  assert.deepEqual(
    [stored("merchant", "gil").value.status, gil.role],
    approved ? ["approved", "merchant"] : ["rejected", "customer"],
  );
  ok("approve and reject at the same moment: one wins and the account matches it");

  controls.fail.push({ table: "omnidrop_shared_state", op: "select" });
  expect(await list(), 503, "requests_unavailable");
  controls.fail.push({ table: "omnidrop_users", op: "select" });
  expect(await list(), 503, "users_store_unavailable");
  let limited;
  for (let index = 0; index < 40 && limited?.status !== 429; index += 1) limited = await reject("merchant", "nobody");
  expect(limited, 429, "rate_limited");
  ok("an unreadable table answers 503, never an empty list; reviews have a rate limit");
}
console.log(`${checks} checks passed`);
