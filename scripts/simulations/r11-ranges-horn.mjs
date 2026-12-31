// R11 check: order caps (10 000 π, 50 km) answer 422, minutes are stored as
// whole numbers, a value Postgres refuses is a 422 (not a 502), and the horn
// stays quiet while the list fills in after opening the view. Alerta: any touch
// unlocks the sound (also after Android suspended it) and the rider horn repeats 3 times.
// In-memory Supabase, fake React and audio. Run from the project root:
// node --no-warnings --experimental-strip-types scripts/simulations/r11-ranges-horn.mjs
import { register } from "node:module";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

process.env.NEXT_PUBLIC_OMNIDROP_ENV = "demo_local";
process.env.OMNIDROP_SESSION_SECRET = "only-for-this-local-check";
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.OMNIDROP_SYNC_TOKEN;

const ROOT = pathToFileURL(`${process.cwd()}/`).href;
const FAKE = new URL("./fake-supabase.mjs", import.meta.url).href;
// Minimal React for one hook: refs and effects kept by call order.
const REACT = `data:text/javascript,${encodeURIComponent(`
let slots = []; let at = 0;
export function useRef(value) { at += 1; return (slots[at] ??= { current: value }); }
export function useEffect(effect, deps) {
  at += 1;
  const before = slots[at];
  if (!before || deps.some((dep, i) => dep !== before[i])) { slots[at] = deps; effect(); }
}
export function useState(value) { at += 1; return [value, () => {}]; }
export function useCallback(fn) { return fn; }
export function render(hook) { at = 0; hook(); }
export function unmount() { slots = []; }
`)}`;
const hook = `
export async function resolve(specifier, context, next) {
  if (specifier === "react") return next(${JSON.stringify(REACT)}, context);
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

const { db } = await import(FAKE);
const shared = await import(`${ROOT}app/api/orders/shared.ts`);
const orders = await import(`${ROOT}app/api/orders/route.ts`);
const results = [];
const ok = (label) => results.push(`ok  ${label}`);

// ----- caps and whole minutes -----
db.omnidrop_users.push({ pi_uid: "uid-cust", username: "buyer", role: "customer", actor_id: null, verification_status: "pi_verified" });
const token = shared.signSession({ uid: "uid-cust", username: "buyer", exp: Math.floor(Date.now() / 1000) + 3600 });
let seq = 0;
const post = async (fields) => {
  const order = {
    id: `OD-${7000000 + ++seq}`, storeId: "greenleaf", customer: "@buyer", address: "Centro", items: "gl-1:1:1.2",
    total: 1.7, status: "new", claimed: false, pickedUp: false, createdAt: Date.now(), events: [], ...fields,
  };
  const response = await orders.POST(new Request("https://omnidrop.example/api/orders", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ order, secrets: { pickupPin: "1234", deliveryPin: "4321" } }),
  }));
  return { status: response.status, body: await response.json(), id: order.id };
};
let r = await post({ total: 10_001 });
assert.deepEqual([r.status, r.body.reason], [422, "invalid_total"]);
r = await post({ total: 10_000 });
assert.equal(r.status, 201, JSON.stringify(r.body));
ok("order total above 10 000 π -> 422 invalid_total; exactly 10 000 π -> accepted");
r = await post({ distanceKm: 50.5 });
assert.deepEqual([r.status, r.body.reason], [422, "invalid_distance"]);
r = await post({ distanceKm: 50 });
assert.equal(r.status, 201, JSON.stringify(r.body));
r = await post({});
assert.equal(r.status, 201, JSON.stringify(r.body));
ok("distance above 50 km -> 422 invalid_distance; 50 km or no distance -> accepted");
const row = shared.toColumns({ id: "OD-7", storeId: "greenleaf", status: "preparing", prepTimeMinutes: 12.5, prepDelayMinutes: 4.4 });
assert.deepEqual([row.prep_time_minutes, row.prep_delay_minutes], [13, 4]);
ok("preparation 12.5 min and delay 4.4 min -> stored as 13 and 4 (whole minutes, no 502)");

const refused = async (status, code) => {
  const response = shared.supabaseFailure(status, code);
  return [response.status, (await response.json()).reason];
};
assert.deepEqual(await refused(400, "22P02"), [422, "invalid_value"]);
assert.deepEqual(await refused(400, "22003"), [422, "invalid_value"]);
assert.deepEqual(await refused(400, "23514"), [422, "invalid_value"]);
ok("Postgres refuses a value (bad format 22P02, too large 22003, table check 23514) -> 422 invalid_value");
assert.deepEqual(await refused(500, "XX000"), [502, "supabase_error"]);
assert.deepEqual(await refused(0, undefined), [503, "supabase_unavailable"]);
ok("real database trouble -> still 502 / 503 (unchanged)");

// ----- horn -----
let horns = 0;
let lastOsc = null;
const contexts = [];
globalThis.window = {
  AudioContext: class {
    state = "running";
    currentTime = 0;
    destination = {};
    constructor() { contexts.push(this); }
    resume() { this.state = "running"; }
    createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} }; }
    createOscillator() { horns += 1; return (lastOsc = { connect() {}, start() {}, stop() {}, frequency: {} }); }
    createBuffer() { return {}; }
    createBufferSource() { return { connect() {}, start() {} }; }
  },
};
const react = await import(REACT);
const sound = await import(`${ROOT}lib/omnidrop/sound.ts`);

// Alerta: Pi Browser blocks audio until a touch; any touch or key unlocks it.
const listeners = {};
globalThis.document = {
  addEventListener(type, fn) { (listeners[type] ??= []).push(fn); },
  removeEventListener(type, fn) { listeners[type] = (listeners[type] ?? []).filter((item) => item !== fn); },
};
assert.equal(sound.alertSoundReady(), false);
ok("Alerta: no touch yet -> sound not ready (the rider screen shows the 🔇 notice)");
const disarm = sound.armAlertSoundUnlock();
assert.deepEqual(Object.keys(listeners).sort(), ["keydown", "pointerup", "touchend"]);
listeners.touchend[0]();
assert.deepEqual([contexts.length, contexts[0].state, sound.alertSoundReady()], [1, "running", true]);
ok("Alerta: the first touch creates and starts the audio (pointerup, touchend and keydown count)");
const realNow = Date.now;
let clock = realNow();
Date.now = () => clock;
const view = (ids, enabled = true) => react.render(() => sound.useNewItemAlert(ids, enabled));
const sounded = (run) => {
  const before = horns;
  run();
  return horns > before;
};
assert.equal(sounded(() => view([])), false);
clock += 2_000;
assert.equal(sounded(() => view(["OD-1", "OD-2"])), false);
clock += 3_000;
assert.equal(sounded(() => view(["OD-1", "OD-2", "OD-3"])), false);
ok("opening with old orders (saved ones at 2 s, the server's at 5 s) -> no horn");
clock += 6_000;
assert.equal(sounded(() => view(["OD-1", "OD-2", "OD-3", "OD-4"])), true);
ok("a new order after the first 10 s -> horn");
clock += 1_000;
assert.equal(sounded(() => view(["OD-2", "OD-3", "OD-4"])), false);
assert.equal(sounded(() => view(["OD-2", "OD-3", "OD-4", "OD-5"], false)), false);
ok("an order leaves the list, or the sound is turned off -> no horn");
react.unmount();
clock += 60_000;
assert.equal(sounded(() => view(["OD-9"])), false);
clock += 12_000;
assert.equal(sounded(() => view(["OD-9", "OD-10"])), true);
ok("view opened again later -> quiet again only for its first 10 s");

// Alerta: Android suspended the audio in the background; the next touch brings it back.
contexts[0].state = "suspended";
assert.equal(sound.alertSoundReady(), false);
listeners.pointerup[0]();
assert.equal(sound.alertSoundReady(), true);
ok("Alerta: audio suspended in the background -> the next touch unlocks it again");
disarm();
assert.deepEqual([listeners.pointerup.length, listeners.touchend.length, listeners.keydown.length], [0, 0, 0]);
ok("Alerta: leaving the rider screen removes the touch listeners");
let before = horns;
sound.playHornAlert();
const single = horns - before;
before = horns;
sound.playHornAlert(3);
assert.deepEqual([single, horns - before], [4, 12]);
ok("Alerta: rider horn 3 times (about 2 s); the store keeps one double beep");

// F6.3: customer doorbell (soft two-tone "ding-dong") plus a short vibration.
const vibrations = [];
Object.defineProperty(globalThis.navigator, "vibrate", { value: (pattern) => vibrations.push(pattern), configurable: true });
before = horns;
sound.playDoorbellAlert();
assert.deepEqual([horns - before, lastOsc.type, vibrations], [2, "sine", [[200, 100, 200]]]);
ok("F6.3: customer doorbell -> two soft sine tones and a vibration");
delete globalThis.navigator.vibrate;
before = horns;
sound.playDoorbellAlert();
assert.equal(horns - before, 2);
ok("F6.3: a phone without vibration still plays the doorbell (no error)");
let rings = 0;
const customer = (ids, enabled = true) =>
  react.render(() => sound.useNewItemAlert(ids, enabled, 1, () => { rings += 1; }));
react.unmount();
before = horns;
customer(["MSG-1"]);
clock += 4_000;
customer(["MSG-1", "MSG-2"]);
assert.equal(rings, 0);
ok("F6.3: rider messages already there when the customer opens -> quiet the first 10 s");
clock += 7_000;
customer(["MSG-1", "MSG-2", "MSG-3"]);
assert.deepEqual([rings, horns - before], [1, 0]);
ok("F6.3: a new rider message -> the customer's sound plays, never the horn");
clock += 1_000;
customer(["MSG-1", "MSG-2", "MSG-3", "MSG-4"], false);
assert.equal(rings, 1);
ok("F6.3: \"Recibir avisos\" off -> no doorbell");
Date.now = realNow;

console.log(results.join("\n"));
console.log(`\n${results.length} checks passed`);
