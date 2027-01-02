// P0 checks: two accounts can ask for a mandado at the same moment; a refused
// one never stops the reading of the orders; the distance and the fee come only
// from the points confirmed on the map; the address search stays in the city;
// the Android companion talks to the pilot, never to the Mainnet deploy.
// In-memory Supabase and address search. Run from the project root.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { register } from "node:module";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

process.env.NEXT_PUBLIC_OMNIDROP_ENV = "pi_testnet";
process.env.OMNIDROP_SESSION_SECRET = "only-for-this-local-check";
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

// The address search (Nominatim): its answers, one per call.
const searches = [];
let found = [];
globalThis.fetch = async (url, init) => {
  searches.push({ url: new URL(url), headers: init.headers });
  if (found === "down") throw new TypeError("Failed to fetch");
  return new Response(JSON.stringify(found), { status: 200 });
};

const { db } = await import(FAKE);
const shared = await import(`${ROOT}app/api/orders/shared.ts`);
const orders = await import(`${ROOT}app/api/orders/route.ts`);
const quotes = await import(`${ROOT}app/api/quotes/route.ts`);
const geocode = await import(`${ROOT}app/api/geocode/route.ts`);
const data = await import(`${ROOT}lib/omnidrop/data.ts`);
const { ACTIVE_CITY } = await import(`${ROOT}lib/omnidrop/cities.ts`);
const { calculateRiderFee } = await import(`${ROOT}lib/omnidrop/financials.ts`);
const { DEFAULT_PRICING_CONFIG } = await import(`${ROOT}lib/omnidrop/pricing.ts`);
const { isWaitingErrand, pushOutcome } = await import(`${ROOT}lib/omnidrop/sync-rules.ts`);

for (const [uid, role, actorId] of [["ana", "customer", null], ["beto", "customer", null], ["shop", "merchant", "greenleaf"], ["boss", "admin", null]]) {
  db.omnidrop_users.push({ pi_uid: uid, username: uid, role, actor_id: actorId, verification_status: "pi_verified" });
}
async function call(handler, path, uid, body, method = "POST") {
  const headers = { "content-type": "application/json" };
  if (uid) {
    const token = shared.signSession({ uid, username: uid, exp: Math.floor(Date.now() / 1000) + 3600, iat: Date.now() });
    headers.authorization = `Bearer ${token}`;
  }
  const response = await handler(
    new Request(`https://omnidrop.example${path}`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) }),
  );
  return { status: response.status, body: await response.json() };
}
const results = [];
const ok = (label) => results.push(`ok  ${label}`);
const row = (id) => db.omnidrop_orders.find((order) => order.id === id);

// Real places of Mar del Plata, about 9.5 km apart.
const NORTH = { latitude: -37.9631, longitude: -57.549 };
const PORT = { latitude: -38.047, longitude: -57.535 };
const CENTER = { latitude: -37.9998, longitude: -57.5455 };
const FAR = { latitude: -34.6037, longitude: -58.3816 }; // Buenos Aires

const errand = (uid, id, fields = {}) => ({
  id, storeId: "courier-express", customer: `@${uid}`, address: "Av. Colón 1234", pickupAddress: "Rivadavia 2500",
  description: "Llaves", items: "", total: 0.01, status: "ready", claimed: false, pickedUp: false, isCourier: true,
  createdAt: Date.now(), events: [], ...fields,
});
const secrets = { deliveryPin: "4321", pickupPin: "1111", pickupQrToken: "QRtoken-courier01" };
const askQuote = (uid, points) => call(quotes.POST, "/api/quotes", uid, { mode: "courier", ...points });
async function askErrand(uid, id, points, fields) {
  const quote = await askQuote(uid, points);
  assert.equal(quote.status, 201, JSON.stringify(quote.body));
  return call(orders.POST, "/api/orders", uid, { order: errand(uid, id, fields), quoteId: quote.body.quote.id, secrets });
}

// ===== P0-2: mandado ids =====
const AT = 1_798_000_000_000;
const sameMoment = new Set(Array.from({ length: 40 }, () => data.createErrandId(AT)));
assert.ok(sameMoment.size > 30, `${sameMoment.size} different ids of 40`);
for (const id of sameMoment) assert.match(id, /^OD-\d{12}$/);
assert.equal(data.uniqueOrderId(0, AT), `OD-${String(AT % 1_000_000_000).padStart(9, "0")}0`);
ok("mandados of the same millisecond get different ids; the ids of paid orders did not change");

