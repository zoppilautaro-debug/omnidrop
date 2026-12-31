// Etapa 2B: a cart put together in the Android app and paid in Pi Browser.
// The real routes (checkout-intents, quotes, approve, complete) with an in-memory
// Supabase and a simulated Pi API (no network, no real keys).
// Run from the project root: node --no-warnings --experimental-strip-types <this file>
import { register } from "node:module";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

process.env.NEXT_PUBLIC_OMNIDROP_ENV = process.argv[2] ?? "pi_testnet";
process.env.PI_API_KEY = "test-pi-key";
process.env.OMNIDROP_SESSION_SECRET = "only-for-this-local-check";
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

// --- Simulated Pi Platform API ------------------------------------------------
const pi = { payments: new Map(), calls: [], intercept: null };
globalThis.fetch = async (url, init = {}) => {
  const href = String(url);
  const base = "https://api.minepi.com/v2/payments/";
  if (!href.startsWith(base)) throw new Error("unexpected fetch " + href);
  if (init.headers?.Authorization !== "Key test-pi-key") {
    return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
  }
  const [rawId, action] = href.slice(base.length).split("/");
  const id = decodeURIComponent(rawId);
  pi.calls.push(`${action ?? "get"}:${id}`);
  const payment = pi.payments.get(id);
  if (!payment) return new Response(JSON.stringify({ error: "payment_not_found" }), { status: 404 });
  const override = await pi.intercept?.(action ?? "get", payment);
  if (override) return override;
  if (action === "approve") payment.status.developer_approved = true;
  if (action === "cancel") payment.status.cancelled = true;
  if (action === "complete") {
    const { txid } = JSON.parse(init.body);
    if (!payment.transaction || payment.transaction.txid !== txid) {
      return new Response(JSON.stringify({ error: "invalid_txid" }), { status: 400 });
    }
    payment.status.developer_completed = true;
  }
  return new Response(JSON.stringify(payment), { status: 200, headers: { "content-type": "application/json" } });
};
const piPayment = (id, amount, metadata, userUid = "uid-1") => {
  pi.payments.set(id, {
    identifier: id,
    user_uid: userUid,
    amount,
    memo: pricing.paymentMemo(metadata.orderIds ?? []),
    metadata,
    from_address: "",
    to_address: "",
    direction: "user_to_app",
    created_at: "2026-12-02T12:00:00Z",
    network: "Pi Testnet",
    status: {
      developer_approved: false,
      transaction_verified: false,
      developer_completed: false,
      cancelled: false,
      user_cancelled: false,
    },
    transaction: null,
  });
};
const sign = (id, txid) => {
  pi.payments.get(id).transaction = { txid, verified: true, _link: "" };
};

// --- App modules --------------------------------------------------------------
const { db, controls } = await import(FAKE);
const shared = await import(`${ROOT}app/api/orders/shared.ts`);
const pricing = await import(`${ROOT}lib/omnidrop/pricing.ts`);
const data = await import(`${ROOT}lib/omnidrop/data.ts`);
const approve = await import(`${ROOT}app/api/pi/approve/route.ts`);
const complete = await import(`${ROOT}app/api/pi/complete/route.ts`);

const quotes = await import(`${ROOT}app/api/quotes/route.ts`);
const route = await import(`${ROOT}app/api/checkout-intents/route.ts`);

const T = "omnidrop_checkout_intents";
const intents = db[T];
const realNow = Date.now;
let ahead = 0;
Date.now = () => realNow() + ahead;
const forward = (ms) => { ahead += ms; };
const MIN = 60_000;

const user = (uid, role = "customer", status = "pi_verified") =>
  db.omnidrop_users.push({ pi_uid: uid, username: uid, role, actor_id: null, verification_status: status });
