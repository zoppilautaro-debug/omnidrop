// R6 check: demo key only on demo_local, no new order on Mainnet, payment
// still required on Testnet, and the database health check (admin only,
// tables + later columns + SQL functions). Each environment runs in its own
// process (the environment is read once when the modules load).
// Run from the project root: node --no-warnings --experimental-strip-types <this file>
import { spawnSync } from "node:child_process";
import { register } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const ENV = process.argv[2];
if (!ENV) {
  let total = 0;
  for (const env of ["demo_local", "pi_testnet", "pi_mainnet"]) {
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
process.env.OMNIDROP_SYNC_TOKEN = "demo-key"; // loaded, and NOT turned off with OMNIDROP_DEMO_SYNC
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
const orders = await import(`${ROOT}app/api/orders/route.ts`);
const sharedState = await import(`${ROOT}app/api/shared-state/route.ts`);
const health = await import(`${ROOT}app/api/health/supabase/route.ts`);

db.omnidrop_users.push(
  { pi_uid: "uid-cust", username: "buyer", role: "customer", actor_id: null, verification_status: "pi_verified" },
  { pi_uid: "uid-shop", username: "shop", role: "merchant", actor_id: "greenleaf", verification_status: "pi_verified" },
  { pi_uid: "uid-mod", username: "mod", role: "moderator", actor_id: null, verification_status: "pi_verified" },
  { pi_uid: "uid-admin", username: "founder", role: "admin", actor_id: null, verification_status: "pi_verified" },
);
const users = Object.fromEntries(db.omnidrop_users.map((user) => [user.username, user.pi_uid]));
async function call(handler, path, who, body, method = "GET") {
  const headers = { "content-type": "application/json" };
  if (who === "demo-key") headers[shared.SYNC_TOKEN_HEADER] = "demo-key";
  else if (who) {
    headers.authorization = `Bearer ${shared.signSession({ uid: users[who], username: who, exp: Math.floor(Date.now() / 1000) + 3600 })}`;
  }
  const response = await handler(
    new Request(`https://omnidrop.example${path}`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) }),
  );
  return { status: response.status, body: await response.json() };
}
const results = [];
const ok = (label) => results.push(`ok  [${ENV}] ${label}`);
const expect = (res, status, reason) =>
  assert.deepEqual([res.status, res.body.reason], [status, reason], JSON.stringify(res.body));
let seq = 0;
const CODES = { pickupPin: "1234", deliveryPin: "5678" };
const order = (fields = {}) => ({
  id: `OD-${6000000 + ++seq}`,
  storeId: "greenleaf",
  customer: "@buyer",
  address: "Centro",
  items: "gl-1:1:1.2",
  total: 1.7,
  status: "new",
  claimed: false,
  pickedUp: false,
  createdAt: Date.now(),
  events: [],
  ...fields,
});
const mandado = () => order({ storeId: "courier-express", items: "", total: 0.4, isCourier: true, status: "ready" });

if (ENV === "demo_local") {
  let res = await call(orders.GET, "/api/orders", "demo-key");
  assert.equal(res.status, 200, JSON.stringify(res.body));
  ok("demo key accepted on the local demo -> 200");
  res = await call(orders.POST, "/api/orders", "demo-key", { order: order(), secrets: CODES }, "POST");
  assert.equal(res.status, 201, JSON.stringify(res.body));
  ok("demo key creates a demo order (no payment in the local demo) -> 201");
  res = await call(health.GET, "/api/health/supabase", "demo-key");
  assert.equal(res.status, 200, JSON.stringify(res.body));
  ok("health check with the demo key on the local demo -> 200");
  res = await call(orders.POST, "/api/orders", "buyer", { order: order(), secrets: CODES }, "POST");
  assert.equal(res.status, 201, JSON.stringify(res.body));
  ok("Pi session in the local demo: store order without payment -> 201 (unchanged)");
  const close = await call(sharedState.PATCH, "/api/shared-state", "demo-key", {
    key: "merchant_operations", sections: { hoursAction: { storeId: "greenleaf", type: "close" } },
  }, "PATCH");
  assert.equal(close.status, 200);
  expect(await call(orders.POST, "/api/orders", "buyer", { order: order(), secrets: CODES }, "POST"), 422, "store_paused");
  ok("HOR-1 direct creation rejects closed stores in demo mode");
}

if (ENV === "pi_testnet" || ENV === "pi_mainnet") {
  expect(await call(orders.GET, "/api/orders", "demo-key"), 503, "sync_disabled");
  ok("C6 demo key loaded and not turned off -> 503 sync_disabled on /api/orders");
  expect(
    await call(sharedState.PATCH, "/api/shared-state", "demo-key", { key: "platform_config", sections: { piExchangeRate: 1 } }, "PATCH"),
    503,
    "sync_disabled",
  );
  ok("C6 demo key changes the Pi rate -> 503 sync_disabled");
  expect(await call(orders.POST, "/api/orders", "demo-key", { order: order(), secrets: CODES }, "POST"), 503, "sync_disabled");
  ok("C6 demo key creates an unpaid order -> 503 sync_disabled");
  expect(await call(health.GET, "/api/health/supabase", "demo-key"), 503, "sync_disabled");
  ok("C6 demo key on the health check -> 503 sync_disabled");
}