const route = { pickupCoordinates: NORTH, deliveryCoordinates: PORT };
const [idAna, idBeto] = [...sameMoment];
const both = await Promise.all([askErrand("ana", idAna, route), askErrand("beto", idBeto, route)]);
assert.deepEqual(both.map((res) => res.status), [201, 201], JSON.stringify(both.map((res) => res.body)));
assert.deepEqual([row(idAna).customer_uid, row(idBeto).customer_uid], ["ana", "beto"]);
ok("first mandado of two accounts at the same time -> 201 and 201, each with its owner");

// An id already used by another account: refused, without showing whose it is.
let res = await askErrand("beto", idAna, route);
assert.deepEqual([res.status, res.body.reason, res.body.order], [409, "already_exists", null]);
assert.equal(row(idAna).customer_uid, "ana");
assert.equal(pushOutcome(res.status, res.body.reason, false), "refused");
res = await call(orders.GET, "/api/orders", "beto", undefined, "GET");
assert.deepEqual(res.body.orders.map((order) => order.id), [idBeto]);
ok("repeated id -> 409 without copy: a refusal for the phone, not a network failure; its orders are still read");

// After a reload the phone has lost the quote: refused, but the order is on the server.
res = await call(orders.POST, "/api/orders", "beto", { order: errand("beto", idBeto), secrets });
assert.equal(pushOutcome(res.status, res.body.reason, false), "refused");
res = await call(orders.GET, "/api/orders", "beto", undefined, "GET");
assert.ok(res.body.orders.some((order) => order.id === idBeto));
ok("same mandado sent again after a reload -> refused, and the list proves it is registered (never cancelled)");

for (const [status, reason, hasOrder, expected] of [
  [201, undefined, true, "saved"], [200, undefined, false, "failed"],
  [409, "conflict", true, "conflict"], [422, "price_locked", true, "conflict"], [409, "already_exists", true, "conflict"],
  [409, "already_exists", false, "refused"], [400, "only_new_orders", false, "refused"],
  [402, "courier_quote_required", false, "refused"], [403, "role_forbidden", false, "refused"],
  [404, "not_found", false, "refused"], [422, "invalid_order", false, "refused"],
  [409, "quote_used", false, "quote"], [409, "quote_expired", false, "quote"],
  [401, "session_revoked", false, "signed_out"], [503, "sync_disabled", false, "signed_out"],
  [503, "supabase_unavailable", false, "failed"], [500, undefined, false, "failed"], [429, "rate_limited", false, "failed"],
]) {
  assert.equal(pushOutcome(status, reason, hasOrder), expected, `${status} ${reason} ${hasOrder}`);
}
ok("every server answer: only network and server trouble count as a failed round");
const waiting = { ...errand("beto", idBeto), mine: true };
assert.equal(isWaitingErrand(waiting), true);
for (const fields of [{ mine: false }, { claimed: true }, { pickedUp: true }, { status: "cancelled" }, { isCourier: undefined }]) {
  assert.equal(isWaitingErrand({ ...waiting, ...fields }), false, JSON.stringify(fields));
}
ok("only an own mandado no rider has taken can be cancelled by a refusal");

// ===== P0-3 and P1-1: distance and fee from the confirmed points =====
const km = data.distanceBetweenKm(NORTH, PORT);
const fee = calculateRiderFee(km, DEFAULT_PRICING_CONFIG);
assert.ok(km > 9 && km < 10, `${km} km`);
res = await askQuote("ana", { ...route, distanceKm: 0.1 });
assert.deepEqual([res.status, res.body.quote.distanceKm, res.body.quote.totalPi], [201, km, fee]);
ok(`mandado of ${km} km declared as 0.1 km -> priced as ${km} km (π ${fee})`);

for (const points of [{}, { distanceKm: 3 }, { deliveryCoordinates: PORT }, { pickupCoordinates: NORTH }, { ...route, deliveryCoordinates: FAR },
  { ...route, pickupCoordinates: { latitude: "-38", longitude: -57.5 } }, { ...route, pickupCoordinates: { latitude: 0, longitude: 0 } }]) {
  res = await askQuote("beto", points);
  assert.deepEqual([res.status, res.body.reason], [422, "location_required"], JSON.stringify(points));
}
ok("mandado without both points, with a bad one or outside the city -> 422 location_required");