user("shop", "merchant");
user("gone", "customer", "suspended");
let people = 0;
/** A new person per case: limits and purchases never mix. */
const person = (allowed = true) => {
  const uid = `ana-${(people += 1)}`;
  user(uid);
  if (allowed) feature.value.users.push(uid);
  return uid;
};
const feature = { key: "feature:checkout_handoff", value: { mode: "allowlist", users: [] }, updated_at: "" };
db.omnidrop_shared_state.push(feature);
const session = (uid, app) =>
  shared.signSession({ uid, username: uid, exp: Math.floor(Date.now() / 1000) + 3600, iat: Date.now(), ...(app && { app: true }) });
const send = async (handler, path, uid, body, { app = false, headers = {} } = {}) => {
  const response = await handler(new Request(`https://omnidrop.example${path}`, {
    method: body ? "POST" : "GET",
    headers: { ...(uid && { authorization: `Bearer ${session(uid, app)}` }), "content-type": "application/json", ...headers },
    ...(body && { body: JSON.stringify(body) }),
  }));
  return { status: response.status, ...(await response.json()) };
};
const APP = { app: true };
const get = (uid, options, id = "") => send(route.GET, `/api/checkout-intents${id && `?id=${id}`}`, uid, null, options);
const post = (uid, body, options) => send(route.POST, "/api/checkout-intents", uid, body, options);

const POINT = { latitude: -38.0055, longitude: -57.5426 };
const cart = [{ productId: "gl-1", qty: 2 }, { productId: "rx-1", qty: 1 }];
const selection = { items: cart, address: "Calle Falsa 123", deliveryCoordinates: POINT, customerPhone: "+54 223 5550100", appVersion: "1.4.1" };
const create = (uid, change = {}) => post(uid, { action: "create", ...selection, ...change }, APP);
const claim = (uid, intent, quoteId) => post(uid, { action: "claim", id: intent.id, version: intent.version, ...(quoteId && { quoteId }) });
const cancel = (uid, id, options) => post(uid, { action: "cancel", id }, options);
const quote = async (uid, change = {}) =>
  (await send(quotes.POST, "/api/quotes", uid, { mode: "delivery", items: cart, address: selection.address, deliveryCoordinates: POINT, ...change })).quote;
const rowOf = (id) => intents.find((row) => row.id === id);

let serial = 1_000_000_000;
/** What Pi Browser sends to pay a quote: one order per store. */
const ordersFor = (uid, quoted) => quoted.stores.map((store) => ({
  order: {
    id: `OD-${(serial += 1)}`, storeId: store.storeId, customer: `@${uid}`, address: selection.address,
    items: data.encodeItems(store.lines), total: store.totalPi, status: "new", claimed: false, pickedUp: false, createdAt: Date.now(),
    platformCommissionPercent: store.commissionPercent,
    events: [{ status: "new", actor: `@${uid}`, timestamp: new Date(Date.now()).toISOString() }],
  },
  secrets: { pickupPin: "1234", pickupQrToken: "QRtoken-abcdefgh", deliveryPin: "5678" },
}));
const startPayment = async (uid, id, quoted) => {
  const orders = ordersFor(uid, quoted);
  piPayment(id, quoted.totalPi, { quoteId: quoted.id, orderIds: orders.map(({ order }) => order.id) }, uid);
  return send(approve.POST, "/api/pi/approve", uid, { paymentId: id, quoteId: quoted.id, orders });
};
const finish = (uid, id) => send(complete.POST, "/api/pi/complete", uid, { paymentId: id, txid: `TX-${id}` });
/** From the app to a purchase taken in Pi Browser, with its quote. */
const taken = async () => {
  const uid = person();
  const { intent } = await create(uid);
  const quoted = await quote(uid);
  const got = await claim(uid, intent, quoted.id);
  assert.equal(got.status, 200, JSON.stringify(got));
  return { uid, intent: { ...intent, version: got.version }, quoted };
};
let checks = 0;
const ok = (label) => { checks += 1; console.log(`ok  ${label}`); };
const is = (answer, status, reason) => assert.deepEqual([answer.status, answer.reason], [status, reason], JSON.stringify(answer));

