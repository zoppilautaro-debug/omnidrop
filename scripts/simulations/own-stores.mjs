// Own stores: a merchant signs up its store, fills it in while it is in review, and the
// customers see it once the Propietario approves it. The real routes, with signed test
// sessions, in-memory Supabase and a simulated Pi. No network, no real keys.
// Each environment runs in its own process (it is read once at load).
import { spawnSync } from "node:child_process";
import { register } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const ENV = process.argv[2];
if (!ENV) {
  let total = 0;
  for (const env of ["demo_local", "pi_testnet", "pi_mainnet"]) {
    const run = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", fileURLToPath(import.meta.url), env], { encoding: "utf8" });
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
process.env.PI_API_KEY = "test-pi-key";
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

/** Pi, as the approval of a payment sees it. */
const pi = new Map();
globalThis.fetch = async (url) => {
  const [id, action] = String(url).replace("https://api.minepi.com/v2/payments/", "").split("/");
  const payment = pi.get(id);
  if (!payment) throw new Error("unexpected fetch " + url);
  if (action === "approve") payment.status.developer_approved = true;
  if (action === "cancel") payment.status.cancelled = true;
  return new Response(JSON.stringify(payment), { status: 200, headers: { "content-type": "application/json" } });
};

const { db, controls } = await import(FAKE);
const shared = await import(`${ROOT}app/api/orders/shared.ts`);
const stores = await import(`${ROOT}app/api/stores/route.ts`);
const photos = await import(`${ROOT}app/api/stores/photo/route.ts`);
const state = await import(`${ROOT}app/api/shared-state/route.ts`);
const access = await import(`${ROOT}app/api/operator-access/route.ts`);
const requests = await import(`${ROOT}app/api/admin/operator-requests/route.ts`);
const applications = await import(`${ROOT}app/api/applications/route.ts`);
const sessions = await import(`${ROOT}app/api/session/route.ts`);
const quotes = await import(`${ROOT}app/api/quotes/route.ts`);
const orders = await import(`${ROOT}app/api/orders/route.ts`);
const payments = await import(`${ROOT}app/api/pi/approve/route.ts`);
const { encodeItems } = await import(`${ROOT}lib/omnidrop/data.ts`);
const { STORE_TYPES, isOwnStoreId, isPublished, readOwnStore, toStore } = await import(`${ROOT}lib/omnidrop/own-stores.ts`);

const TABLE = "omnidrop_shared_state";
const PIN = "Simulation-only-1";
const POINT = { latitude: -38.0123, longitude: -57.5456 };
const DOOR = { latitude: -38.0055, longitude: -57.5426 };
let checks = 0;
const ok = (label) => { checks += 1; console.log(`ok  [${ENV}] ${label}`); };

/** A minute later the limits by minute start again. */
const realNow = Date.now;
let shift = 0;
Date.now = () => realNow() + shift;
const aMinute = () => { shift += 61_000; };

function account(uid, role = "customer", actor_id = null) {
  const row = { pi_uid: uid, username: uid, role, actor_id, verification_status: "pi_verified" };
  db.omnidrop_users.push(row);
  return row;
}
const token = (uid) => shared.signSession({ uid, username: uid, exp: Math.floor(Date.now() / 1000) + 3600, iat: Date.now() });
async function call(handler, uid, body, method = body ? "POST" : "GET", path = "/api/x", headers = {}) {
  const res = await handler[method](new Request(`https://omnidrop.example${path}`, {
    method, headers: { "content-type": "application/json", ...(uid && { authorization: `Bearer ${token(uid)}` }), ...headers },
    body: body && JSON.stringify(body),
  }));
  return { status: res.status, body: await res.json() };
}
const expect = (res, status, reason) => assert.deepEqual([res.status, res.body.reason], [status, reason], JSON.stringify(res.body));
const row = (key) => db[TABLE].find((item) => item.key === key);
const operations = () => row("merchant_operations").value;
const read = async (uid) => (await call(state, uid)).body.state.merchant_operations?.value ?? {};
const write = (uid, sections, key = "merchant_operations") => call(state, uid, { key, sections }, "PATCH");
const own = (uid, body) => call(stores, uid, body);
const details = {
  name: "Test Person", detail: "Paqueton", category: "pizzeria", address: "Test 1234", city: "Test city",
  email: "private@example.com", contact: "+54 9 223 555-0100", terms: true, consent: true,
};
const profile = {
  action: "save", name: "Paqueton", type: "pizzeria", address: "Güemes 2950", coordinates: DOOR, tagline: "Pizza a la piedra",
  eta: "20-30 min", city: "Test city", email: "private@example.com", contact: "+54 9 223 555-0100",
};
const product = (id, more = {}) => ({ id: `custom-${id}`, storeId: "x", name: `Pizza ${id}`, unit: "1 u", price: 2, ...more });
/** A photo with the first bytes of a real one of its kind: what the server looks at. */
const FIRST_BYTES = { jpeg: "\xff\xd8\xff\xe0", png: "\x89PNG\r\n\x1a\n", webp: "RIFF\x24\x00\x00\x00WEBPVP8 " };
const picture = (kind, said = kind, size = 300) => `data:image/${said};base64,${Buffer.concat([Buffer.from(FIRST_BYTES[kind], "latin1"), Buffer.alloc(size, 7)]).toString("base64")}`;
const send = (uid, id, image, headers) => call(photos, uid, { id, image }, "POST", "/api/stores/photo", headers);
/** As any browser asks for it: an address, with no session. */
const view = (id, version) => photos.GET(new Request(`https://omnidrop.example/api/stores/photo?id=${id}&v=${version}`));
account("founder", "admin");
account("buyer");

if (ENV === "demo_local") {
  expect(await own("buyer"), 403, "not_in_demo");
  expect(await own("buyer", profile), 403, "not_in_demo");
  expect(await send("buyer", "gl-1", picture("jpeg")), 403, "not_in_demo");
  ok("the demo has no own stores on the server");
}

if (ENV === "pi_testnet") {
  const register = (uid, more = {}) => call(access, uid, { action: "register", module: "merchant", level: "owner", pin: PIN, ...details, ...more });
  const login = (uid, more = {}) => call(access, uid, { action: "login", module: "merchant", level: "owner", pin: PIN, username: `@${uid}`, ...more });
  const review = (uid, decision, more = {}) => call(requests, "founder", { module: "merchant", uid, decision, ...more });
  const listed = async (uid) => (await call(requests, "founder")).body.requests.find((item) => item.uid === uid);
  const quote = (id, uid = "buyer") => call(quotes, uid, { mode: "delivery", items: [{ productId: id, qty: 2 }], address: "Test 1", deliveryCoordinates: POINT });

  // ===== Sign-up =====
  const nico = account("nico");
  const signed = await register("nico");
  const ID = signed.body.actorId;
  assert.deepEqual([signed.status, signed.body.role, signed.body.level, signed.body.uid, signed.body.module], [201, "customer", "owner", "nico", "merchant"]);
  assert.ok(isOwnStoreId(ID) && !ID.includes("nico"));
  assert.deepEqual([nico.role, nico.actor_id], ["customer", null]);
  assert.deepEqual([row("operator_request:merchant:nico").value.status, row("operator_request:merchant:nico").value.actorId], ["pending", ID]);
  const first = operations().ownStores[ID];
  assert.deepEqual([first.status, first.name, first.type, first.address, first.coordinates], ["pending", "Paqueton", "pizzeria", "Test 1234", undefined]);
  expect(await register("nico"), 409, "already_registered");
  ok("a sign-up makes its own store at once, in review, with a random id, and the account stays a customer");

  let res = await login("nico");
  assert.deepEqual([res.status, res.body.actorId, res.body.role, res.body.level], [200, ID, "customer", "owner"]);
  expect(await login("nico", { pin: "Another-key-1" }), 403, "access_denied");
  expect(await login("buyer", { username: "@nico" }), 403, "access_denied");
  assert.equal((await call(sessions, "nico")).body.user.storeId, ID);
  assert.equal((await call(sessions, "buyer")).body.user.storeId, null);
  assert.equal((await quote("gl-1", "nico")).status, 201);
  ok("its key opens the panel before the approval, only for that account, which can still buy");

  // ===== What nobody else reads =====
  account("mod", "moderator"); account("sup", "support"); account("shop", "merchant", "greenleaf"); account("leo", "rider", "rider-demo-001");
  assert.equal((await write("nico", { customProducts: [product("a", { storeId: ID })] })).status, 200);
  for (const uid of ["buyer", "shop", "leo"]) {
    const seen = JSON.stringify(await read(uid));
    for (const hidden of [ID, "Paqueton", "Pizza", "nico"]) assert.ok(!seen.includes(hidden), `${uid} reads ${hidden}`);
  }
  assert.deepEqual((await read("nico")).ownStores[ID].status, "pending");
  assert.equal((await read("nico")).customProducts[0].id, "custom-a");
  for (const uid of ["nico", "founder", "mod", "sup"]) {
    const seen = JSON.stringify(await read(uid));
    assert.ok(seen.includes("Paqueton"), uid);
    for (const hidden of ["owner", "testnet", "private@example.com", "555-0100", "Test Person", "salt", "hash"]) assert.ok(!seen.includes(hidden), `${uid} reads ${hidden}`);
  }
  ok("until it is approved, only its merchant and the team read it; whose it is, its email and its phone, nobody");

  // ===== Filling it in =====
  for (const change of [
    { name: "x" }, { name: "x".repeat(81) }, { type: "bank" }, { type: undefined }, { address: "abc" }, { address: "x".repeat(161) },
    { tagline: "x".repeat(81) }, { eta: "x".repeat(31) }, { email: "private" }, { contact: "12" }, { city: "" }, { action: "publish" },
  ]) expect(await own("nico", { ...profile, ...change }), 422, "invalid_request");
  aMinute();
  expect(await own("nico", { ...profile, coordinates: { latitude: -34.6, longitude: -58.4 } }), 422, "outside_area");
  expect(await own("buyer", profile), 403, "no_store");
  assert.deepEqual((await own("buyer")).body, { ok: true, store: null });
  expect(await own(null, profile), 401, "unauthorized");
  expect(await call(stores, "nico", profile, "POST", "/api/stores", { "sec-fetch-site": "cross-site" }), 403, "cross_site");
  res = await own("nico", { ...profile, name: "  Paqueton\n\u202eOficial  ", status: "approved", owner: "buyer", email: "new@example.com" });
  assert.deepEqual([res.status, res.body.store.name, res.body.store.status, res.body.store.type], [200, "Paqueton Oficial", "pending", "pizzeria"]);
  assert.deepEqual([operations().ownStores[ID].owner, operations().ownStores[ID].env, operations().ownStores[ID].coordinates], ["nico", "testnet", DOOR]);
  assert.deepEqual([row("operator_request:merchant:nico").value.email, row("operator_request:merchant:nico").value.name], ["new@example.com", "Test Person"]);
  assert.ok(!JSON.stringify(operations()).includes("new@example.com"));
  assert.equal((await own("nico", profile)).status, 200);
  res = (await own("nico")).body.store;
  assert.deepEqual([res.id, res.name, res.email, res.contact, res.document, res.owner], [ID, "Paqueton", profile.email, profile.contact, false, undefined]);
  ok("it saves its own details and nothing else: not the status, the owner, a wrong value nor a place outside the area");

  // ===== The photo =====
  aMinute();
  const image = `data:image/jpeg;base64,${"A".repeat(4000)}`;
  for (const wrong of [undefined, "https://example.com/a.jpg", "data:image/svg+xml;base64,AAAA", "data:text/html;base64,AAAA", 'data:image/png;base64,AA"onload=', `data:image/png;base64,${"A".repeat(500_000)}`]) {
    expect(await own("nico", { action: "document", image: wrong }), 422, "invalid_request");
  }
  expect(await own("buyer", { action: "document", image }), 403, "no_store");
  assert.equal((await own("nico", { action: "document", image })).status, 200);
  const photo = (uid, of) => call(stores, uid, undefined, "GET", `/api/stores?document=${of}`);
  assert.equal((await photo("nico", "")).body.image, image);
  assert.equal((await photo("founder", "nico")).body.image, image);
  for (const uid of ["buyer", "mod", "sup", "shop"]) expect(await photo(uid, "nico"), 403, "role_forbidden");
  assert.equal((await photo("buyer", "")).body.image, null);
  assert.ok(!JSON.stringify([await read("founder"), (await call(requests, "founder")).body]).includes("base64"));
  assert.equal((await listed("nico")).store.document, true);
  ok("the photo it sends as proof is only for itself and the Propietario, and in no list");

  // ===== The photos the customers see =====
  const seenBy = async (uid) => (await read(uid)).photos ?? {};
  for (const wrong of [
    undefined, "", "https://example.com/a.jpg", "data:image/svg+xml;base64,AAAA", "data:image/gif;base64,R0lGODlhAQABAAAAACw=", picture("png", "jpeg"), picture("jpeg", "webp"),
    `data:image/jpeg;base64,${Buffer.from("<script>alert(1)</script>").toString("base64")}`, picture("jpeg", "jpeg", 160_000),
  ]) expect(await send("nico", ID, wrong), 422, "invalid_request");
  for (const id of [undefined, "", "a b", "../x", "x".repeat(200)]) expect(await send("nico", id, picture("jpeg")), 422, "invalid_request");
  expect(await send(null, ID, picture("jpeg")), 401, "unauthorized");
  expect(await send("nico", ID, picture("jpeg"), { "sec-fetch-site": "cross-site" }), 403, "cross_site");
  for (const [uid, id] of [["buyer", ID], ["shop", ID], ["leo", ID], ["sup", ID], ["buyer", "custom-a"], ["shop", "custom-a"], ["nico", "gl-1"], ["buyer", "gl-1"]]) {
    expect(await send(uid, id, picture("jpeg")), 403, "role_forbidden");
  }
  for (const id of ["custom-zzz", "greenleaf", "own-000000000000"]) expect(await send("nico", id, picture("jpeg")), 404, "not_found");
  assert.equal(db[TABLE].filter((item) => item.key.startsWith("store_photo:")).length + Object.keys(operations().photos ?? {}).length, 0);
  ok("only a real photo, light, of a store or product of its own: not a link, a drawing with code, another kind nor another store's");

  aMinute();
  res = await send("nico", ID, picture("jpeg"));
  const logo = res.body.version;
  const dish = (await send("nico", "custom-a", picture("webp"))).body.version;
  assert.equal((await send("shop", "gl-1", picture("png"))).status, 200);
  assert.ok(res.status === 200 && logo.length >= 12 && dish.length >= 12 && logo !== dish);
  assert.deepEqual([operations().photos[ID], operations().photos["custom-a"]], [logo, dish]);
  assert.ok(!JSON.stringify(operations()).includes("base64"));
  const shownPhoto = await view(ID, logo);
  assert.deepEqual([shownPhoto.status, shownPhoto.headers.get("content-type")], [200, "image/jpeg"]);
  assert.match(shownPhoto.headers.get("cache-control"), /^public, max-age=31536000,.*immutable$/);
  assert.equal(Buffer.from(await shownPhoto.arrayBuffer()).toString("base64"), picture("jpeg").split(",")[1]);
  assert.equal((await view("custom-a", dish)).headers.get("content-type"), "image/webp");
  for (const [id, version] of [[ID, ""], [ID, dish], [ID, "undefined"], ["custom-a", logo], ["custom-zzz", logo], ["a b", logo]]) assert.equal((await view(id, version)).status, 404, `${id} ${version}`);
  ok("the photos are kept apart from the shared state and open by an address that nobody can guess");

  assert.deepEqual(Object.keys(await seenBy("buyer")), ["gl-1"]);
  assert.deepEqual(Object.keys(await seenBy("shop")), ["gl-1"]);
  for (const uid of ["nico", "founder", "mod"]) assert.deepEqual(Object.keys(await seenBy(uid)).sort(), ["custom-a", "gl-1", ID].sort(), uid);
  assert.equal((await listed("nico")).store.photo, logo);
  for (const uid of ["nico", "founder"]) expect(await write(uid, { photos: {} }), 422, "unknown_section_photos");
  await write("nico", { stockStatus: {} });
  await write("founder", { stockStatus: {} });
  assert.deepEqual([operations().photos[ID], operations().photos["custom-a"]], [logo, dish]);
  ok("while it is in review only its merchant and the team know the address of its photos, and no device erases them");

  const newer = (await send("founder", ID, picture("png"))).body.version;
  assert.deepEqual([(await view(ID, logo)).status, (await view(ID, newer)).status, operations().photos[ID]], [404, 200, newer]);
  assert.deepEqual((await send("mod", ID, null)).body, { ok: true, version: null });
  assert.deepEqual([(await view(ID, newer)).status, operations().photos[ID], row(`store_photo:${ID}`), operations().photos["custom-a"]], [404, undefined, undefined, dish]);
  const again = (await send("nico", ID, picture("webp"))).body.version;
  // Two by two: the simulated database tells its writes apart by the millisecond.
  for (const other of [() => write("nico", { stockStatus: { "custom-a": true } }), () => send("shop", "gl-2", picture("jpeg"))]) {
    aMinute();
    const [mine, theirs] = await Promise.all([send("nico", "custom-a", picture("jpeg")), other()]);
    assert.deepEqual([mine.status, theirs.status, operations().photos["custom-a"]], [200, 200, mine.body.version]);
  }
  assert.deepEqual([operations().stockStatus["custom-a"], Object.keys(operations().photos).sort()], [true, ["custom-a", "gl-1", "gl-2", ID].sort()]);
  controls.fail.push({ table: TABLE, op: "upsert" });
  expect(await send("nico", ID, picture("jpeg")), 503, "photos_unavailable");
  assert.equal((await view(ID, again)).status, 200);
  await write("founder", { stockStatus: {} });
  ok("another photo has another address, one taken off disappears, and two devices at once lose none");

  aMinute();
  let busy;
  for (let i = 0; i < 105 && busy?.status !== 429; i += 1) busy = await send("shop", "gl-1", picture("jpeg"));
  expect(busy, 429, "rate_limited");
  ok("sending photos has a limit per account");

  // ===== The menu =====
  for (const sections of [{ adPricing: {} }, { ownStores: {} }, { customProducts: [], adPricing: {} }]) {
    assert.ok([403, 422].includes((await write("nico", sections)).status), JSON.stringify(sections));
  }
  expect(await write("nico", { platformCommissionPercent: 0 }, "platform_config"), 403, "role_forbidden");
  expect(await write("buyer", { customProducts: [product("z", { storeId: ID })] }), 403, "role_forbidden");
  await write("founder", { customProducts: [product("gl", { storeId: "greenleaf" }), product("a", { storeId: ID, name: "Changed" })], stockStatus: { "gl-1": false } });
  assert.deepEqual(operations().customProducts.map((item) => [item.id, item.storeId, item.name]), [["custom-gl", "greenleaf", "Pizza gl"], ["custom-a", ID, "Pizza a"]]);
  res = await write("nico", {
    customProducts: [
      product("a", { storeId: ID }), product("a", { storeId: ID, name: "Twice" }), product("gl", { storeId: ID }), product("b", { storeId: "greenleaf" }),
      product("c", { storeId: ID, price: 0 }), product("d", { storeId: ID, price: "2" }), product("e", { storeId: ID, name: "" }), product("f", { storeId: ID, unit: "x".repeat(31) }),
      { ...product("g", { storeId: ID }), id: "gl-1" }, { ...product("h", { storeId: ID }), id: "custom-a:1;b" }, null, product("i", { storeId: ID, price: 3.5, extra: "x" }),
    ],
    stockStatus: { "custom-a": false, "gl-1": true, "custom-gl": false }, removedProductIds: ["gl-2", "custom-i"],
    storeDetails: { [ID]: { name: "Another name" }, greenleaf: { name: "Taken" } }, storeClosures: { greenleaf: 1 },
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(operations().customProducts.filter((item) => item.storeId === ID), [
    { id: "custom-a", storeId: ID, name: "Pizza a", unit: "1 u", price: 2 }, { id: "custom-i", storeId: ID, name: "Pizza i", unit: "1 u", price: 3.5 },
  ]);
  assert.deepEqual([operations().stockStatus, operations().removedProductIds, operations().storeDetails ?? {}, operations().storeClosures ?? {}],
    [{ "gl-1": false, "custom-a": false }, ["custom-i"], {}, {}]);
  assert.equal((await listed("nico")).store.products, 1);
  await write("nico", { customProducts: Array.from({ length: 100 }, (_, i) => product(`m${i}`, { storeId: ID })), removedProductIds: [], stockStatus: {} });
  assert.equal(operations().customProducts.filter((item) => item.storeId === ID).length, 80);
  await write("nico", { customProducts: [product("a", { storeId: ID })] });
  ok("it fills in only its own menu: no other store, no wrong product, up to 80, and never the settings");

  await write("founder", { customProducts: [], removedProductIds: [], stockStatus: {}, promotions: [], storeDetails: {} });
  assert.deepEqual(operations().customProducts.map((item) => item.id), ["custom-a"]);
  const promo = { id: "promo-1", storeId: ID, title: "2x1", kind: "discount", discountPercent: 10, createdAt: 5, approval: "approved" };
  await write("nico", { promotions: [promo, { ...promo, id: "promo-2", discountPercent: 99 }, { ...promo, id: "promo-3", storeId: "greenleaf" }] });
  assert.deepEqual(operations().promotions, [{ ...promo, approval: "pending" }]);
  await write("mod", { promotions: [{ ...promo, title: "Changed", approval: "approved" }] });
  assert.deepEqual(operations().promotions, [{ ...promo, approval: "approved" }]);
  await write("mod", { promotions: [] });
  assert.equal(operations().promotions.length, 1);
  ok("a device of the team never erases nor rewrites it: it only gives the review of its promotions");

  // ===== Before the approval nobody buys =====
  expect(await quote("custom-a"), 422, "store_paused");
  const act = (uid, id, action) => write(uid, { hoursAction: { storeId: id, ...action } });
  expect(await act("buyer", ID, { type: "open" }), 403, "role_forbidden");
  expect(await act("nico", "greenleaf", { type: "close" }), 403, "role_forbidden");
  assert.equal((await act("nico", ID, { type: "open" })).status, 200);
  expect(await quote("custom-a"), 422, "store_paused");
  assert.equal((await act("nico", ID, { type: "close" })).status, 200);
  ok("nobody can buy in it before the approval, not even with its hours open");

  // ===== The answer of the Propietario =====
  for (const uid of ["buyer", "nico", "mod", "sup", "shop"]) expect(await call(requests, uid, { module: "merchant", uid: "nico", decision: "approve" }), 403, "role_forbidden");
  let card = await listed("nico");
  assert.deepEqual([card.own, card.status, card.email, card.store.name, card.store.type, card.store.address, card.store.coordinates, card.store.owner], [true, "pending", profile.email, "Paqueton", "pizzeria", profile.address, DOOR, undefined]);
  expect(await review("nico", "draft", { note: "x".repeat(301) }), 422, "invalid_request");
  assert.deepEqual((await review("nico", "draft", { note: "Falta la foto" })).body, { ok: true, status: "draft" });
  assert.deepEqual([(await read("nico")).ownStores[ID].status, (await read("nico")).ownStores[ID].note, (await listed("nico")).status], ["draft", "Falta la foto", "draft"]);
  assert.equal((await login("nico")).status, 200);
  aMinute();
  res = await own("nico", profile);
  assert.deepEqual([res.body.store.status, res.body.store.note, row("operator_request:merchant:nico").value.status], ["pending", undefined, "pending"]);
  ok("given back with a reason, it corrects it and saving sends it to review again");

  res = await review("nico", "approve", { actorId: "greenleaf" });
  assert.deepEqual(res.body, { ok: true, status: "approved", actorId: ID, published: true });
  assert.deepEqual([nico.role, nico.actor_id, operations().ownStores[ID].status], ["merchant", ID, "approved"]);
  const { since, ...shown } = (await read("buyer")).ownStores[ID];
  assert.deepEqual(shown, { status: "approved", name: "Paqueton", type: "pizzeria", address: profile.address, coordinates: DOOR, tagline: profile.tagline, eta: profile.eta });
  assert.ok(Math.abs(since - Date.now()) < 60_000);
  assert.equal((await read("buyer")).customProducts[0].id, "custom-a");
  assert.ok(!JSON.stringify(await read("buyer")).includes("nico"));
  assert.equal((await login("nico")).body.role, "merchant");
  assert.equal((await call(sessions, "nico")).body.user.storeId, ID);
  ok("approved with its own store, never with a sample one: the customers see it, with no private data");

  const catalog = await read("buyer");
  assert.equal(catalog.photos[ID], again);
  assert.deepEqual(await Promise.all([ID, "custom-a"].map(async (id) => (await view(id, catalog.photos[id])).status)), [200, 200]);
  ok("with the approval every customer sees the photo of the store and of its products");

  expect(await quote("custom-a"), 422, "store_paused");
  assert.equal((await act("nico", ID, { type: "open" })).status, 200);
  res = await quote("custom-a");
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const [part] = res.body.quote.stores;
  assert.deepEqual([part.storeId, part.subtotalPi, part.distanceKm], [ID, 4, 0.8]);
  ok("it starts closed; once its merchant opens it, the server prices it from its own door");

  // ===== A payment and its order =====
  const pay = (paymentId, quoteId, amount) => {
    pi.set(paymentId, {
      identifier: paymentId, user_uid: "buyer", amount, memo: `OmniDrop: pedido OD-${paymentId}`, metadata: { quoteId, orderIds: [`OD-${paymentId}`] }, from_address: "", to_address: "",
      direction: "user_to_app", created_at: "2026-12-02T12:00:00Z", network: "Pi Testnet", transaction: null,
      status: { developer_approved: false, transaction_verified: false, developer_completed: false, cancelled: false, user_cancelled: false },
    });
    return call(payments, "buyer", { paymentId, quoteId, orders: [{ order: {
      id: `OD-${paymentId}`, storeId: ID, customer: "@buyer", address: "Test 1", items: encodeItems([{ productId: "custom-a", qty: 2, price: 2 }]), total: amount,
      status: "new", claimed: false, pickedUp: false, createdAt: Date.now(), events: [{ status: "new", actor: "@buyer", timestamp: new Date().toISOString() }],
    }, secrets: { pickupPin: "1234", pickupQrToken: "QRtoken-abcdefgh", deliveryPin: "5678" } }] });
  };
  assert.equal((await pay("PAY-1", res.body.quote.id, res.body.quote.totalPi)).status, 200);
  assert.equal(pi.get("PAY-1").status.developer_approved, true);
  const second = (await quote("custom-a")).body.quote;
  assert.equal((await review("nico", "revoke")).status, 200);
  res = await pay("PAY-2", second.id, second.totalPi);
  assert.deepEqual([res.status, res.body.reason, res.body.detail, pi.get("PAY-2").status.cancelled], [422, "store_paused", ID, true]);
  assert.deepEqual([nico.role, nico.actor_id, operations().ownStores[ID].status, row("operator_request:merchant:nico").value.status], ["customer", null, "revoked", "revoked"]);
  assert.ok(!JSON.stringify(await read("buyer")).includes(ID));
  expect(await login("nico"), 403, "access_denied");
  expect(await own("nico", profile), 403, "no_store");
  assert.equal((await call(sessions, "nico")).body.user.storeId, null);
  expect(await write("nico", { customProducts: [] }), 403, "role_forbidden");
  ok("a payment in it is approved like in any other store; revoked, it disappears, closes its panel and takes no payment");

  assert.equal((await review("nico", "approve")).body.published, true);
  assert.equal(operations().ownStores[ID].since, since);
  aMinute();
  res = await own("nico", { ...profile, tagline: "New", address: "Güemes 2960", type: "burger" });
  assert.deepEqual([res.body.store.status, (await read("buyer")).ownStores[ID].tagline], ["approved", "New"]);
  res = await own("nico", { ...profile, name: "Another Store" });
  assert.deepEqual([res.body.store.status, (await read("buyer")).ownStores[ID], (await listed("nico")).status], ["pending", undefined, "pending"]);
  assert.equal((await login("nico")).status, 200);
  expect(await quote("custom-a"), 422, "store_paused");
  // The team was looking at the card with the name of before
  expect(await review("nico", "approve", { name: "Paqueton" }), 409, "conflict");
  assert.deepEqual([(await read("buyer")).ownStores[ID], (await listed("nico")).status], [undefined, "pending"]);
  assert.equal((await review("nico", "reject", { note: "Nombre de otro" })).body.status, "rejected");
  assert.deepEqual([nico.role, (await listed("nico")).store.note], ["customer", "Nombre de otro"]);
  res = await own("nico");
  assert.deepEqual([res.body.store, res.body.closed.status, res.body.closed.note, res.body.closed.owner], [null, "rejected", "Nombre de otro", undefined]);
  expect(await login("nico"), 403, "access_denied");
  ok("with a new name it waits for another approval, of that name; the other changes show at once");

  // ===== The ones from before =====
  account("old");
  const salted = row("operator_request:merchant:nico").value;
  db[TABLE].push({ key: "operator_request:merchant:old", updated_at: "2026-12-29T21:37:00.000Z", value: {
    uid: "old", username: "old", module: "merchant", level: "owner", name: "Old Person", detail: "Kiosco viejo", salt: salted.salt, hash: salted.hash, status: "pending", submittedAt: "2026-12-29T21:37:00.000Z",
  } });
  card = await listed("old");
  assert.deepEqual([card.own, card.status, card.store], [true, "pending", {
    id: "", status: "pending", name: "Kiosco viejo", type: "other", address: "", tagline: "", eta: "", schedule: null, products: 0, document: false, photo: null,
  }]);
  assert.ok(!JSON.stringify(operations()).includes("Kiosco viejo"));
  assert.equal((await call(sessions, "old")).body.user.storeId, null);
  res = await review("old", "approve");
  assert.deepEqual([res.status, res.body.published, isOwnStoreId(res.body.actorId)], [200, false, true], JSON.stringify(res.body));
  const OLD = res.body.actorId;
  assert.deepEqual([operations().ownStores[OLD].name, operations().ownStores[OLD].type], ["Kiosco viejo", "other"]);
  assert.equal((await read("buyer")).ownStores[OLD], undefined);
  assert.equal((await login("old")).body.actorId, OLD);
  // The name of another one, or its own back: both wait for an answer, also without its door on the map.
  for (const name of ["Somebody else", "Kiosco viejo"]) assert.equal((await own("old", { ...profile, coordinates: undefined, name })).body.store.status, "pending");
  assert.equal((await review("old", "approve")).body.published, false);
  res = await own("old", { ...profile, name: "Kiosco Viejo", type: "kiosk" });
  assert.deepEqual([res.body.store.status, (await read("buyer")).ownStores[OLD].name], ["approved", "Kiosco Viejo"]);
  ok("a sign-up from before own stores is approved with its own one, which appears as soon as its door is on the map");

  account("no");
  db[TABLE].push({ key: "operator_request:merchant:no", updated_at: "2026-12-29T21:37:00.000Z", value: {
    uid: "no", username: "no", module: "merchant", level: "owner", name: "No Person", detail: "Local rechazado", salt: salted.salt, hash: salted.hash, status: "rejected", submittedAt: "2026-12-29T21:37:00.000Z",
  } });
  assert.deepEqual([(await own("no")).body.store, (await own("no")).body.closed.status, (await listed("no")).status], [null, "rejected", "rejected"]);
  expect(await login("no"), 403, "access_denied");
  assert.equal((await review("no", "approve")).status, 200);
  const NO = (await login("no")).body.actorId;
  ok("one rejected before own stores goes on rejected, with its reason to read, until it is approved");

  account("worker");
  await register("worker", { level: "employee" });
  assert.equal(row("operator_request:merchant:worker").value.actorId, undefined);
  expect(await login("worker", { level: "employee" }), 403, "access_denied");
  expect(await review("worker", "approve", { actorId: "own-000000000000" }), 422, "invalid_actor");
  expect(await review("worker", "draft"), 422, "invalid_request");
  assert.equal((await review("worker", "approve", { actorId: OLD })).status, 200);
  assert.equal((await login("worker", { level: "employee" })).body.actorId, OLD);
  expect(await own("worker", profile), 403, "no_store");
  ok("an employee has no store of its own, and can work in one of a merchant without changing its details");

  // ===== Broken data, another environment and a full row =====
  const ghost = { ...operations().ownStores[OLD], env: "mainnet", owner: "buyer" };
  Object.assign(operations().ownStores, { "own-aaaaaaaaaaaa": ghost, "own-bbbbbbbbbbbb": { status: "approved" }, "own-cccccccccccc": null, greenleaf: { ...ghost, env: "testnet" } });
  operations().customProducts.push(product("ghost", { storeId: "own-aaaaaaaaaaaa" }));
  assert.deepEqual(Object.keys((await read("founder")).ownStores).sort(), [ID, OLD, NO].sort());
  assert.ok(!JSON.stringify(await read("founder")).includes("custom-ghost"));
  assert.equal((await call(sessions, "buyer")).body.user.storeId, null);
  expect(await quote("custom-ghost"), 422, "unknown_product");
  aMinute();
  for (const id of ["own-aaaaaaaaaaaa", "custom-ghost"]) expect(await send("founder", id, picture("jpeg")), 404, "not_found");
  await write("founder", { customProducts: [] });
  assert.ok(operations().customProducts.some((item) => item.id === "custom-ghost") && operations().ownStores["own-aaaaaaaaaaaa"]);
  assert.equal((await quote("gl-1")).status, 201);
  ok("a store of the other environment or a broken entry is neither shown nor erased, and never closes the others");

  operations().padding = "x".repeat(300_000);
  expect(await write("old", { customProducts: [product("k", { storeId: OLD })] }), 413, "state_too_large");
  aMinute();
  expect(await own("old", { ...profile, tagline: "Longer than before, much longer" }), 413, "state_too_large");
  assert.equal((await write("founder", { stockStatus: { "gl-1": true } })).status, 200);
  assert.equal((await review("nico", "approve")).status, 200);
  delete operations().padding;
  ok("the sign-ups cannot fill the row of all the stores: the team can always write and answer");

  // ===== Two at once, and failures =====
  const twins = await Promise.all([own("old", { ...profile, name: "Kiosco Viejo", tagline: "One" }), write("old", { customProducts: [product("k", { storeId: OLD })] }), write("nico", { stockStatus: { "custom-a": true } })]);
  assert.deepEqual(twins.map((item) => item.status), [200, 200, 200]);
  assert.deepEqual([operations().ownStores[OLD].tagline, operations().customProducts.some((item) => item.id === "custom-k"), operations().stockStatus["custom-a"]], ["One", true, true]);
  controls.fail.push({ table: TABLE, op: "update" });
  expect(await own("old", profile), 503, "stores_unavailable");
  controls.fail.push({ table: TABLE, op: "select" });
  expect(await own("old"), 503, "stores_unavailable");
  account("late");
  controls.beforeInsert = () => { controls.fail.push({ table: TABLE, op: "select" }); };
  assert.equal((await register("late")).status, 201);
  assert.equal((await login("late")).status, 200);
  assert.equal(operations().ownStores[row("operator_request:merchant:late").value.actorId].status, "pending");
  ok("two devices at once keep both changes; a failure says so, and a store that could not be made is made when it is opened");
  aMinute();
  let limited;
  for (let i = 0; i < 25 && limited?.status !== 429; i += 1) limited = await own("late", profile);
  expect(limited, 429, "rate_limited");
  ok("saving has a limit per account");

  // ===== The shared rules =====
  for (const type of STORE_TYPES) {
    const store = readOwnStore({ status: "approved", name: "Test", type, address: "", coordinates: DOOR });
    assert.ok(isPublished(store) && toStore("own-12345678", store).icon, type);
  }
  assert.equal(STORE_TYPES.length, 11);
  assert.equal(isPublished(readOwnStore({ status: "approved", name: "Test", type: "other" })), false);
  ok("the 11 kinds of store have their look, and without a door on the map none is shown");
}

if (ENV === "pi_mainnet") {
  db[TABLE].push({ key: "feature:mainnet_signup", value: { mode: "on" }, updated_at: "2026-12-26T00:00:00.000Z" });
  const review = (decision, more = {}, uid = "ana") => call(applications, "founder", { action: "review", module: "merchant", uid, decision, ...more });
  const mine = async (uid) => (await call(applications, uid)).body.applications[0]?.status;
  const ana = account("ana");
  assert.equal((await call(applications, "ana", { action: "submit", module: "merchant", ...details })).status, 201);
  const users = JSON.stringify(db.omnidrop_users);
  const ID = (await own("ana")).body.store.id;
  assert.deepEqual([isOwnStoreId(ID), operations().ownStores[ID].env, operations().ownStores[ID].status], [true, "mainnet", "pending"]);
  assert.equal((await call(sessions, "ana")).body.user.storeId, ID);
  assert.equal((await own("ana", profile)).body.store.status, "pending");
  assert.equal((await write("ana", { customProducts: [product("a", { storeId: ID })] })).status, 200);
  assert.ok(!JSON.stringify(await read("buyer")).includes(ID));
  const card = (await call(applications, "founder", undefined, "GET", "/api/applications?review=1")).body.applications[0];
  assert.deepEqual([card.status, card.email, card.store.name, card.store.products, card.store.coordinates], ["pending", details.email, "Paqueton", 1, DOOR]);
  ok("in Mainnet it also gets its own store at once and fills it in while it is in review");

  assert.deepEqual((await review("draft", { note: "Falta el teléfono" })).body.status, "draft");
  assert.deepEqual([await mine("ana"), (await read("ana")).ownStores[ID].note], ["draft", "Falta el teléfono"]);
  assert.equal((await own("ana", profile)).body.store.status, "pending");
  expect(await review("approve", { name: "Another Store" }), 409, "conflict");
  assert.deepEqual([await mine("ana"), (await read("buyer")).ownStores[ID]], ["pending", undefined]);
  assert.deepEqual((await review("approve", { name: "paquetón" })).body, { ok: true, status: "approved", published: true });
  assert.equal((await read("buyer")).ownStores[ID].name, "Paqueton");
  assert.equal(JSON.stringify(db.omnidrop_users), users);
  ok("approved, it shows in the catalog of Mainnet and the account keeps its role");

  expect(await call(orders, "buyer", { order: { id: "OD-1" } }), 403, "mainnet_blocked");
  assert.equal((await call(access, "ana", { action: "login", module: "merchant", level: "owner", pin: PIN, username: "@ana" })).status, 403);
  assert.equal(db.omnidrop_orders.length + db.omnidrop_payments.length, 0);
  ok("R6 goes on: there are no orders nor payments, and the pilot's sign-in does not exist here");

  assert.equal((await review("reject")).body.status, "rejected");
  assert.deepEqual([await mine("ana"), (await own("ana")).body.store, (await read("buyer")).ownStores[ID]], ["rejected", null, undefined]);
  expect(await write("ana", { customProducts: [] }), 403, "role_forbidden");
  assert.equal(ana.role, "customer");
  ok("rejected, it disappears and its panel closes");

  account("before");
  db[TABLE].push({ key: "mainnet_application:merchant:before", updated_at: "2026-12-26T00:00:00.000Z", value: {
    uid: "before", username: "before", module: "merchant", name: "Before", detail: "Panadería vieja", contact: "+54 223 555-0199", status: "approved", submittedAt: "2026-12-26T00:00:00.000Z",
  } });
  assert.equal(await mine("before"), "pending");
  const listed = (await call(applications, "founder", undefined, "GET", "/api/applications?review=1")).body.applications.find((item) => item.uid === "before");
  assert.deepEqual([listed.status, listed.store.status, listed.store.name], ["pending", "pending", "Panadería vieja"]);
  const store = (await own("before")).body.store;
  assert.deepEqual([store.name, store.type, store.status, store.email], ["Panadería vieja", "other", "pending", null]);
  assert.equal((await own("before", { ...profile, name: "Panadería vieja", type: "bakery" })).body.store.status, "pending");
  assert.equal((await read("buyer")).ownStores[store.id], undefined);
  assert.equal((await review("approve", {}, "before")).body.published, true);
  ok("one that was pre-approved when it was only a list of people is not shown until its store is reviewed");
}
console.log(`${checks} checks passed`);