db.omnidrop_quotes.splice(0);
const id = data.createErrandId();
res = await askErrand("ana", id, route, { deliveryCoordinates: CENTER, pickupCoordinates: CENTER, distanceKm: 0.5 });
assert.equal(res.status, 201);
let saved = row(id).payload;
assert.deepEqual([saved.pickupCoordinates, saved.deliveryCoordinates, saved.distanceKm, saved.total], [NORTH, PORT, km, fee]);
assert.deepEqual([row(id).pickup_latitude, row(id).delivery_longitude], [NORTH.latitude, PORT.longitude]);
ok("the order keeps the points that were priced, not the ones the phone sends afterwards");

const cart = (address, deliveryCoordinates) =>
  call(quotes.POST, "/api/quotes", "beto", { mode: "delivery", items: [{ productId: "gl-1", qty: 1 }], address, deliveryCoordinates });
const prices = [];
for (const address of ["Av. Colón 1234", "Av. Colon 1234", "Colón 1234, 5º B"]) {
  res = await cart(address, CENTER);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  prices.push([res.body.quote.stores[0].distanceKm, res.body.quote.totalPi]);
}
const store = data.getStore("greenleaf").coordinates;
assert.deepEqual(prices, Array(3).fill([data.distanceBetweenKm(store, CENTER), prices[0][1]]));
res = await cart("Av. Colón 1234", PORT);
assert.equal(res.body.quote.stores[0].distanceKm, data.distanceBetweenKm(store, PORT));
assert.notEqual(res.body.quote.stores[0].distanceKm, prices[0][0]);
ok("purchase: writing the address another way does not change the fee; another point does");
assert.deepEqual((await cart("Av. Colón 1234")).body.reason, "location_required");
assert.deepEqual((await cart("Güemes, Mar del Plata, Argentina")).body.reason, "location_required");
ok("purchase without a confirmed point, also with the demo address -> 422 location_required");

const update = async (uid, fields) => {
  const current = row(id);
  return call(orders.PATCH, "/api/orders", uid, { order: { ...current.payload, ...fields }, baseUpdatedAt: current.updated_at }, "PATCH");
};
res = await update("ana", { deliveryCoordinates: CENTER, pickupCoordinates: undefined });
saved = row(id).payload;
assert.deepEqual([res.status, saved.pickupCoordinates, saved.deliveryCoordinates], [200, NORTH, PORT]);
res = await update("boss", { deliveryCoordinates: CENTER });
assert.deepEqual([res.status, row(id).payload.deliveryCoordinates], [200, CENTER]);
ok("the customer cannot move the destination after paying for another distance; Admin can fix it");

// ===== Address search =====
const search = (uid, address) => call(geocode.POST, "/api/geocode", uid, { address });
const wait = () => new Promise((resolve) => setTimeout(resolve, 1_050));
assert.equal((await search(null, "Rivadavia 2500")).status, 401);
assert.equal((await search("ana", "  ")).status, 422);
assert.equal(searches.length, 0);
found = [{ lat: "-37.9998", lon: "-57.5455", display_name: "x" }];
res = await search("ana", "Rivadavia 2500");
assert.deepEqual([res.status, res.body.point], [200, CENTER]);
const { url, headers } = searches[0];
assert.equal(url.searchParams.get("q"), `Rivadavia 2500, ${ACTIVE_CITY.name}, ${ACTIVE_CITY.country}`);
assert.deepEqual([url.origin, url.searchParams.get("bounded"), url.searchParams.get("limit")], ["https://nominatim.openstreetmap.org", "1", "1"]);
assert.equal(JSON.stringify([url.href, headers]).includes("ana"), false);
ok("address search: session needed, inside the city, and the search service never sees the account");
assert.equal((await search("beto", "Rivadavia 2500")).status, 429);
ok("two searches in the same second -> 429 (limit of the search service)");
for (const [answer, status] of [[[], 404], [[{ lat: "-34.6037", lon: "-58.3816" }], 404], ["down", 502]]) {
  await wait();
  found = answer;
  assert.equal((await search("beto", "Rivadavia 2500")).status, status);
}
ok("address not found, outside the city or search service down -> no point (the customer moves the map)");