if (process.argv[2]) {
  const uid = person();
  feature.value = { mode: "on" };
  is(await get(uid, APP), 403, "testnet_only");
  for (const options of [APP, {}]) for (const action of ["create", "claim", "cancel"]) is(await post(uid, { action, ...selection }, options), 403, "testnet_only");
  assert.equal(intents.length, 0);
  process.exit(0);
}

// 1. The switch.
{
  const uid = person(false);
  for (const value of [null, { mode: "off" }, { mode: "yes" }, "on", { mode: "allowlist" }, { mode: "allowlist", users: ["other"] }]) {
    const before = feature.value;
    feature.value = value;
    assert.deepEqual([(await get(uid, APP)).open, (await create(uid)).reason], [false, "checkout_off"]);
    feature.value = before;
  }
  controls.fail.push({ table: "omnidrop_shared_state", op: "select" });
  is(await create(uid), 403, "checkout_off");
  feature.value = { mode: "on" };
  assert.equal((await get(uid, APP)).open, true);
  feature.value = { mode: "allowlist", users: [`@${uid.toUpperCase()}`] };
  assert.equal((await get(uid, APP)).open, true);
  feature.value = { mode: "allowlist", users: [] };
  ok("switch: no value, another value, another person or a failure is off; allowlist and on open it");
}

// 2. Who may do what.
{
  const uid = person();
  is(await create(null), 401, (await create(null)).reason);
  is(await create("shop"), 403, "role_forbidden");
  assert.equal((await create("gone")).status, 403);
  is(await post(uid, { action: "create", ...selection }), 403, "app_required");
  assert.equal((await send(route.POST, "/api/checkout-intents", uid, { action: "create", ...selection }, { app: true, headers: { "sec-fetch-site": "cross-site" } })).status, 403);
  const { intent } = await create(uid);
  const other = person();
  is(await claim(other, intent), 404, "not_found");
  is(await cancel(other, intent.id), 404, "not_found");
  assert.deepEqual([(await get(other)).intent, (await get(other, {}, intent.id)).intent], [null, null]);
  is(await post(uid, { action: "claim", id: intent.id, version: intent.version }, APP), 403, "pi_browser_required");
  is(await post(uid, { action: "pay", id: intent.id }), 422, "invalid_request");
  is(await cancel(uid, "x' or 1=1"), 422, "invalid_request");
  assert.equal((await get(uid, {}, "nope")).status, 422);
  ok("only the customer: no session, another role, a suspended or another account, another site; the app creates and only Pi Browser takes it to pay");
}

// 3. What is kept.
{
  const uid = person();
  for (const bad of [
    { items: [] }, { items: "gl-1" }, { items: [{ productId: "gl-1", qty: 0 }] }, { items: [{ productId: "gl-1", qty: 21 }] }, { items: [{ productId: "gl-1", qty: 1.5 }] },
    { items: [cart[0], cart[0]] }, { items: [{ productId: "a b", qty: 1 }] }, { items: Array.from({ length: 61 }, (_, i) => ({ productId: `p-${i}`, qty: 1 })) },
    { address: "  " }, { address: "x".repeat(161) }, { deliveryCoordinates: null }, { deliveryCoordinates: { latitude: -34.6, longitude: -58.4 } },
    { customerPhone: "call me" }, { promotionId: 7 }, { promotionId: "<b>" },
  ]) is(await create(uid, bad), 422, "invalid_request");
  const { status, intent } = await create(uid, { totalPi: 0.01, price: 1, pickupPin: "1234", customer_uid: "ana-1", status: "done" });
  assert.equal(status, 201);
  assert.equal((await get(uid)).intent.appVersion, "1.4.1");
  assert.deepEqual(Object.keys(rowOf(intent.id).payload).sort(), ["address", "customerPhone", "deliveryCoordinates", "items"]);
  assert.deepEqual([intent.state, intent.selection.items, rowOf(intent.id).customer_uid], ["open", cart, uid]);
  ok("a wrong selection is refused; prices, codes and any other field sent by the device are dropped");
}

