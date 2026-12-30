// Merchant and Rider sign-ups reviewed from /admin: who may read and decide,
// no hash or key in any answer, approval that really opens the login,
// revocation that closes it at once, the 20 rider slots, and failures or
// conflicts that never leave access without an approval.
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

const { db, controls, getSupabaseAdminClient } = await import(FAKE);
const shared = await import(`${ROOT}app/api/orders/shared.ts`);
const requests = await import(`${ROOT}app/api/admin/operator-requests/route.ts`);
const access = await import(`${ROOT}app/api/operator-access/route.ts`);
const orders = await import(`${ROOT}app/api/orders/route.ts`);
const { DEMO_RIDERS } = await import(`${ROOT}lib/omnidrop/data.ts`);

const URL_REVIEW = "/api/admin/operator-requests";
const PIN = "Simulation-only-1";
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
const revoke = (module, uid) => review({ module, uid, decision: "revoke" });
/** The merchants here work in a store that already exists: an owner has its own one (own-stores.mjs). */
const levelOf = (module) => (module === "merchant" ? "employee" : "owner");
const apply = (module, uid, level = levelOf(module)) =>
  call(access.POST, "/api/operator-access", uid, {
    action: "register", module, level, pin: PIN, name: `Person ${uid}`, detail: "Pilot area",
    city: "Test city", email: `${uid}@example.com`, contact: "+54 223 555-0100", terms: true, consent: true,
  });