// ===== P0-1 and P0-4: the pilot's address =====
const PILOT = "https://omnidrop-git-testnet-taro-36e3.vercel.app";
const read = (path) => readFileSync(new URL(path, ROOT), "utf8");
const app = "rider-companion/android/app/";
const service = read(`${app}src/main/java/com/omnidrop/pi/rider/RiderTrackingService.java`);
for (const source of [read("rider-companion/www/app.js"), service]) {
  assert.deepEqual(source.match(/https:\/\/[\w.-]+\.vercel\.app/g), [PILOT]);
}
assert.ok(read("CHECKLIST_MAINNET.md").includes(PILOT));
ok("Android app (screen and GPS service) and checklist point to the Testnet pilot");
const gradle = read(`${app}build.gradle`);
const { target } = await import(new URL("lib/i18n/rider-apk.ts", ROOT).href);
// One version for the three apps; a phone with an earlier OmniRider is asked to update.
assert.deepEqual([...gradle.matchAll(/versionCode (\d+)|versionName "([\d.]+)"/g)].map((found) => found[1] ?? found[2]), ["18", "1.5.4"]);
const { ANDROID_APPS } = await import(new URL("lib/omnidrop/android-apps.ts", ROOT).href);
assert.deepEqual([target.code, ...Object.values(ANDROID_APPS).map((entry) => entry.version)], [18, "1.5.4", "1.5.4", "1.5.4"]);
ok("the web offers v1.5.4 of the three apps, the one the Android project builds");
const apk = readFileSync(new URL("rider-companion/dist/omnidrop-pi-rider.apk", ROOT));
assert.equal(target.sha256, createHash("sha256").update(apk).digest("hex"));
ok("the SHA-256 of the approved version is the one of the APK in rider-companion/dist");