// 4. The same cart again, and a changed one.
{
  const uid = person();
  const first = (await create(uid)).intent;
  forward(5);
  const second = (await create(uid, { items: [{ productId: "gl-1", qty: 3 }] })).intent;
  assert.equal(first.id, second.id);
  assert.equal((await get(uid)).intent.selection.items[0].qty, 3);
  is(await claim(uid, first), 409, "changed");
  const both = person();
  const twice = await Promise.all([create(both), create(both), create(both)]);
  assert.ok(twice.some((item) => item.status === 201) && twice.every((item) => item.status < 300 || item.reason === "changed"));
  assert.equal(intents.filter((row) => row.customer_uid === both).length, 1);
  ok("sending it again replaces the same purchase; what changed since the screen was drawn cannot be paid; three taps make one");
}

// 5. The normal way, two stores: one charge, two orders, and the app finds out.
{
  const uid = person();
  const { intent } = await create(uid);
  is(await claim(uid, intent), 409, "quote_required");
  const quoted = await quote(uid);
  const got = await claim(uid, intent, quoted.id);
  assert.deepEqual([got.status, got.quote.id, got.quote.totalPi], [200, quoted.id, quoted.totalPi]);
  assert.equal((await get(uid, APP, intent.id)).intent.state, "claimed");
  assert.equal((await startPayment(uid, "PAY-A", quoted)).status, 200);
  assert.equal((await get(uid, APP, intent.id)).intent.state, "paying");
  sign("PAY-A", "TX-PAY-A");
  assert.equal((await finish(uid, "PAY-A")).orderStatus, "created");
  const seen = (await get(uid, APP, intent.id)).intent;
  assert.deepEqual([seen.state, seen.orderIds.length, seen.selection], ["paid", 2, undefined]);
  assert.deepEqual([rowOf(intent.id).status, rowOf(intent.id).payload], ["done", null]);
  assert.equal((await get(uid, APP, intent.id)).intent.state, "paid");
  assert.equal((await get(uid)).intent, null);
  is(await claim(uid, { ...intent, version: rowOf(intent.id).updated_at }), 409, "changed");
  assert.equal(db.omnidrop_orders.filter((row) => row.customer_uid === uid).length, 2);
  assert.equal((await create(uid)).status, 201);
  ok("app -> Pi Browser -> one payment, two orders; the app sees it paid, address and phone are deleted, and another purchase can start");
}

// 6. Two tabs, in every order of arrival: one quote.
{
  for (let turn = 0; turn < 12; turn += 1) {
    const uid = person();
    const { intent } = await create(uid);
    const [one, two] = [await quote(uid), await quote(uid)];
    let call = 0;
    controls.latency = () => ((call += 1) * (turn + 1) * 7) % 11;
    const both = await Promise.all([claim(uid, intent, one.id), claim(uid, intent, two.id)]);
    controls.latency = null;
    assert.equal(both.filter((item) => item.status === 200).length, 1, JSON.stringify(both));
    const winner = rowOf(intent.id).quote_id;
    const again = await claim(uid, { id: intent.id, version: rowOf(intent.id).updated_at }, winner === one.id ? two.id : one.id);
    assert.equal(again.quote.id, winner);
  }
  ok("two tabs at once: one takes it; the other, on its next try, gets the same quote");
}