if (ENV === "pi_testnet") {
  expect(await call(orders.POST, "/api/orders", "buyer", { order: order(), secrets: CODES }, "POST"), 402, "payment_required");
  ok("M4 store order without payment on Testnet -> 402 payment_required (unchanged)");
  expect(await call(orders.POST, "/api/orders", "buyer", { order: mandado(), secrets: CODES }, "POST"), 402, "courier_quote_required");
  ok("mandado without quote on Testnet -> 402 courier_quote_required (unchanged)");

  // ----- B3: health check, admin only -----
  expect(await call(health.GET, "/api/health/supabase", null), 401, "unauthorized");
  ok("B3 health check without session -> 401");
  for (const who of ["buyer", "shop", "mod"]) {
    expect(await call(health.GET, "/api/health/supabase", who), 403, "role_forbidden");
    ok(`B3 health check as ${who} -> 403 role_forbidden`);
  }
  let res = await call(health.GET, "/api/health/supabase", "founder");
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual([res.body.ok, res.body.allColumnsReady, res.body.allFunctionsReady, res.body.missing], [true, true, true, []]);
  assert.ok(res.body.columns.some((item) => item.column === "rider_shift" && item.state === "ok"));
  assert.match(res.body.manualChecks[0], /omnidrop_payments_live_quote_idx/);
  assert.equal(JSON.stringify(res.body).includes("demo-key"), false);
  ok("B3 admin, database up to date -> ok, every column and function present, unique index listed to check by hand");

  controls.missingColumns = new Set(["omnidrop_users.rider_shift", "omnidrop_users.rider_device_seen_at", "omnidrop_users.rider_device_id"]);
  res = await call(health.GET, "/api/health/supabase", "founder");
  assert.equal(res.body.ok, false);
  assert.deepEqual(res.body.missing, [
    "Falta el SQL del Bloque 7C: columna rider_device_id en omnidrop_users.",
    "Falta el SQL del Bloque 7D: columna rider_shift en omnidrop_users.",
    "Falta el SQL del Bloque 7D: columna rider_device_seen_at en omnidrop_users.",
  ]);
  ok("B3 7C/7D SQL not run -> each missing column named with its block, in Spanish");
  controls.missingColumns = new Set();

  controls.missingFunctions = new Set(["omnidrop_quote_use"]);
  res = await call(health.GET, "/api/health/supabase", "founder");
  assert.deepEqual([res.body.ok, res.body.allFunctionsReady, res.body.missing], [false, false, ["Falta el SQL del R3: función omnidrop_quote_use."]]);
  ok("B3 R3 function missing -> 'Falta el SQL del R3: función omnidrop_quote_use.'");
  controls.missingFunctions = new Set();

  const quotesBefore = JSON.stringify(db.omnidrop_quotes);
  const secretsBefore = JSON.stringify(db.omnidrop_order_secrets);
  await call(health.GET, "/api/health/supabase", "founder");
  assert.equal(JSON.stringify(db.omnidrop_quotes), quotesBefore);
  assert.equal(JSON.stringify(db.omnidrop_order_secrets), secretsBefore);
  ok("B3 the function checks change nothing in the database");

  const payments = db.omnidrop_payments;
  delete db.omnidrop_payments;
  res = await call(health.GET, "/api/health/supabase", "founder");
  assert.equal(res.body.allTablesReady, false);
  assert.ok(res.body.missing.includes("Falta la tabla omnidrop_payments."));
  db.omnidrop_payments = payments;
  ok("B3 a missing table -> 'Falta la tabla omnidrop_payments.'");

  controls.fail.push({ table: "omnidrop_quotes" });
  controls.fail.push({ table: "omnidrop_quotes" });
  res = await call(health.GET, "/api/health/supabase", "founder");
  assert.equal(res.body.ok, false);
  ok("B3 a temporary error while checking -> not reported as ready");
}

if (ENV === "pi_mainnet") {
  for (const who of ["buyer", "founder"]) {
    expect(await call(orders.POST, "/api/orders", who, { order: order(), secrets: CODES }, "POST"), 403, "mainnet_blocked");
    expect(await call(orders.POST, "/api/orders", who, { order: mandado(), secrets: CODES }, "POST"), 403, "mainnet_blocked");
    ok(`M4 Mainnet: store order and mandado by ${who} -> 403 mainnet_blocked`);
  }
  assert.equal(db.omnidrop_orders.length, 0);
  ok("M4 Mainnet: nothing was created");

  // Mainnet can be explored with a Pi session, and every payment route stays closed.
  const config = await import(`${ROOT}lib/system-config.ts`);
  assert.deepEqual([config.isMainnetBlocked(), config.isTestnetEnv(), config.usesOwnPiLogin()], [true, false, true]);
  const session = await import(`${ROOT}app/api/session/route.ts`);
  const signedIn = await call(session.GET, "/api/session", "buyer");
  assert.deepEqual([signedIn.status, signedIn.body.user.role], [200, "customer"]);
  ok("Mainnet: a verified Pi session works, to explore the app");
  for (const name of ["approve", "complete"]) {
    const route = await import(`${ROOT}app/api/pi/${name}/route.ts`);
    for (const who of ["buyer", "founder"]) {
      expect(await call(route.POST, `/api/pi/${name}`, who, { paymentId: "pay-1", txid: "tx-1", quoteId: "q-1", orders: [] }, "POST"), 403, "payments_disabled");
    }
  }
  assert.equal(db.omnidrop_payments.length + db.omnidrop_orders.length, 0);
  ok("Mainnet: with that session, approve and complete -> 403 payments_disabled and nothing is written");
}

console.log(results.join("\n"));
console.log(`${results.length} checks passed`);