// ===== v1.3.0: the web inside the Android app stays isolated =====
const web = read(`${app}src/main/java/com/omnidrop/pi/rider/OmniDropWebActivity.java`);
assert.doesNotMatch(web, /addJavascriptInterface|addWebMessageListener|postWebMessage|TOKEN_|setWebContentsDebuggingEnabled|handler\.proceed/);
for (const rule of ["setAllowFileAccess(false)", "setAllowContentAccess(false)", "MIXED_CONTENT_NEVER_ALLOW", "handler.cancel()"]) assert.ok(web.includes(rule), rule);
assert.match(read(`${app}src/main/java/com/omnidrop/pi/rider/PilotOrigin.java`), /HOME = RiderTrackingService\.API_BASE \+ "\/"/);
ok("Android web screen: no native bridge, no GPS credential, no files, only the pilot's HTTPS address");
// v1.5.0: opening Pi Browser leaves the person's clipboard alone, unless nothing opened the link.
assert.match(web, /private void openPiBrowser\(Uri link\) \{\s+if \(launch\(new Intent\(Intent\.ACTION_VIEW, link\)\)\) return;[\s\S]*?setPrimaryClip/);
assert.equal(web.match(/setPrimaryClip/g).length, 1);
// The key of a yes reaches the page as a checked parameter, and only the page uses it.
for (const rule of ["PilotOrigin.linkKey(getIntent().getDataString())", "PilotOrigin.linkKey(intent.getDataString())", "window.omnidropLinked(k)"]) assert.ok(web.includes(rule), rule);
assert.match(read("components/app-wrapper.tsx"), /omnidropBack: handleDeviceBack, omnidropLinked/);
ok("Android web screen: the way to Pi Browser does not touch the clipboard, and the key comes back checked");

// ===== v1.5.1: the alarm of the phone =====
const java = (name) => read(`${app}src/main/java/com/omnidrop/pi/rider/${name}.java`);
const bridge = read("lib/omnidrop/native-alerts.ts");
// Both sides use the same links, settings and answers.
const links = [...bridge.matchAll(/omnidrop-alerts:\/\/(\w+)/g)].map((found) => found[1]);
assert.deepEqual([...new Set(links)].sort(), ["confirm", "fix", "ring", "set", "test"]);
for (const link of links) assert.ok(web.includes(`case "${link}":`), link);
const settings = java("AlertSettings");
const named = (list) => [...new RegExp(`${list} = \\[(.+?)\\]`).exec(bridge)[1].matchAll(/"(\w+)"/g)].map((found) => found[1]);
for (const item of [...named("SETTINGS"), ...named("XIAOMI_SETTINGS")]) assert.ok(settings.includes(`case "${item}":`), item);
for (const item of [...named("SETTINGS"), "maker", "confirmed", "listening", "silence", "linked", "model", "android", "app"]) {
  assert.ok(settings.includes(`.put("${item}"`), item);
  assert.match(bridge, new RegExp(`^  ${item}\\??: `, "m"));
}
// What goes with a report (lib/omnidrop/phone-report.ts) is one of those settings, the switch of the sound or whether it listens.
const { PHONE_CHECKS } = await import(new URL("lib/omnidrop/phone-report.ts", ROOT).href);
assert.deepEqual([...PHONE_CHECKS].sort(), ["sound", "listening", "linked", ...named("SETTINGS"), ...named("XIAOMI_SETTINGS")].sort());
assert.ok(web.includes("window.omnidropAlerts(s)") && /omnidropAlerts: receivePhoneAlerts/.test(read("components/app-wrapper.tsx")));
ok("the page and the phone agree on the five links, the nine settings and the state that comes back");
// It rings as an alarm, in a loop until someone answers; on from the start.
const alarm = java("OrderAlertController");
for (const rule of ["USAGE_ALARM", "setLooping(true)", "STREAM_ALARM", "IMPORTANCE_HIGH", "setFullScreenIntent", "CATEGORY_ALARM", "getBoolean(SOUND, true)"]) assert.ok(alarm.includes(rule), rule);
assert.doesNotMatch(alarm, /MAX_RING|QUIET_MS/);
ok("the alarm of the phone: alarm channel, loop with no end and no quiet start, on until the person turns it off");
// v1.5.2: 5 s at 25 % in OmniRider and 3 s at 40 % in OmniStore, then full by itself; OmniDrop, full at once.
assert.ok(alarm.includes('return "rider".equals(role) ? 5_000 : "merchant".equals(role) ? 3_000 : 0;'));
assert.match(alarm, /if \(ringingMs >= softMs\(role\)\) return 1f;\s+return "rider"\.equals\(role\) \? 0\.25f : 0\.40f;/);
// Counted from the first sound, so another order does not take it down; silence starts it again.
assert.match(alarm, /if \(since == 0\) since = SystemClock\.elapsedRealtime\(\);\s+rise\(\);\s+horn\.start\(\);/);
assert.match(alarm, /private void quiet\(\) \{[\s\S]*?since = 0;/);
// The horn of OmniRider is its own: a WAV of two seconds (16 bits, one channel), high enough for the street.
const [horn, common] = ["rider", "main"].map((id) => readFileSync(new URL(`${app}src/${id}/res/raw/omnidrop_alarm.wav`, ROOT)));
for (const wav of [horn, common]) assert.deepEqual([wav.toString("latin1", 0, 4), wav.toString("latin1", 8, 16), wav.readUInt16LE(20), wav.readUInt16LE(22), wav.readUInt16LE(34)], ["RIFF", "WAVEfmt ", 1, 1, 16]);
assert.ok(!horn.equals(common) && (horn.length - 44) / horn.readUInt32LE(28) > 1.5);
ok("it starts softer and goes up to full by itself (OmniRider 25 % for 5 s, OmniStore 40 % for 3 s), and OmniRider has its own horn");
// What the page hands over rings with the same alarm, but never over a service that already asks the server.
assert.match(web, /private void ring\(String ids\) \{\s+if \(AlertListenService\.running\(\)\) return;/);
for (const view of ["merchant", "rider"]) assert.match(read(`components/omnidrop/${view}-view.tsx`), /usePhoneAlarm\(\{[\s\S]{0,400}?waiting/, view);
assert.doesNotMatch(read("components/omnidrop/customer-view.tsx"), /usePhoneAlarm\(\{[\s\S]{0,400}?waiting/);
assert.match(read("lib/omnidrop/native-app.ts"), /ringsFromPage = \(\) => atLeast\(nativeVersion\(\), 1_005_002\)/);
ok("an order that only the page knows rings with the real alarm of the phone, in OmniRider and OmniStore from v1.5.2");
// The session only goes to the pilot, never to another address nor to a log or a file.
const listening = java("AlertListenService");
assert.ok(listening.includes("getCookie(PilotOrigin.HOME)") && service.includes("setInstanceFollowRedirects(false)"));
assert.doesNotMatch(listening + settings + alarm, /Log\.|System\.out|https?:\/\//);
ok("the phone listens with the session of its page, only to the pilot, and writes it nowhere");
// It asks again when something changes: a store opened by hand, or an order that was still on its way to the server.
assert.match(read("components/omnidrop/merchant-view.tsx"), /listen: codeAccess && !codeStoreId \? "" : availability\(storeId, isActorActive\(storeId\)\)\.status,/);
assert.match(web, /flush\(\);\s+AlertListenService\.check\(this, null\);\s+super\.onPause\(\);/);
assert.equal(listening.match(/putBoolean\(LISTEN/g).length, 1);
ok("opening the store or leaving the app makes the phone ask at once; only the page says whether it has to listen");
// v1.5.3: a locked OmniRider without its GPS linked heard nothing. Now one of the two services always asks, never both.
assert.match(read("components/omnidrop/rider-view.tsx"), /listen: reportsShift && isOnline \? `\$\{pausedUntil \?\? 0\}:\$\{shiftSync\}` : "",/);
assert.match(web, /if \(RIDER\) RiderTrackingService\.reconcile\(this, \(\) -> AlertListenService\.check\(this, null\)\);/);
assert.match(listening, /return current != null \|\| RiderTrackingService\.watching;/);
assert.match(listening, /if \(RiderTrackingService\.watching\) stop\(context\);\s+else if/);
assert.match(listening, /private void poll\(\) \{\s+handler\.removeCallbacks\(poll\);\s+if \(RiderTrackingService\.watching\) \{\s+stop\(this\);/);
assert.match(service, /if \(started\) AlertListenService\.check\(this, null\);/);
assert.match(service, /status\("state", "stopped"\);[\s\S]{0,120}?AlertListenService\.check\(this, null\);\s+super\.onDestroy\(\);/);
ok("OmniRider on shift: its GPS service asks or, without it, the one of the alerts; when one ends the other takes over");
// What the panel says is what happens: `listening` is the service running, and the page learns at once when it changes.
assert.ok(settings.includes('.put("listening", AlertListenService.listening(context))') && web.includes("AlertListenService.onChange = listeningChanged;"));
for (const view of ["merchant", "rider"]) assert.ok(read(`components/omnidrop/${view}-view.tsx`).includes("{!previewMode && <NotListeningNotice />}"), view);
ok("a phone that is not listening by itself says so in the panel of the rider and of the store");
// The pause of a rider (also the automatic one, after three rejections) ends by itself: the phone listens again alone.
assert.equal(service.match(/ afterPause\((?:this, shift|context, data\.getJSONObject\("shift"\))\);/g).length, 2);
assert.match(service, /"active"\.equals\(shift\) \|\| "paused"\.equals\(shift\)/);
assert.match(java("BootReceiver"), /if \(RiderTrackingService\.waits\(context\)\) RiderTrackingService\.reconcile\(context, \(\) -> AlertListenService\.check\(context, done\)\);\s+else AlertListenService\.check\(context, done\);/);
// A rider who works in Pi Browser has only the GPS service on the phone: the other one never takes away the end of its pause.
assert.match(listening, /if \(nextCheckMs >= 0 \|\| !RiderTrackingService\.waits\(context\)\) BootReceiver\.checkIn\(context, nextCheckMs\);/);
ok("a pause that ends with the phone locked -> OmniRider asks again and rings");
// Asked for once the person is in its role (the modal of Merchant and Rider), never when the app starts.
assert.match(read("components/omnidrop/preview-access-screen.tsx"), /<OperatorAccessContext\.Provider value=\{access\}>\s+\{children\}\s+<AppUpdate \/>\s+<AlertSetup \/>/);
assert.doesNotMatch(web.slice(0, web.indexOf("private void onAlerts")), /AlertSettings\.(fix|askOnce)/);
// Android's Back closes that modal before anything under it.
const guide = read("components/omnidrop/alert-setup.tsx");
assert.ok(guide.includes("data-back-first") && read("contexts/omnidrop-navigation-context.tsx").includes("[data-back-first][data-state=\"open\"]"));
ok("the permissions are asked for after the sign-in, not when the app opens");
// v1.5.2: one at a time, each with its drawing; back from the phone, the next one comes by itself.
const drawn = [...guide.matchAll(/^  (\w+): "(?:allow|switch|option)",\r?$/gm)].map((found) => found[1]);
assert.deepEqual(drawn.sort(), [...named("SETTINGS"), ...named("XIAOMI_SETTINGS")].sort());
assert.match(guide, /document\.addEventListener\("visibilitychange", back\)/);
assert.match(guide, /if \(XIAOMI_SETTINGS\.every\(\(item\) => passed\[item\] === "opened"\)\) confirmXiaomiSettings\(\);/);
ok("the guide has a drawing for each of the nine settings and goes on by itself when the person comes back");
const manifest = read(`${app}src/main/AndroidManifest.xml`);
assert.match(manifest, /OmniDropWebActivity"[\s\S]*?category\.LAUNCHER[\s\S]*?<\/activity>/);
const riderManifest = read(`${app}src/rider/AndroidManifest.xml`);
for (const link of ['android:host="start"', 'android:host="shift" android:path="/start"', 'android:host="shift" android:path="/stop"']) assert.ok(riderManifest.includes(link), link);
// Only Rider: with two apps on the same link Android would ask which one, and a shift might not start.
// v1.5.1: the three of them ring, so they share the alarm; the GPS stays only in Rider.
for (const id of ["customer", "merchant"]) {
  const own = read(`${app}src/${id}/AndroidManifest.xml`);
  assert.doesNotMatch(manifest + own, /omnidrop-rider|RiderTrackingService|BACKGROUND_LOCATION|FOREGROUND_SERVICE_LOCATION|taskAffinity="com/);
}
for (const id of ["customer", "merchant", "rider"]) {
  const own = read(`${app}src/${id}/AndroidManifest.xml`);
  assert.match(own, /AlertListenService"[\s\S]*?foregroundServiceType="specialUse"/);
  assert.ok(own.includes("FOREGROUND_SERVICE_SPECIAL_USE"), id);
}
for (const permission of ["POST_NOTIFICATIONS", "USE_FULL_SCREEN_INTENT", "USE_EXACT_ALARM", "REQUEST_IGNORE_BATTERY_OPTIMIZATIONS", "RECEIVE_BOOT_COMPLETED"]) assert.ok(manifest.includes(`android.permission.${permission}"`), permission);
for (const id of ["customer", "merchant"]) assert.ok(gradle.includes(`applicationId "com.omnidrop.pi.${id}"`), id);
assert.match(gradle, /defaultConfig \{\s+applicationId "com\.omnidrop\.pi\.rider"/);
ok("three Android apps: only Rider keeps the known package, the GPS service and the shift links");
const native = await import("../../lib/omnidrop/native-app.ts");
assert.equal(native.isNativeApp(), false);
for (const link of [native.NATIVE_GPS, native.NATIVE_BACKGROUND]) assert.ok(web.includes(`"${link}"`), link);
assert.equal(native.piBrowserLink("/rider"), `${PILOT.replace("https", "pi")}/rider`);
ok("Android opens on the web, keeps its three links, and both sides use the same native actions");

// ===== An older app is asked to update: one line and one button, and since v1.5.4 without leaving it =====
assert.ok(web.includes('" OmniDropCode/" + BuildConfig.VERSION_CODE'));
const agent = (rest) => Object.defineProperty(globalThis, "navigator", { configurable: true, value: { userAgent: `Mozilla/5.0 (Linux; Android 16; wv) ${rest}` } });
// [the phone, older than the published one, may stay silent when locked, installs its new version by itself]
for (const [rest, old, silent, alone] of [
  ["OmniDropAndroid/1.4.2 OmniDropRole/customer", true, true, false], ["OmniDropAndroid/1.5.0 OmniDropRole/merchant", true, true, false],
  ["OmniDropAndroid/1.5.2 OmniDropRole/rider", true, true, false], ["OmniDropAndroid/1.5.3 OmniDropRole/rider OmniDropCode/16", true, true, false],
  ["OmniDropAndroid/1.5.3 OmniDropRole/rider OmniDropCode/17", true, false, false],
  ["OmniDropAndroid/1.5.4 OmniDropRole/merchant OmniDropCode/18", false, false, true], ["OmniDropAndroid/1.6.0 OmniDropRole/customer OmniDropCode/19", false, false, true],
  ["PiBrowser/1.19.0", false, false, false], ["Chrome/131.0.0.0", false, false, false],
]) {
  agent(rest);
  assert.deepEqual([native.needsUpdate(), native.mayStaySilent(), native.updatesItself()], [old, silent, alone], rest);
}
ok("v1.5.3 and the ones before are asked to update; v1.5.4, a later one and the browsers are not");
const riderView = read("components/omnidrop/rider-view.tsx");
const phoneAlerts = read("lib/omnidrop/native-alerts.ts");
assert.match(riderView, /function beginShift\(source\?: ShiftStartSource\) \{\s+[^\n]*\n\s+if \(!previewMode && updateFirst\(\)\) return;/);
assert.match(riderView, /if \(startingRef\.current \|\| \(!previewMode && updateFirst\(\)\)\) return;/);
assert.ok(read("components/omnidrop/store-hours.tsx").includes('if (preview || !updateFirst()) void send({ type: "open" });'));
assert.match(phoneAlerts, /export function updateFirst\(\): boolean \{\s+if \(!mayStaySilent\(\)\) return false;/);
ok("only with an app that may stay silent when locked, neither a shift starts nor the store opens until it is updated");
const install = read("components/omnidrop/app-install.tsx");
const card = install.slice(install.indexOf("export function AppUpdate"), install.indexOf("/** /install."));
assert.deepEqual([...card.matchAll(/t\("([\w.]+)"\)/g)].map((found) => found[1]), ["update.title", "update.failed", "update.busy", "update.now"]);
assert.equal(card.match(/<(a|button|Button)\b/g).length, 1);
assert.match(card, /const inside = updatesItself\(\) && update !== "failed";[\s\S]*?href=\{inside \? NATIVE_UPDATE : ANDROID_APPS\[role\]\.url\}/);
for (const file of ["components/omnidrop/omnidrop-app.tsx", "components/auth-loading-screen.tsx", "components/omnidrop/app-install.tsx"]) assert.doesNotMatch(read(file), /UpdateBanner/, file);
ok("the notice is one line and one button, with no strip left on any screen; if the app could not, it is the download of always");
// Never over someone's work: a shift or a delivery, an order nobody answered, a purchase, or the guide of the permissions.
assert.match(phoneAlerts, /notice === "offer" && !busy && !guide && \(update !== null \|\| !updatesItself\(\)\)/);
assert.match(riderView, /busy: isOnline \|\| myDeliveries\.length > 0,/);
assert.match(read("components/omnidrop/merchant-view.tsx"), /busy: newOrders\.length > 0,/);
assert.match(read("components/omnidrop/customer-view.tsx"), /!handoff\.intent && !crossing && !cartOpen && <AppUpdate \/>/);
ok("it waits for the end of a shift, of an order to answer and of a purchase");
// The page names the file; the app takes only ours, of this same app, and Android does the rest.
const updater = java("AppUpdater");
assert.ok(native.NATIVE_UPDATE === "omnidrop-update://install" && web.includes('case "omnidrop-update":'));
assert.ok(phoneAlerts.includes("omnidrop-update://prepare?url=${encodeURIComponent(url)}&sha256=${sha256}"));
assert.match(web, /"prepare"\.equals\(link\.getHost\(\)\)\)\s+AppUpdater\.prepare\(this, link\.getQueryParameter\("url"\), link\.getQueryParameter\("sha256"\)\);\s+else if \(tapped && "install"\.equals\(link\.getHost\(\)\)\) AppUpdater\.install\(this\);/);
assert.ok(web.includes("window.omnidropUpdate(r)") && read("components/app-wrapper.tsx").includes("omnidropUpdate: receiveUpdate"));
const [, releases] = /^(https:\/\/.+\/)v[\d.]+\//.exec(ANDROID_APPS.rider.url);
assert.ok(updater.replace(/\\\\/g, "").includes(`"${releases.slice(0, -1)}"`));
assert.match(updater, /boolean ready = ours\(url\) && bring\(app, url, sha256\);/);
assert.match(updater, /sha256\(file\)\.equals\(sha256\) && found != null && context\.getPackageName\(\)\.equals\(found\.packageName\)\s+&& found\.versionCode > BuildConfig\.VERSION_CODE;/);
assert.ok(updater.includes("params.setAppPackageName(context.getPackageName());"));
assert.doesNotMatch(updater, /Log\.|CookieManager|setRequestProperty/);
for (const permission of ["REQUEST_INSTALL_PACKAGES", "UPDATE_PACKAGES_WITHOUT_USER_ACTION"]) assert.ok(manifest.includes(`android.permission.${permission}"`), permission);
assert.match(manifest, /AppUpdater\$InstallReceiver"\s+android:exported="false"/);
ok("the app brings only a newer file of its own from our releases, checks it, and installs it after a tap");
// From Android 11 the phone closes the app when that permission is given: what was asked is written down, and goes on by itself.
assert.match(updater, /putLong\(ASKED, System\.currentTimeMillis\(\)\)\.commit\(\);/);
assert.match(updater, /if \(asked && activity\.getPackageManager\(\)\.canRequestPackageInstalls\(\)\) install\(activity\);\s+else tell\(true\);/);
assert.ok(web.includes("AppUpdater.resumed(this);") && web.includes("window.omnidropUpdate(r)}catch(e){}})(%s)"));
assert.match(phoneAlerts, /receiveUpdate = \(ready: boolean \| null\) =>\s+ready === null \? waitForUpdate\(\)/);
ok("after the permission the update goes on by itself, also if the phone closed the app, and the page shows it");
assert.match(java("BootReceiver"), /if \(Intent\.ACTION_MY_PACKAGE_REPLACED\.equals\(action\)\) AppUpdater\.installed\(context\);/);
assert.match(updater, /if \(file\(context\)\.delete\(\)\) OrderAlertController\.get\(context\)\.notice\(R\.string\.update_ready\);/);
assert.ok(read(`${app}src/main/res/values-es/alerts.xml`).includes(">Ya está lista. Tocá para abrir<"));
ok("once installed, the new version says it is ready");

console.log(results.join("\n"));
console.log(`\n${results.length} checks passed`);