// 7. Two payments of the same purchase: one charge.
{
  const { uid, intent, quoted } = await taken();
  const both = await Promise.all([startPayment(uid, "PAY-B1", quoted), startPayment(uid, "PAY-B2", quoted)]);
  assert.ok(both.some((item) => item.status === 200));
  const live = db.omnidrop_payments.filter((row) => row.quote_id === quoted.id && row.status === "approved");
  assert.equal(live.length, 1);
  sign(live[0].payment_id, `TX-${live[0].payment_id}`);
  is(await claim(uid, intent), 409, "payment_in_progress");
  is(await cancel(uid, intent.id), 409, "payment_in_progress");
  await finish(uid, live[0].payment_id);
  assert.notEqual((await startPayment(uid, "PAY-B3", quoted)).status, 200);
  assert.equal(db.omnidrop_payments.filter((row) => row.quote_id === quoted.id && row.status === "completed").length, 1);
  ok("the same purchase paid from two places: one charge; signed, it can be neither paid again nor cancelled");
}

// 8. The person closes the wallet without signing and tries again.
{
  const { uid, intent, quoted } = await taken();
  await startPayment(uid, "PAY-C1", quoted);
  pi.payments.get("PAY-C1").status.user_cancelled = true;
  const again = await claim(uid, intent);
  assert.equal(again.quote.id, quoted.id);
  assert.equal((await startPayment(uid, "PAY-C2", quoted)).status, 200);
  sign("PAY-C2", "TX-PAY-C2");
  await finish(uid, "PAY-C2");
  assert.equal(db.omnidrop_payments.filter((row) => row.customer_uid === uid && row.status === "completed").length, 1);
  assert.equal((await get(uid, APP, intent.id)).intent.state, "paid");
  ok("cancelled in the wallet and tried again: the same quote and one charge");
}

// 9. The quote expires.
{
  const { uid, intent, quoted } = await taken();
  forward(15 * MIN + 1000);
  const next = await quote(uid);
  is(await claim(uid, intent, next.id), 409, "quote_settling");
  is(await cancel(uid, intent.id, APP), 409, "in_pi_browser");
  forward(2 * MIN);
  is(await claim(uid, intent), 409, "quote_required");
  const got = await claim(uid, intent, next.id);
  assert.deepEqual([got.status, got.quote.id, rowOf(intent.id).previous_quote_ids], [200, next.id, [quoted.id]]);
  is(await startPayment(uid, "PAY-D0", quoted), 409, "quote_expired");
  await startPayment(uid, "PAY-D1", next);
  sign("PAY-D1", "TX-PAY-D1");
  await finish(uid, "PAY-D1");
  assert.equal((await get(uid, APP, intent.id)).intent.state, "paid");
  ok("expired with no payment: a new price only two minutes later, and the old quote pays nothing");
}

// 10. The quote expires with a payment open at Pi.
{
  const { uid, intent, quoted } = await taken();
  await startPayment(uid, "PAY-E1", quoted);
  forward(17 * MIN + 1000);
  const next = await quote(uid);
  pi.intercept = () => new Response("{}", { status: 500 });
  assert.equal((await claim(uid, intent, next.id)).status, 503);
  assert.equal((await cancel(uid, intent.id)).status, 503);
  pi.intercept = (action) => (action === "cancel" ? new Response("{}", { status: 500 }) : null);
  is(await claim(uid, intent, next.id), 409, "payment_in_progress");
  pi.intercept = null;
  assert.equal(rowOf(intent.id).quote_id, quoted.id);
  assert.equal((await claim(uid, intent, next.id)).status, 200);
  assert.equal(pi.payments.get("PAY-E1").status.cancelled, true);
  ok("expired with an unsigned payment: cancelled at Pi first; if Pi does not answer or does not confirm, nothing changes");
}
{
  const { uid, intent, quoted } = await taken();
  await startPayment(uid, "PAY-F1", quoted);
  sign("PAY-F1", "TX-PAY-F1");
  forward(20 * MIN);
  is(await claim(uid, intent, (await quote(uid)).id), 409, "payment_in_progress");
  is(await create(uid), 409, "payment_in_progress");
  assert.equal((await get(uid, APP, intent.id)).intent.state, "paying");
  await finish(uid, "PAY-F1");
  is(await claim(uid, intent, (await quote(uid)).id), 409, "already_paid");
  assert.equal((await get(uid, APP, intent.id)).intent.state, "paid");
  ok("signed and Pi Browser closed: no other price and no other purchase; reopening ends it and the app sees it paid");
}

