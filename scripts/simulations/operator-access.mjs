// Testnet operator access, using signed test sessions and in-memory Supabase.
import { scryptSync } from "node:crypto";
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
const { pilotAccounts } = await import(`${ROOT}app/api/operator-access/pilot.ts`);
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
const pin = "simulation-only-password";
const login = { action: "login", level: "owner", module: "merchant", username: "@greenleaf", pin };
assert.equal((await submit(null, login)).status, 401);
assert.equal((await submit("admin", { ...login, pin: "1234" })).status, 403);
assert.equal(pilotAccounts.size, 7);
checks++;
for (const [username, pilot] of pilotAccounts) {
  // Synthetic secrets for this isolated process only.
  pilot.hash = scryptSync(pin, pilot.salt, 32).toString("hex");
  const body = { ...login, username: "@" + username, module: pilot.module };
  assert.equal((await submit("visitor", body)).status, 403);
  const result = await submit("admin", body);
  assert.equal(result.status, 200);
  assert.equal(result.body.actorId, pilot.actorId);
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
  const application = { ...login, module, level, action: "register", name: "Test applicant", detail: "Pilot area",
    uid: "forged", username: "@forged", status: "approved", actorId };
  assert.equal((await submit(uid, application)).status, 201);
  assert.equal((await submit(uid, application)).status, 409);
  const row = db.omnidrop_shared_state.find((item) => item.key === `operator_request:${module}:${uid}`).value;
  assert.deepEqual([row.status, row.uid, row.username, row.actorId], ["pending", uid, uid, undefined]);
  assert.ok(!JSON.stringify(row).includes(pin));
  const credentials = { ...login, module, level, username: "@" + uid };
  assert.equal((await submit(uid, credentials)).status, 403);
  Object.assign(user, { role: module, actor_id: actorId });
  assert.equal((await submit(uid, credentials)).status, 403);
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
controls.fail.push({ table: "omnidrop_shared_state", op: "insert" });
assert.equal((await submit("visitor", { ...login, action: "register", name: "Test", detail: "Test" })).status, 503);
checks++;
console.log(`${checks} checks passed`);
