// R11 check: order caps (10 000 π, 50 km) answer 422, minutes are stored as
// whole numbers, and a value Postgres refuses is a 422 (not a 502).
// v1.5.1, the sound of the page: on from the start in every role, the horn is between 1 and
// 3 kHz and at full volume from its first instant, and it also rings for what was already
// waiting when the screen opens (the founder took the quiet start of R11 away). Any touch
// unlocks it, also after Android suspended it.
// In-memory Supabase, fake React and audio. Run from the project root:
// node --no-warnings --experimental-strip-types scripts/simulations/r11-ranges-horn.mjs
import { register } from "node:module";
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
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
export function useState(value) { at += 1; return [typeof value === "function" ? value() : value, () => {}]; }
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
let tones = [];
let gains = [];
let blocked = false;
const contexts = [];
const saved = new Map();
globalThis.window = {
  localStorage: { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) },
  location: { pathname: "/merchant" },
  AudioContext: class {
    state = "suspended";
    currentTime = 5;
    destination = {};
    constructor() { contexts.push(this); }
    resume() { if (!blocked) this.state = "running"; }
    createGain() {
      const steps = [];
      gains.push(steps);
      return { gain: { setValueAtTime: (...step) => steps.push(step), exponentialRampToValueAtTime: (...step) => steps.push(step) }, connect() {} };
    }
    createOscillator() {
      const tone = { frequency: {}, connect() {}, start(at) { tone.at = at; }, stop(at) { tone.end = at; } };
      tones.push(tone);
      return tone;
    }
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

const rung = [];
const view = (ids, enabled = true) => react.render(() => sound.useNewItemAlert(ids, enabled, (fresh) => rung.push(fresh.join())));
const heard = (run) => {
  rung.length = 0;
  run();
  return rung.join(" | ");
};
assert.equal(heard(() => view(["OD-1", "OD-2"])), "OD-1,OD-2");
ok("opening with orders already waiting -> it rings at once, with no quiet start");
assert.equal(heard(() => { view(["OD-1", "OD-2"]); view(["OD-2"]); view([]); }), "");
ok("the same orders again, or one that leaves the list -> it does not ring twice");
assert.equal(heard(() => view(["OD-2", "OD-3"])), "OD-3");
ok("a new order -> it rings for that one");
assert.equal(heard(() => view(["OD-3", "OD-4"], false)), "");
assert.equal(heard(() => view(["OD-3", "OD-4"])), "OD-4");
ok("turned off (or out of the shift) -> quiet, and what still waits rings when it is on again");
react.unmount();
assert.equal(heard(() => view(["OD-3", "OD-4", "OD-5"])), "OD-5");
ok("the screen opened again -> only for what nobody heard");

const playHorn = () => { tones = []; gains = []; sound.playHornAlert(); };
playHorn();
assert.equal(tones.length, 12);
assert.ok(tones.every(({ frequency }) => frequency.value >= 1000 && frequency.value <= 3000), "1-3 kHz");
assert.deepEqual([Math.min(...tones.map(({ at }) => at)), gains.length], [5, 0]);
assert.ok(Math.max(...tones.map(({ end }) => end)) - 5 >= 1.9, "about 2 s");
ok("the horn is between 1 and 3 kHz for about 2 s, at full volume from its first instant (no ramp)");

// Alerta: Android suspended the audio in the background; the next touch brings it back.
contexts[0].state = "suspended";
contexts[0].currentTime = 9;
blocked = true;
playHorn();
const first = tones.length;
playHorn();
assert.deepEqual([first, tones.length, sound.alertSoundReady()], [12, 0, false]);
ok("audio blocked -> one horn waits for the touch, and the next ones do not pile up on it");
blocked = false;
listeners.pointerup[0]();
assert.equal(sound.alertSoundReady(), true);
playHorn();
assert.equal(tones.length, 12);
ok("Alerta: audio suspended in the background -> the next touch unlocks it again");
disarm();
assert.deepEqual([listeners.pointerup.length, listeners.touchend.length, listeners.keydown.length], [0, 0, 0]);
ok("Alerta: leaving the app removes the touch listeners");

// F6.3: customer doorbell ("ding-dong") and a strong vibration.
const vibrations = [];
Object.defineProperty(globalThis.navigator, "vibrate", { value: (pattern) => vibrations.push(pattern), configurable: true });
tones = [];
gains = [];
sound.playDoorbellAlert();
assert.deepEqual([tones.map(({ type }) => type), gains.map(([start]) => start[0])], [["sine", "sine"], [1, 1]]);
assert.ok(vibrations.length === 1 && vibrations[0][0] >= 500, "strong vibration");
sound.playHornAlert();
assert.equal(vibrations.length, 2);
ok("F6.3: customer doorbell -> two bells that start at full volume; both sounds vibrate strongly");
delete globalThis.navigator.vibrate;
tones = [];
sound.playDoorbellAlert();
assert.equal(tones.length, 2);
ok("F6.3: a phone without vibration still plays the doorbell (no error)");

// On in every role until this person turns it off.
const isOn = () => {
  react.unmount();
  let on;
  react.render(() => { on = sound.useAlertSound(false).enabled; });
  return on;
};
assert.equal(isOn(), true);
saved.set("omnidrop_alert_sound", "0");
assert.equal(isOn(), true);
ok("the sound is on from the start, also over an \"off\" saved by an earlier version");
react.render(() => sound.useAlertSound(false).setEnabled(false));
assert.equal(isOn(), false);
react.render(() => sound.useAlertSound(false).setEnabled(true));
assert.equal(isOn(), true);
ok("turned off in the settings -> it stays off, and it can be turned on again");

// The notices of the system, where the browser has them.
await sound.askSystemNotices();
await sound.showSystemNotice("Pedidos nuevos", "OD-1");
ok("Pi Browser has no system notices -> no error, the page sounds all the same");
const shown = [];
globalThis.Notification = { permission: "default" };
Object.defineProperty(globalThis.navigator, "serviceWorker", {
  value: { register: async (path) => shown.push(path), ready: Promise.resolve({ showNotification: async (...notice) => shown.push(notice) }) },
  configurable: true,
});
await sound.showSystemNotice("Pedidos nuevos", "OD-1");
assert.deepEqual(shown, []);
globalThis.Notification.permission = "granted";
await sound.showSystemNotice("Pedidos nuevos", "OD-1");
const [worker, [title, options]] = shown;
assert.deepEqual([worker, title, options.body, options.renotify, options.vibrate.length > 2], ["/sw.js", "Pedidos nuevos", "OD-1", true, true]);
ok("only with the person's permission -> a notice of the system that vibrates, also with the tab minimized");
assert.doesNotMatch(readFileSync(new URL("public/sw.js", ROOT), "utf8"), /"fetch"|caches|importScripts/);
ok("its worker only brings the tab to the front: it never touches the network nor keeps pages");

// What the customer hears: the same rule for the page and for the locked phone.
const { orderNews } = await import(`${ROOT}lib/omnidrop/order-news.ts`);
const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const news = (order) => orderNews({ id: "OD-9", ...order }, "ana").map(({ id }) => id).join();
const chatMessages = [{ id: "M-1", sender: "rider", text: "", timestamp: ago(40) }, { id: "M-2", sender: "rider", text: "", timestamp: ago(1) }, { id: "M-3", sender: "customer", text: "", timestamp: ago(1) }];
assert.deepEqual([news({ status: "ready", chatMessages }), news({ status: "delivered", chatMessages }), news({ status: "new" })], ["OD-9:M-2", "", ""]);
const cancelledBy = (actor) => news({ status: "cancelled", chatMessages, events: [{ status: "cancelled", actor, timestamp: ago(1) }] });
assert.deepEqual([cancelledBy("merchant"), cancelledBy("@ana"), cancelledBy("customer")], ["OD-9:cancelled", "", ""]);
ok("the customer hears the rider's recent messages and a cancellation by someone else; nothing of a delivered order");

console.log(results.join("\n"));
console.log(`\n${results.length} checks passed`);