// 11. A payment of an earlier quote that ends late is recognised.
{
  const { uid, intent, quoted } = await taken();
  forward(18 * MIN);
  await claim(uid, intent, (await quote(uid)).id);
  db.omnidrop_payments.push({ payment_id: "PAY-LATE", customer_uid: uid, quote_id: quoted.id, status: "completed", order_ids: ["OD-1"], order_status: "created" });
  assert.equal((await get(uid, APP, intent.id)).intent.state, "paid");
  is(await claim(uid, { ...intent, version: rowOf(intent.id).updated_at }), 409, "changed");
  ok("a late payment of the earlier quote counts: the purchase is not paid twice");
}

// 12. Paid without its orders: never shown as an order.
{
  const { uid, intent, quoted } = await taken();
  await startPayment(uid, "PAY-G1", quoted);
  sign("PAY-G1", "TX-PAY-G1");
  db.omnidrop_payments.find((row) => row.payment_id === "PAY-G1").drafts = null;
  assert.equal((await finish(uid, "PAY-G1")).orderStatus, "missing");
  const seen = (await get(uid, APP, intent.id)).intent;
  assert.deepEqual([seen.state, seen.paymentId], ["verifying", "PAY-G1"]);
  ok("paid but with no order: the app gets the payment number to claim it, not an order");
}

// 13. A quote of something else.
{
  const uid = person();
  const { intent } = await create(uid);
  const wrong = [await quote(uid, { items: [cart[0]] }), await quote(uid, { items: [{ ...cart[0], qty: 9 }, cart[1]] }), await quote(uid, { address: "Otra 1" }),
    await quote(uid, { deliveryCoordinates: { latitude: -38.01, longitude: -57.55 } }), await quote(person())];
  for (const { id } of wrong) is(await claim(uid, intent, id), 422, "invalid_quote");
  is(await claim(uid, intent, "Q-none"), 422, "invalid_quote");
  is(await claim(uid, intent, "Q'--"), 422, "invalid_quote");
  const { quote: errand } = await send(quotes.POST, "/api/quotes", uid, { mode: "courier", pickupCoordinates: POINT, deliveryCoordinates: POINT });
  is(await claim(uid, intent, errand.id), 422, "invalid_quote");
  const good = await quote(uid);
  forward(16 * MIN);
  is(await claim(uid, intent, good.id), 422, "invalid_quote");
  assert.equal(rowOf(intent.id).status, "open");
  const shared2 = person();
  const mine = (await create(shared2)).intent;
  const used = await quote(shared2);
  await claim(shared2, mine, used.id);
  await cancel(shared2, mine.id);
  is(await claim(shared2, (await create(shared2)).intent, used.id), 422, "invalid_quote");
  ok("the quote must be this person's, alive, unused by another purchase, and for exactly these products, address and point");
}

// 14. Cancelling.
{
  const uid = person();
  const { intent } = await create(uid);
  assert.equal((await cancel(uid, intent.id, APP)).status, 200);
  assert.equal((await cancel(uid, intent.id, APP)).status, 200);
  assert.deepEqual([rowOf(intent.id).status, rowOf(intent.id).payload, (await get(uid, APP, intent.id)).intent.state], ["cancelled", null, "closed"]);
  const { uid: other, intent: second, quoted } = await taken();
  is(await cancel(other, second.id, APP), 409, "in_pi_browser");
  is(await create(other), 409, "in_pi_browser");
  await startPayment(other, "PAY-H1", quoted);
  assert.equal((await cancel(other, second.id)).status, 200);
  assert.equal(pi.payments.get("PAY-H1").status.cancelled, true);
  assert.equal((await create(other)).status, 201);
  ok("before Pi Browser opens it, the app cancels it; afterwards only Pi Browser does, and the open payment is cancelled at Pi first");
}