const login = (module, uid, level = levelOf(module)) =>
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
  const shop = account("shop", "merchant", "cornerrx");
  expect(await revoke("merchant", "shop"), 403, "testnet_only");
  assert.deepEqual([shop.role, shop.actor_id], ["merchant", "cornerrx"]);
  ok("even the Propietario cannot read, approve or revoke outside the Testnet pilot -> 403");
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
    expect(await review({ module: "rider", uid: "courier", decision: "revoke" }, uid), 403, "role_forbidden");
  }
  expect(await list(null), 401, "unauthorized");
  expect(await list("demo-key"), 503, "sync_disabled");
  account("fired", "admin").verification_status = "suspended";
  expect(await list("fired"), 403, "suspended");
  assert.deepEqual([stored("merchant", "maria").value.status, maria.role], ["pending", "customer"]);
  assert.equal(db.omnidrop_users.find((row) => row.pi_uid === "courier").role, "rider");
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
    module: "merchant", uid: "maria", username: "maria", level: "employee", name: "Person maria", detail: "Pilot area",
    city: "Test city", email: "maria@example.com", contact: "+54 223 555-0100", termsAt: secrets.termsAt, termsVersion: secrets.termsVersion,
    status: "pending", submittedAt: secrets.submittedAt, actorId: null, reviewedAt: null, reviewedBy: null, own: false, store: null,
  }]);
  assert.deepEqual(res.body.links.map((link) => [link.module, link.actorId, link.username]).sort(), [
    ["merchant", "cornerrx", "shop"], ["rider", "rider-demo-002", "courier"],
  ]);
  assert.ok(secrets.termsAt && secrets.termsVersion);
  ok("the list has the applicant's data and the current links, never a salt, hash, key or other shared state");
  db.omnidrop_shared_state.push({ key: "operator_request:rider:before", value: {
    uid: "before", username: "before", module: "rider", level: "owner", name: "Before", detail: "Test city, bike", salt: "00", hash: "00",
    status: "pending", submittedAt: "2026-12-20T00:00:00.000Z",
  }, updated_at: "2026-12-20T00:00:00.000Z" });
  const older = (await list()).body.requests.find((request) => request.uid === "before");
  assert.deepEqual([older.name, older.detail, older.email, older.contact, older.city, older.termsAt], ["Before", "Test city, bike", null, null, null, null]);
  db.omnidrop_shared_state = db.omnidrop_shared_state.filter((row) => row.key !== "operator_request:rider:before");
  ok("a sign-up from before the email, the phone and the city is still listed");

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
  await apply("merchant", "nico");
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

  // An owner approved with a sample store before own stores existed keeps it.
  const early = account("early", "merchant", "sparkgear");
  db.omnidrop_shared_state.push({ key: "operator_request:merchant:early", updated_at: "2026-12-20T00:00:00.000Z", value: {
    ...secrets, uid: "early", username: "early", level: "owner", status: "approved", actorId: "sparkgear",
  } });
  assert.equal((await login("merchant", "early", "owner")).body.actorId, "sparkgear");
  const kept = (await list()).body.requests.find((request) => request.uid === "early");
  assert.deepEqual([kept.own, kept.store, kept.actorId, kept.status], [false, null, "sparkgear", "approved"]);
  assert.equal((await revoke("merchant", "early")).status, 200);
  assert.deepEqual([early.role, early.actor_id], ["customer", null]);
  expect(await approve("merchant", "early"), 422, "invalid_actor");
  assert.equal((await approve("merchant", "early", "sparkgear")).status, 200);
  assert.equal((await login("merchant", "early", "owner")).status, 200);
  ok("an owner linked to a sample store from before keeps working, and is closed and opened as always");

  // --- Revoke -------------------------------------------------------------
  account("third", "admin");
  reviewer = "third";
  const order = (id, storeId, rider = null, more = {}) => {
    const payload = {
      id, storeId, status: "ready", customer: "@someone", address: "Güemes 1234", items: "gl-1:1:1.2", total: 1.7,
      payment: { paymentId: "pay-1", txid: "tx-1", amountPi: 1.7 }, createdAt: Date.now(),
      events: [{ status: "new", actor: "@someone", timestamp: new Date().toISOString() }],
      ...(rider && { claimed: true, riderId: rider, claimedByRiderId: rider, claimedAt: 5 }), ...more,
    };
    const row = { ...shared.toColumns(payload, "seed"), customer_uid: "someone", updated_at: "u1" };
    db.omnidrop_orders.push(row);
    return row;
  };
  order("o-store", "greenleaf");
  const waiting = order("o-ride", "cornerrx", "rider-demo-001");
  const cooking = order("o-cooking", "cornerrx", "rider-demo-001", { status: "preparing" });
  const onTheWay = order("o-carried", "cornerrx", "rider-demo-001", { pickedUp: true });
  const done = order("o-done", "cornerrx", "rider-demo-001", { pickedUp: true, status: "delivered" });
  const another = order("o-other", "cornerrx", "rider-demo-002");
  const seen = async (uid) => (await call(orders.GET, "/api/orders", uid)).body.orders.map((order) => order.id);
  assert.deepEqual([await seen("maria"), (await seen("leo")).includes("o-carried")], [["o-store"], true]);

  assert.deepEqual((await revoke("merchant", "maria")).body, { ok: true, status: "revoked" });
  const gone = stored("merchant", "maria").value;
  assert.deepEqual(
    [maria.role, maria.actor_id, gone.status, gone.actorId, gone.reviewedBy, stored("merchant", "maria").updated_by],
    ["customer", null, "revoked", "greenleaf", "third", "pi:third"],
  );
  expect(await login("merchant", "maria"), 403, "access_denied");
  assert.deepEqual(await seen("maria"), []);
  assert.deepEqual((await list()).body.requests.find((item) => item.uid === "maria" && item.module === "merchant").status, "revoked");
  assert.equal((await login("merchant", "nico", "employee")).status, 200);
  ok("revoke closes the login and the store's orders at once, also with the session still open, and no other account of the store");

  expect(await revoke("merchant", "maria"), 409, "already_reviewed");
  expect(await reject("merchant", "maria"), 409, "already_reviewed");
  expect(await apply("merchant", "maria"), 409, "already_registered");
  assert.equal((await approve("merchant", "maria", "cornerrx")).status, 200);
  assert.equal((await login("merchant", "maria")).body.actorId, "cornerrx");
  ok("a revoked account cannot sign up again, but the Propietario can approve it again and its key still works");

  Object.assign(leo, { rider_device_id: "phone-1", rider_shift: { online: true, updatedAt: Date.now() } });
  const phone = () =>
    shared.resolveRiderDevice(
      new Request("https://omnidrop.example/api/rider-device/poll", {
        headers: { [shared.RIDER_DEVICE_HEADER]: shared.signRiderDevice({ kind: "rider_device", uid: "leo", riderId: "rider-demo-001", did: "phone-1" }) },
      }),
      getSupabaseAdminClient(),
    );
  assert.equal((await phone()).device?.riderId, "rider-demo-001");
  assert.equal((await revoke("rider", "leo")).status, 200);
  assert.deepEqual([leo.role, leo.actor_id, leo.rider_device_id, leo.rider_shift], ["customer", null, null, null]);
  assert.equal((await phone()).response.status, 403);
  assert.deepEqual(await seen("leo"), []);
  expect(await login("rider", "leo"), 403, "access_denied");
  ok("revoking a rider also ends its shift and unlinks its phone: no orders and no GPS");

  const freed = waiting.payload;
  assert.deepEqual(
    [waiting.claimed_by_rider_id, waiting.claimed_at, freed.claimed, freed.riderId, freed.claimedByRiderId, freed.claimedAt, waiting.updated_by],
    [null, null, false, undefined, undefined, undefined, "pi:third"],
  );
  assert.deepEqual([freed.status, freed.total, freed.payment.paymentId, freed.customer], ["ready", 1.7, "pay-1", "@someone"]);
  assert.deepEqual([freed.events.length, freed.events[1].status, freed.events[1].actor], [2, "reassigned", "admin_owner"]);
  assert.deepEqual(
    [freed.previousRiderAssignments.length, freed.previousRiderAssignments[0].riderId, freed.previousRiderAssignments[0].claimedAt],
    [1, "rider-demo-001", 5],
  );
  assert.deepEqual([cooking.claimed_by_rider_id, cooking.payload.claimed, cooking.payload.status], [null, false, "preparing"]);
  assert.ok((await seen("courier")).includes("o-ride"));
  assert.deepEqual(
    [onTheWay, done, another].map((row) => [row.claimed_by_rider_id, row.updated_at]),
    [["rider-demo-001", "u1"], ["rider-demo-001", "u1"], ["rider-demo-002", "u1"]],
  );
  ok("its orders not picked up yet are free for another rider; the ones on the way, delivered or of others do not change");

  // --- 20 rider slots -----------------------------------------------------
  assert.deepEqual([DEMO_RIDERS.length, new Set(DEMO_RIDERS.map((item) => item.id)).size], [20, 20]);
  assert.deepEqual([DEMO_RIDERS[0].id, DEMO_RIDERS[1].id, DEMO_RIDERS[19].id], ["rider-demo-001", "rider-demo-002", "rider-demo-020"]);
  const zoe = account("zoe");
  await apply("rider", "zoe");
  for (const actorId of ["rider-demo-000", "rider-demo-021", "rider-demo-20", "fleet-01"]) {
    expect(await approve("rider", "zoe", actorId), 422, "invalid_actor");
  }
  assert.equal((await approve("rider", "zoe", "rider-demo-020")).status, 200);
  assert.equal((await login("rider", "zoe")).body.actorId, "rider-demo-020");
  account("kim");
  await apply("rider", "kim");
  expect(await approve("rider", "kim", "rider-demo-020"), 409, "rider_taken");
  ok("20 rider slots, no more: the last one works and an invented one is refused");

  expect(await approve("rider", "kim", "rider-demo-001"), 409, "rider_taken");
  expect(await approve("rider", "leo", "rider-demo-003"), 409, "already_linked");
  assert.deepEqual([leo.role, stored("rider", "leo").value.status], ["customer", "revoked"]);
  assert.equal((await approve("rider", "leo", "rider-demo-001")).status, 200);
  assert.equal((await approve("rider", "kim", "rider-demo-003")).status, 200);
  ok("the slot of a revoked rider keeps its history: only the same account may have it back");

  // --- Accounts revoke must not touch, and the ones linked by hand --------
  reviewer = "partner";
  const boss = account("boss");
  await apply("merchant", "boss");
  assert.equal((await approve("merchant", "boss", "pawsome")).status, 200);
  Object.assign(boss, { role: "moderator", actor_id: null });
  assert.equal((await revoke("merchant", "boss")).status, 200);
  assert.deepEqual([boss.role, stored("merchant", "boss").value.status], ["moderator", "revoked"]);
  expect(await revoke("merchant", "founder"), 409, "already_reviewed");
  assert.equal(db.omnidrop_users[0].role, "admin");
  const hand = db.omnidrop_users.find((item) => item.pi_uid === "courier");
  expect(await revoke("merchant", "courier"), 404, "request_not_found");
  assert.equal(hand.role, "rider");
  assert.equal((await revoke("rider", "courier")).status, 200);
  assert.deepEqual([hand.role, hand.actor_id], ["customer", null]);
  expect(await revoke("rider", "courier"), 404, "request_not_found");
  expect(await revoke("rider", "nobody"), 404, "request_not_found");
  ok("revoke only takes away that role: the team keeps its own, and an account linked by hand can be closed too");

  // --- Failures -----------------------------------------------------------
  controls.fail.push({ table: "omnidrop_users", op: "update" });
  expect(await revoke("rider", "zoe"), 503, "requests_unavailable");
  assert.deepEqual([zoe.role, stored("rider", "zoe").value.status], ["rider", "approved"]);
  controls.fail.push({ table: "omnidrop_shared_state", op: "update" });
  expect(await revoke("rider", "zoe"), 503, "requests_unavailable");
  assert.deepEqual([zoe.role, zoe.actor_id, stored("rider", "zoe").value.status], ["customer", null, "approved"]);
  expect(await login("rider", "zoe"), 403, "access_denied");
  // An order it had taken cannot be freed: closed as well, and it is asked again until it works.
  const stuck = order("o-stuck", "cornerrx", "rider-demo-020");
  controls.fail.push({ table: "omnidrop_orders", op: "select" });
  expect(await revoke("rider", "zoe"), 503, "requests_unavailable");
  assert.deepEqual([zoe.role, stored("rider", "zoe").value.status, stuck.claimed_by_rider_id], ["customer", "approved", "rider-demo-020"]);
  controls.fail.push({ table: "omnidrop_orders", op: "update" });
  assert.equal((await revoke("rider", "zoe")).status, 200);
  assert.deepEqual([stored("rider", "zoe").value.status, stuck.claimed_by_rider_id], ["revoked", null]);
  controls.missingColumns.add("omnidrop_users.rider_device_id");
  assert.equal((await revoke("rider", "leo")).status, 200);
  controls.missingColumns.clear();
  assert.deepEqual([leo.role, leo.actor_id], ["customer", null]);
  ok("a revocation left halfway has already closed the access, and repeating it completes it; it works without the phone's columns");

  // Approve and revoke together, each query with its own delay (fixed seed: always the same crossings).
  const max = account("max");
  await apply("rider", "max");
  let seed = 7;
  const random = (top) => (seed = (seed * 48271) % 2147483647) % top;
  const endings = {};
  for (let round = 0; round < 1500; round += 1) {
    account(`pair-${round}`, "admin");
    Object.assign(max, { role: "customer", actor_id: null });
    Object.assign(stored("rider", "max"), { updated_at: "2026-12-01T00:00:00.000Z" });
    Object.assign(stored("rider", "max").value, { status: "approved", actorId: "rider-demo-007" });
    // One query in four is slow, so a whole review fits between two steps of the other.
    controls.latency = () => (random(4) === 0 ? 60 + random(120) : random(6));
    const [given, taken] = await Promise.all([
      review({ module: "rider", uid: "max", decision: "approve", actorId: "rider-demo-007" }, `pair-${round}`),
      review({ module: "rider", uid: "max", decision: "revoke" }, `pair-${round}`),
    ]);
    controls.latency = null;
    db.omnidrop_users.pop();
    const { status } = stored("rider", "max").value;
    const ending = `${max.role} ${status}`;
    const answers = `round ${round}: ${ending} (approve ${given.status}, revoke ${taken.status})`;
    // "customer approved" may happen: closed, and the list offers to link it again.
    assert.notEqual(ending, "rider revoked", answers);
    if (taken.status === 200 && given.status !== 200) assert.equal(ending, "customer revoked", answers);
    endings[ending] = (endings[ending] ?? 0) + 1;
  }
  assert.ok(endings["customer revoked"] > 20 && endings["rider approved"] > 20, JSON.stringify(endings));
  ok("approve and revoke at the same moment, in 1500 different orders: never a role without its approval");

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