// 15. Switched off in the middle.
{
  const before = person(), { uid, intent, quoted } = await taken();
  const waiting = (await create(before)).intent;
  feature.value.mode = "off";
  assert.deepEqual([(await get(before)).intent, (await get(before, APP)).intent.state], [null, "open"]);
  is(await claim(before, waiting, (await quote(before)).id), 403, "checkout_off");
  assert.equal((await cancel(before, waiting.id, APP)).status, 200);
  assert.equal((await get(uid)).intent.state, "claimed");
  assert.equal((await claim(uid, intent)).quote.id, quoted.id);
  await startPayment(uid, "PAY-I1", quoted);
  sign("PAY-I1", "TX-PAY-I1");
  await finish(uid, "PAY-I1");
  assert.equal((await get(uid, APP, intent.id)).intent.state, "paid");
  feature.value.mode = "allowlist";
  ok("switched off: nothing new starts, and what was already being paid ends normally");
}

// 16. Abandoned purchases lose the address and the phone.
{
  const uid = person(), { intent: old } = await create(uid);
  forward(2 * 60 * MIN + 1000);
  is(await claim(uid, old), 409, "changed");
  assert.equal((await get(uid)).intent, null);
  assert.deepEqual([rowOf(old.id).status, rowOf(old.id).payload], ["expired", null]);
  const forgotten = person(), { intent: left } = await create(forgotten);
  forward(2 * 60 * MIN + 1000);
  await create(person());
  assert.deepEqual([rowOf(left.id).status, rowOf(left.id).payload], ["expired", null]);
  ok("after two hours it expires, and the next purchase of anybody clears the forgotten ones");
}

// 17. The database fails or the table is missing: nothing half done, and the app stays as in v1.4.1.
{
  const { uid, intent, quoted } = await taken();
  for (const [table, op] of [[T, "select"], ["omnidrop_payments", "select"], ["omnidrop_quotes", "select"]]) {
    controls.fail.push({ table, op });
    assert.equal((await claim(uid, intent)).status, 503, table);
  }
  controls.fail.push({ table: "omnidrop_payments", op: "select" });
  assert.equal((await cancel(uid, intent.id)).status, 503);
  assert.equal(rowOf(intent.id).quote_id, quoted.id);
  const fresh = person();
  for (const op of ["select", "insert"]) {
    controls.fail.push({ table: T, op });
    assert.equal((await create(fresh)).status, 503);
  }
  delete db[T];
  const answer = await get(fresh, APP);
  assert.deepEqual([answer.status, answer.open, answer.intent, (await create(fresh)).status], [200, false, null, 503]);
  db[T] = intents;
  assert.equal((await create(fresh)).status, 201);
  ok("a database failure at any step answers 503 and changes nothing; without the table the function is off");
}

// 18. Limits.
{
  const uid = person();
  let last;
  for (let i = 0; i < 31; i += 1) last = await create(uid);
  assert.equal(last.status, 429);
  ok("too many calls in a minute wait");
}

// 19. Never in Mainnet nor in the demo.
// The environment is fixed when the modules load: each one runs in its own process.
for (const env of ["pi_mainnet", "demo_local"]) {
  const run = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", fileURLToPath(import.meta.url), env], { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
}
ok("Mainnet and the demo always answer 403");

// 20. No row ever breaks what the database demands.
for (const row of intents) assert.equal(["open", "claimed"].includes(row.status), row.payload !== null, JSON.stringify(row));
assert.ok(!pi.calls.some((call) => call.startsWith("approve:") && !call.startsWith("approve:PAY-")));
ok("closed purchases keep no personal data");

console.log(`\n${checks} checks passed`);
