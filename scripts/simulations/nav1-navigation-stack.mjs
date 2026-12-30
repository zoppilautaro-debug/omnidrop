// NAV-1 (Rider), NAV-3 (Customer) and NAV-4 (Merchant) checks: the navigation stack over a fake browser history (no DOM, no
// network). Android Back, the back button, ×/Escape/backdrop and tabs must
// leave one history entry per open screen, never a stale entry or a double
// back; the map guard asks before leaving during a shift or delivery; the
// history holds only short screen ids next to Next.js's own fields; and the
// approved operator access is kept per tab without the PIN.
// Run from the project root:
// node --no-warnings --experimental-strip-types scripts/simulations/nav1-navigation-stack.mjs
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const ROOT = pathToFileURL(`${process.cwd()}/`).href;
const nav = await import(`${ROOT}lib/omnidrop/navigation-stack.ts`);
const access = await import(`${ROOT}lib/omnidrop/operator-session.ts`);
const results = [];
const ok = (label) => results.push(`ok  ${label}`);

const NEXT_STATE = { __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: ["", { children: ["rider", {}] }] };

/**
 * Browser history: go() lands later (flush), like a real popstate. Android
 * Back follows Chromium's rule (measured in Edge, 22/12/2026): after a Back,
 * whatever is added with no tap in between is skipped by the next one, down to
 * the page before OmniDrop. One tap is enough for any number of entries, and
 * the app's own go() neither skips nor resets anything.
 */
function fakeBrowser(initial = [NEXT_STATE], current = initial.length - 1) {
  const entries = initial.map((state) => structuredClone(state));
  let index = current;
  const queued = [];
  const timers = [];
  const calls = { push: 0, replace: 0, go: [] };
  const skipped = new Set();
  let tapped = false;
  let stack;
  const history = {
    get state() {
      return structuredClone(entries[index]);
    },
    pushState(data) {
      if (!tapped) for (let at = 0; at <= index; at += 1) skipped.add(at);
      entries.splice(index + 1);
      entries.push(structuredClone(data));
      index += 1;
      calls.push += 1;
    },
    replaceState(data) {
      entries[index] = structuredClone(data);
      calls.replace += 1;
    },
    go(delta) {
      calls.go.push(delta);
      queued.push(delta);
    },
  };
  const browser = {
    history,
    calls,
    entries,
    get index() {
      return index;
    },
    /** Lands every queued go() (out of range: no popstate, as in browsers). */
    flush() {
      while (queued.length > 0) {
        const target = index + queued.shift();
        if (target < 0 || target >= entries.length) continue;
        index = target;
        stack.land(structuredClone(entries[index]));
      }
    },
    /** Android Back pressed by the person (not the app's own go()). False: it left OmniDrop. */
    androidBack() {
      tapped = false;
      let target = index - 1;
      while (skipped.has(target)) target -= 1;
      if (target < 0) return false;
      index = target;
      stack.land(structuredClone(entries[index]));
      return true;
    },
    runTimers() {
      while (timers.length > 0) timers.shift().callback();
    },
    /** One tap: capture, the app's handler, bubble. */
    tap(handler = () => undefined) {
      tapped = true;
      skipped.clear();
      stack.noteActivation();
      handler();
      stack.afterActivation();
    },
    screens: () => stack.getSnapshot().screens,
  };
  stack = nav.createNavigationStack(history, {
    set: (callback, ms) => {
      const handle = { callback, ms };
      timers.push(handle);
      return handle;
    },
    clear: (handle) => {
      const at = timers.indexOf(handle);
      if (at >= 0) timers.splice(at, 1);
    },
  });
  browser.stack = stack;
  return browser;
}

const navOf = (state) => state[nav.NAV_STATE_KEY];

// 1. Next.js fields kept; only ids added.
{
  const b = fakeBrowser();
  b.stack.start(false);
  b.tap(() => b.stack.open("menu"));
  const top = b.entries[b.index];
  assert.equal(top.__NA, true);
  assert.deepEqual(top.__PRIVATE_NEXTJS_INTERNALS_TREE, NEXT_STATE.__PRIVATE_NEXTJS_INTERNALS_TREE);
  assert.deepEqual(navOf(top), { s: ["menu"] });
  assert.deepEqual(Object.keys(top).sort(), ["__NA", "__PRIVATE_NEXTJS_INTERNALS_TREE", nav.NAV_STATE_KEY].sort());
  ok("an open screen adds one entry that keeps Next.js's __NA and route tree (no reload on Back)");
  b.tap(() => b.stack.open("menu"));
  assert.equal(b.calls.push, 1);
  ok("opening the screen already on top adds no duplicate entry");
}

// 2. Android Back closes one screen at a time and the app adds no back of its own.
{
  const b = fakeBrowser();
  b.stack.start(false);
  b.tap(() => b.stack.open("menu"));
  b.tap(() => b.stack.open("menu/profile"));
  assert.deepEqual(b.screens(), ["menu", "menu/profile"]);
  b.androidBack();
  assert.deepEqual(b.screens(), ["menu"]);
  b.androidBack();
  assert.deepEqual(b.screens(), []);
  assert.deepEqual(b.calls.go, []);
  ok("Android Back: profile -> menu -> map, with no extra history.go (no double back)");
}

// 3. The green back button: one go(-1); a second tap on the way is ignored.
{
  const b = fakeBrowser();
  b.stack.start(false);
  b.tap(() => b.stack.open("menu"));
  b.tap(() => b.stack.open("menu/performance"));
  b.tap(() => b.stack.open("status/group"));
  b.tap(() => b.stack.back());
  assert.deepEqual(b.screens(), ["menu", "menu/performance"]);
  b.tap(() => b.stack.back());
  b.flush();
  assert.deepEqual(b.calls.go, [-1]);
  assert.deepEqual(b.screens(), ["menu", "menu/performance"]);
  assert.equal(b.index, 2);
  ok("back button: the screen closes at once, one go(-1); a double tap does not close two screens");
}

// 4. ×, Escape and backdrop: the whole flow in one step, no stale entries.
{
  const b = fakeBrowser();
  b.stack.start(false);
  b.tap(() => b.stack.open("menu"));
  b.tap(() => b.stack.open("hub/earnings"));
  b.tap(() => b.stack.switchTo("hub/earnings/summary"));
  b.tap(() => {
    b.stack.closeAll();
    b.stack.closeAll();
  });
  assert.deepEqual(b.screens(), []);
  b.flush();
  assert.deepEqual(b.calls.go, [-2]);
  assert.equal(b.index, 0);
  assert.deepEqual(b.screens(), []);
  ok("×/Escape/backdrop close every open screen with one go(-2), also when called twice");
}

// 5. Tabs replace the entry (Available <-> My shifts, Activity <-> Summary).
{
  const b = fakeBrowser();
  b.stack.start(false);
  b.tap(() => b.stack.open("schedule/available"));
  const length = b.entries.length;
  b.tap(() => b.stack.switchTo("schedule/mine"));
  b.tap(() => b.stack.switchTo("schedule/history"));
  b.tap(() => b.stack.switchTo("schedule/available"));
  assert.equal(b.entries.length, length);
  assert.equal(b.calls.replace, 3);
  assert.deepEqual(navOf(b.entries[b.index]), { s: ["schedule/available"] });
  b.androidBack();
  assert.deepEqual(b.screens(), []);
  ok("tabs use replaceState: no entry per tab, and one Back leaves Connection shifts");
}

// 6. A close followed by an open in the same tap never leaves a stale entry.
{
  const b = fakeBrowser();
  b.stack.start(false);
  b.tap(() => b.stack.open("help"));
  b.tap(() => {
    b.stack.close("help");
    b.stack.open("incident");
  });
  assert.equal(b.calls.push, 1);
  b.flush();
  assert.deepEqual(b.screens(), ["incident"]);
  assert.equal(b.entries.length, 2);
  b.androidBack();
  assert.deepEqual(b.screens(), []);
  assert.equal(b.index, 0);
  ok("close then open in one tap: the open waits for the back, so no entry is left behind");
}

// 7. Map guard during a shift or delivery.
{
  const b = fakeBrowser();
  b.stack.start(false);
  b.stack.setExitGuard(true);
  assert.equal(b.calls.push, 0);
  ok("guard not added without a tap (Chromium would skip that entry on Back)");
  b.tap();
  assert.deepEqual(navOf(b.entries[b.index]), { s: [nav.GUARD] });
  assert.deepEqual(b.screens(), []);
  ok("first tap that opens nothing adds the invisible guard under the map");
  b.tap(() => b.stack.open("menu"));
  b.androidBack();
  assert.equal(b.stack.getSnapshot().exitPrompt, false);
  b.androidBack();
  assert.equal(b.stack.getSnapshot().exitPrompt, true);
  ok("Android Back closes the menu first, then on the map asks before leaving");
  b.tap(() => b.stack.stay());
  assert.equal(b.stack.getSnapshot().exitPrompt, false);
  assert.deepEqual(navOf(b.entries[b.index]), { s: [nav.GUARD] });
  ok("\"Stay\" brings the guard back, so the next Back asks again");
  b.androidBack();
  b.tap(() => b.stack.leave());
  assert.equal(b.stack.getSnapshot().exitPrompt, false);
  assert.deepEqual(b.calls.go, [-1]);
  b.flush();
  b.runTimers();
  assert.equal(b.index, 0);
  assert.equal(navOf(b.entries[b.index]), undefined);
  ok("\"Leave\" goes back past the map and does not re-add the guard in that tap");
  b.tap();
  assert.deepEqual(navOf(b.entries[b.index]), { s: [nav.GUARD] });
  ok("if the browser could not leave (first page), a later tap protects the map again");
}

// 8. The guard goes under what is open, and leaves quietly when the shift ends.
{
  const b = fakeBrowser();
  b.stack.start(false);
  b.stack.setExitGuard(true);
  b.tap(() => b.stack.open("menu"));
  assert.deepEqual(navOf(b.entries[b.index]), { s: [nav.GUARD, "menu"] });
  assert.deepEqual(b.screens(), ["menu"]);
  b.androidBack();
  assert.deepEqual(b.screens(), []);
  assert.equal(b.androidBack(), true);
  assert.equal(b.stack.getSnapshot().exitPrompt, true);
  assert.equal(b.androidBack(), false);
  ok("first tap opens a screen: Back closes it, Back again asks (no tap on the map needed), and insisting leaves");
  b.tap(() => b.stack.stay());
  assert.deepEqual(navOf(b.entries[b.index]), { s: [nav.GUARD] });
  b.stack.setExitGuard(false);
  b.flush();
  assert.equal(b.index, 0);
  assert.equal(b.stack.getSnapshot().exitPrompt, false);
  ok("shift ended on the map: the guard entry is dropped with no prompt");
}

// 9. Nothing but short letter ids can reach the history.
{
  const b = fakeBrowser();
  b.stack.start(false);
  for (const id of ["1234", "-38.0055,-57.5426", "Bearer abc", "menu/Profile", "order/od-123", "a".repeat(30), "menu/../x", ""]) {
    b.tap(() => b.stack.open(id));
  }
  assert.equal(b.calls.push, 0);
  assert.equal(nav.isScreenId("1234"), false);
  assert.equal(nav.isScreenId("-38.0055,-57.5426"), false);
  assert.equal(nav.isScreenId("eyJhbGciOiJIUzI1NiJ9"), false);
  ok("ids with digits, dots, commas, spaces or capitals (PINs, coordinates, tokens, order ids) are refused");
  const tampered = [
    { [nav.NAV_STATE_KEY]: { s: ["menu", "1234"] } },
    { [nav.NAV_STATE_KEY]: { s: ["menu", nav.GUARD] } },
    { [nav.NAV_STATE_KEY]: { s: "menu" } },
    { [nav.NAV_STATE_KEY]: { s: [nav.SPARE, "menu"] } },
    { [nav.NAV_STATE_KEY]: { s: Array(13).fill("menu") } },
    null,
    "menu",
  ];
  for (const state of tampered) assert.deepEqual(nav.readEntries(state), []);
  ok("a tampered history state reads as the map (nothing is restored from it)");
}

// 10. Reload with screens open: back to the map, entries dropped.
{
  const at = (s) => ({ ...NEXT_STATE, [nav.NAV_STATE_KEY]: { s } });
  const reloaded = () =>
    // Reloaded on the profile page: base, guard, menu, profile (current).
    fakeBrowser([NEXT_STATE, at([nav.GUARD]), at([nav.GUARD, "menu"]), at([nav.GUARD, "menu", "menu/profile"])]);
  const b = reloaded();
  b.stack.setExitGuard(true); // the Rider view's effect runs before the provider's start
  b.stack.start(false);
  assert.deepEqual(b.screens(), []);
  b.flush();
  assert.deepEqual(b.calls.go, [-2]);
  assert.equal(b.index, 1);
  assert.deepEqual(navOf(b.entries[b.index]), { s: [nav.GUARD] });
  ok("after a reload the open screens close and their entries go: the map keeps its guard");
  const idle = reloaded();
  idle.stack.setExitGuard(false);
  idle.stack.start(false);
  idle.flush();
  assert.deepEqual(idle.calls.go, [-2, -1]);
  assert.equal(idle.index, 0);
  assert.equal(idle.stack.getSnapshot().exitPrompt, false);
  ok("reloaded with no shift or delivery: the old guard goes too, with no prompt");
}

// 10b. Role switch back to Rider during a shift: that tap's activation protects the map at once.
{
  const b = fakeBrowser();
  b.stack.setExitGuard(true);
  b.stack.start(true);
  assert.deepEqual(navOf(b.entries[b.index]), { s: [nav.GUARD] });
  ok("Rider opened by a tap with a shift active: the guard is in place right away");
}

// 11. A back with nothing behind fires no popstate: the stack does not stay stuck.
{
  const b = fakeBrowser();
  b.stack.start(false);
  b.tap(() => b.stack.leave());
  b.tap(() => b.stack.open("menu"));
  assert.equal(b.calls.push, 0);
  b.flush();
  b.runTimers();
  assert.deepEqual(b.screens(), ["menu"]);
  ok("a back that cannot land times out and the queued screen still opens");
}

// 12. Unmount drops this module's entries; React StrictMode remount does not.
{
  const b = fakeBrowser();
  b.stack.start(false);
  b.stack.setExitGuard(true);
  b.tap(() => b.stack.open("menu"));
  b.stack.stop();
  b.stack.start(false);
  b.runTimers();
  assert.deepEqual(b.calls.go, []);
  ok("StrictMode stop/start in development changes nothing");
  b.stack.stop();
  b.runTimers();
  assert.deepEqual(b.calls.go, [-2]);
  b.flush();
  assert.equal(b.index, 0);
  ok("leaving the Rider module (role switch) removes its entries: no stale Back elsewhere");
}

// 12b. A link to another page (My Profile -> /admin) during an order: that page is not left by itself.
{
  const b = fakeBrowser();
  b.stack.start(false, "customer");
  b.stack.setExitGuard(true);
  b.tap(() => b.stack.reset("profile"));
  b.tap(() => b.history.pushState(NEXT_STATE, "")); // Next.js opens it with its own fields only.
  b.stack.stop();
  b.runTimers();
  b.flush();
  assert.deepEqual(b.calls.go, []);
  assert.equal(b.index, 3);
  const back = fakeBrowser(b.entries, 2); // Android Back: the app is drawn again over its old entry.
  back.stack.setExitGuard(true);
  back.stack.start(false, "customer");
  back.flush();
  assert.deepEqual(back.screens(), []);
  assert.equal(back.index, 1);
  ok("My Profile -> /admin stays there, and Back returns to Home with its guard");
}

// 13. Going back never touches a shift, a delivery or the phone link.
{
  const forbidden = /endShift|pauseShift|resumeShift|releaseOrder|openCompanionApp|shift\/stop|unlink|cancelDelivery|fetch\(/;
  for (const file of [
    "lib/omnidrop/navigation-stack.ts",
    "contexts/omnidrop-navigation-context.tsx",
    "components/omnidrop/omni-back-button.tsx",
  ]) {
    assert.equal(forbidden.test(readFileSync(file, "utf8")), false, file);
  }
  const rider = readFileSync("components/omnidrop/rider-view.tsx", "utf8");
  // The definition, the shift's start/stop and the silent "start" repeated inside the Android app.
  assert.equal(rider.match(/openCompanionApp\(/g)?.length, 4);
  assert.equal(rider.match(/openCompanionApp\("start"\)/g)?.length, 2);
  assert.match(rider, /const closeSheets = \(open: boolean\) => \{\s*if \(!open\) nav\.closeAll\(\);\s*\};/);
  ok("navigation code calls no shift, delivery, phone-link or network action; the GPS stop link keeps its single call site");
}

// 14. Approved operator access per tab, without the PIN.
{
  const store = new Map();
  const tab = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  };
  const now = Date.UTC(2026, 11, 22, 12, 0, 0);
  const granted = { verified: true, role: "rider", employee: false, lockedStoreId: null, lockedRiderId: "rider-demo-001" };
  access.rememberOperator(tab, "uid-1", "rider", granted, now);
  assert.deepEqual(access.recallOperator(tab, "uid-1", "rider", now + 60_000), granted);
  ok("approved access comes back in the same tab (no user and PIN again)");
  const saved = JSON.parse(store.get("omnidrop_operator_access:rider"));
  assert.deepEqual(Object.keys(saved).sort(), ["employee", "lockedRiderId", "lockedStoreId", "module", "role", "savedAt", "uid"]);
  assert.equal(/pin|token|hash|salt|password/i.test(JSON.stringify(saved)), false);
  ok("only the server's answer is kept: no PIN, token, hash or salt");
  const denied = [
    ["uid-2", "rider", now],
    ["uid-1", "merchant", now],
    [undefined, "rider", now],
    ["uid-1", "rider", now + access.OPERATOR_ACCESS_MAX_AGE_MS],
  ];
  for (const [uid, module, at] of denied) {
    access.rememberOperator(tab, "uid-1", "rider", granted, now);
    assert.equal(access.recallOperator(tab, uid, module, at), null);
  }
  ok("another Pi user, another module, no session or after 12 h: asked again");
  // OmniDrop for Android keeps it as long as its session, never longer.
  access.rememberOperator(tab, "uid-1", "rider", granted, now);
  const day = 24 * 60 * 60_000;
  assert.deepEqual(access.recallOperator(tab, "uid-1", "rider", now + 29 * day, access.APP_ACCESS_MAX_AGE_MS), granted);
  assert.equal(access.recallOperator(tab, "uid-1", "rider", now + 30 * day, access.APP_ACCESS_MAX_AGE_MS), null);
  assert.match(readFileSync("app/api/orders/shared.ts", "utf8"), /APP_SESSION_TTL_SECONDS = 30 \* 24 \* 60 \* 60;/);
  ok("the Android app keeps it for the 30 days of its session");
  store.set("omnidrop_operator_access:rider", JSON.stringify({ ...saved, savedAt: now, lockedRiderId: "rider 1; drop" }));
  assert.equal(access.recallOperator(tab, "uid-1", "rider", now), null);
  assert.equal(store.has("omnidrop_operator_access:rider"), false);
  store.set("omnidrop_operator_access:rider", "{not json");
  assert.equal(access.recallOperator(tab, "uid-1", "rider", now), null);
  const blocked = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => undefined };
  access.rememberOperator(blocked, "uid-1", "rider", granted, now);
  assert.equal(access.recallOperator(blocked, "uid-1", "rider", now), null);
  ok("a changed or broken saved copy is ignored, and blocked storage is safe");
  access.rememberOperator(tab, "uid-1", "rider", granted, now);
  access.rememberOperator(tab, "uid-1", "merchant", { ...granted, role: "merchant" }, now);
  access.forgetOperator(tab, "rider");
  assert.equal(access.recallOperator(tab, "uid-1", "rider", now), null);
  assert.notEqual(access.recallOperator(tab, "uid-1", "merchant", now), null);
  access.forgetOperator(null, "rider");
  access.forgetOperator({ removeItem: () => { throw new Error("blocked"); } }, "rider");
  ok("a revoked access is forgotten in this tab, only the one of its module");
}

// 14b. An open Merchant or Rider screen against what the server says now.
{
  const rider = { role: "rider", lockedStoreId: null, lockedRiderId: "rider-demo-003" };
  const store = { role: "merchant", lockedStoreId: "tienda-1", lockedRiderId: null };
  assert.equal(access.stillApproved(rider, { role: "rider", actorId: "rider-demo-003" }), true);
  assert.equal(access.stillApproved(store, { role: "merchant", actorId: "tienda-1" }), true);
  for (const server of [
    { role: "customer", actorId: null },
    { role: "rider", actorId: null },
    { role: "rider", actorId: "rider-demo-004" },
    { role: "merchant", actorId: "rider-demo-003" },
    { role: "admin", actorId: null },
  ]) assert.equal(access.stillApproved(rider, server), false, JSON.stringify(server));
  assert.equal(access.stillApproved(store, { role: "merchant", actorId: "tienda-2" }), false);
  ok("revoked, or linked to another store or rider: the open screen closes");
  const owner = { role: "admin", lockedStoreId: null, lockedRiderId: "rider-demo-001" };
  assert.equal(access.stillApproved(owner, { role: "admin", actorId: null }), true);
  assert.equal(access.stillApproved(owner, { role: "customer", actorId: null }), false);
  // Its own store, opened before the approval: it goes on when its role changes, and closes when the store does.
  const own = { role: "customer", lockedStoreId: "own-12345678", lockedRiderId: null };
  for (const role of ["customer", "merchant"]) assert.equal(access.stillApproved(own, { role, actorId: null, storeId: "own-12345678" }), true);
  assert.equal(access.stillApproved(own, { role: "customer", actorId: null, storeId: null }), false);
  assert.equal(access.stillApproved(own, { role: "customer", actorId: null, storeId: "own-87654321" }), false);
  ok("the Propietario's test access stays open without a link, only while it is admin");
}

// 15. NAV-3: Home -> store -> cart; Back returns one step at a time.
{
  const b = fakeBrowser();
  b.stack.start(false, "customer");
  b.tap(() => b.stack.open("browse"));
  b.tap(() => b.stack.open("store"));
  b.tap(() => b.stack.open("cart"));
  b.androidBack();
  assert.deepEqual(b.screens(), ["browse", "store"]);
  b.tap(() => b.stack.back());
  b.flush();
  assert.deepEqual(b.screens(), ["browse"]);
  b.androidBack();
  assert.deepEqual(b.screens(), []);
  assert.equal(b.index, 0);
  ok("Customer: cart -> store -> category -> Home, one step per Back");
}

// 16. NAV-3: a Pi payment in progress keeps the cart open whatever the way out.
{
  const b = fakeBrowser();
  b.stack.start(false, "customer");
  b.tap(() => b.stack.open("store"));
  b.tap(() => b.stack.open("cart"));
  b.tap(() => b.stack.setHold("cart", "block"));
  for (let press = 1; press <= 4; press += 1) {
    assert.equal(b.androidBack(), true);
    assert.deepEqual(b.screens(), ["store", "cart"]);
    assert.equal(b.stack.getSnapshot().holdPrompt, "block");
  }
  assert.deepEqual(navOf(b.entries[1]), { s: ["store"] });
  assert.equal(b.index, 2);
  ok("paying: Android Back four times in a row, with no tap between, leaves the cart open");
  const moves = b.calls.go.length;
  for (const way of [() => b.stack.back(), () => b.stack.close("cart"), () => b.stack.closeAll(), () => b.stack.reset("orders"), () => b.stack.reset(null), () => b.stack.open("store"), () => b.stack.switchTo("orders"), () => b.stack.discard()]) b.tap(way);
  assert.equal(b.calls.go.length, moves);
  assert.deepEqual(b.screens(), ["store", "cart"]);
  ok("paying: the back button, ×, the backdrop and the bottom bar leave the cart open");
  b.stack.setHold("cart", null);
  b.stack.close("cart");
  b.stack.reset("orders");
  b.flush();
  assert.equal(b.stack.getSnapshot().holdPrompt, null);
  assert.deepEqual(b.screens(), ["orders"]);
  assert.equal(b.index, 1);
  b.androidBack();
  assert.equal(b.index, 0);
  ok("paid: the cart closes, Orders opens over Home and one Back returns there");
  b.tap(() => b.stack.open("cart"));
  b.tap(() => b.stack.setHold("cart", "block"));
  b.stack.setHold("cart", null);
  b.stack.reset("orders");
  b.stack.close("cart");
  b.flush();
  assert.equal(b.index, 1);
  b.stack.setExitGuard(true);
  assert.deepEqual(b.screens(), ["orders"]);
  assert.equal(b.androidBack(), true);
  assert.deepEqual(b.screens(), []);
  assert.equal(b.androidBack(), true);
  assert.equal(b.stack.getSnapshot().exitPrompt, true);
  ok("bought: Back goes from Orders to Home and Back again asks before leaving, with no tap between");
  b.tap(() => b.stack.stay());
  b.tap(() => b.stack.open("cart"));
  b.tap(() => b.stack.setHold("cart", "block"));
  b.androidBack();
  b.stack.setHold("cart", null); // Cancelled or error: the spares go, the cart stays.
  b.flush();
  assert.deepEqual(navOf(b.entries[b.index]), { s: [nav.GUARD, "cart"] });
  assert.equal(b.stack.getSnapshot().holdPrompt, null);
  b.androidBack();
  assert.deepEqual(b.screens(), []);
  ok("payment cancelled: the cart stays open and one Back closes it");
}

// 17. NAV-4: unsaved product or hours: asked once, kept or discarded.
{
  const b = fakeBrowser();
  b.stack.start(false, "merchant");
  b.tap(() => b.stack.reset("menu"));
  b.tap(() => b.stack.open("menu/new"));
  b.androidBack();
  assert.deepEqual(b.screens(), ["menu"]);
  assert.equal(b.stack.getSnapshot().holdPrompt, null);
  ok("no changes: Back closes the product page without asking");
  b.tap(() => b.stack.open("menu/new"));
  b.stack.setHold("menu/new", "ask");
  assert.deepEqual(b.screens(), ["menu", "menu/new"]);
  b.androidBack();
  assert.equal(b.stack.getSnapshot().holdPrompt, "ask");
  assert.deepEqual(b.screens(), ["menu", "menu/new"]);
  b.tap(() => b.stack.keep());
  assert.equal(b.stack.getSnapshot().holdPrompt, null);
  assert.deepEqual(b.screens(), ["menu", "menu/new"]);
  assert.equal(b.androidBack() && b.androidBack(), true);
  assert.equal(b.stack.getSnapshot().holdPrompt, null);
  assert.deepEqual(b.screens(), ["menu", "menu/new"]);
  ok("unsaved changes: Back asks; Keep editing, or Back again, changes nothing");
  b.tap(); // Any tap renews the spares.
  assert.equal(b.androidBack() && b.androidBack() && b.androidBack(), true);
  assert.equal(b.stack.getSnapshot().holdPrompt, "ask");
  // A new order arrives now, two pages deep: the guard goes under them and nothing closes.
  b.tap(() => b.stack.keep());
  b.stack.setExitGuard(true);
  assert.deepEqual(b.screens(), ["menu", "menu/new"]);
  b.flush();
  assert.deepEqual(b.screens(), ["menu", "menu/new"]);
  assert.deepEqual(b.entries.slice(0, 4).map((state) => navOf(state)?.s), [undefined, [nav.GUARD], [nav.GUARD, "menu"], [nav.GUARD, "menu", "menu/new"]]);
  b.stack.setHold("menu/new", null); // Saved.
  b.flush();
  b.androidBack();
  b.androidBack();
  assert.deepEqual(b.screens(), []);
  assert.equal(b.androidBack(), true);
  assert.equal(b.stack.getSnapshot().exitPrompt, true);
  ok("an order that arrives two pages deep: nothing closes, and Back on the first section asks before leaving");
  b.tap(() => b.stack.stay());
  b.stack.setExitGuard(false);
  b.flush();
  b.tap(() => b.stack.reset("menu"));
  b.tap(() => b.stack.open("menu/new"));
  b.stack.setHold("menu/new", "ask");
  b.androidBack();
  b.tap(() => b.stack.discard());
  b.flush();
  assert.deepEqual(b.screens(), ["menu"]);
  assert.equal(b.index, 1);
  ok("Discard changes finishes the Back that was asked");
  b.tap(() => b.stack.open("store/hours"));
  b.stack.setHold("store/hours", "ask");
  b.tap(() => b.stack.reset("promos"));
  assert.equal(b.stack.getSnapshot().holdPrompt, "ask");
  assert.deepEqual(b.screens(), ["menu", "store/hours"]);
  b.tap(() => b.stack.discard());
  assert.deepEqual(b.screens(), ["promos"]);
  b.flush();
  assert.deepEqual(b.screens(), ["promos"]);
  assert.deepEqual(navOf(b.entries[b.index]), { s: ["promos"] });
  assert.equal(b.index, 1);
  ok("the bottom bar asks too, and Discard goes to the section that was tapped");
}

// 18. Bottom bar: one entry over the root, whatever was open.
{
  const b = fakeBrowser();
  b.stack.start(false, "customer");
  b.stack.setExitGuard(true);
  b.tap();
  b.tap(() => b.stack.reset("profile"));
  b.tap(() => b.stack.open("profile/help"));
  b.tap(() => b.stack.open("profile/notifications"));
  b.tap(() => b.stack.reset("orders"));
  b.flush();
  assert.deepEqual(navOf(b.entries[b.index]), { s: [nav.GUARD, "orders"] });
  b.tap(() => b.stack.reset("super"));
  assert.equal(b.index, 2);
  b.tap(() => b.stack.reset(null));
  b.flush();
  assert.deepEqual(b.screens(), []);
  assert.equal(b.stack.getSnapshot().exitPrompt, false);
  b.androidBack();
  assert.equal(b.stack.getSnapshot().exitPrompt, true);
  ok("sections replace each other; from Home with an order in progress, Back asks before leaving");
}

// 19. Role switch: the next view takes the history over, never a double back.
{
  const b = fakeBrowser();
  b.stack.start(false, "customer");
  b.tap(() => b.stack.open("profile"));
  b.stack.setHold("profile", "ask");
  b.stack.noteActivation();
  assert.equal(b.stack.getModule(), "customer"); // Rider's first draw still ignores these screens.
  b.stack.stop(); // Customer unmounts...
  b.stack.setExitGuard(true); // ...the Rider view's effect...
  b.stack.start(true, "rider"); // ...then its provider's.
  b.stack.afterActivation();
  b.flush();
  b.runTimers();
  assert.equal(b.stack.getModule(), "rider");
  assert.deepEqual(b.calls.go, [-4]); // The page and its three spares.
  assert.deepEqual(b.screens(), []);
  assert.deepEqual(navOf(b.entries[b.index]), { s: [nav.GUARD] });
  assert.equal(b.index, 1);
  ok("Customer profile -> Rider: one step back, then the Rider guard; nothing of Customer stays");
}

// 20. The header's menus (Account, Demo, their language list) over any page.
{
  const b = fakeBrowser();
  assert.equal(b.stack.isRunning(), false);
  b.stack.start(false, "customer");
  assert.equal(b.stack.isRunning(), true);
  b.tap(() => b.stack.reset("orders"));
  b.tap(() => b.stack.open("header/demo"));
  b.tap(() => b.stack.open("header/demo/language"));
  b.androidBack();
  assert.deepEqual(b.screens(), ["orders", "header/demo"]);
  b.androidBack();
  assert.deepEqual(b.screens(), ["orders"]);
  assert.deepEqual(b.calls.go, []);
  ok("header menu: Back closes the language list, then the menu, and the page under them stays");
  b.tap(() => b.stack.open("header/demo"));
  b.tap(() => b.stack.open("header/account"));
  assert.deepEqual(b.screens(), ["orders", "header/account"]);
  b.tap(() => b.stack.open("store"));
  assert.deepEqual(b.screens(), ["orders", "store"]);
  b.androidBack();
  assert.deepEqual(b.screens(), ["orders"]);
  ok("what opens next takes the menu's place: a closed menu never comes back on Back");
  b.tap(() => b.stack.open("store"));
  b.tap(() => b.stack.open("header/demo"));
  b.tap(() => b.stack.back());
  b.flush();
  assert.deepEqual(b.screens(), ["orders"]);
  b.tap(() => b.stack.open("header/demo"));
  b.tap(() => b.stack.switchTo("orders/delivered"));
  b.flush();
  assert.deepEqual(navOf(b.entries[b.index]), { s: ["orders/delivered"] });
  assert.equal(b.index, 1);
  ok("the back button and the tabs of the page act on the page, and take the open menu with them");
  b.tap(() => b.stack.open("header/account"));
  b.stack.stop(); // Admin: no view keeps its screens.
  b.runTimers();
  b.flush();
  assert.equal(b.stack.isRunning(), false);
  assert.deepEqual(b.screens(), []);
  assert.equal(b.index, 0);
  ok("Customer -> Admin with a menu open: it closes and nothing stays in the history");
}

// 21. A header menu over unsaved changes: closed without asking; the page still asks.
{
  const b = fakeBrowser();
  b.stack.start(false, "merchant");
  b.tap(() => b.stack.reset("menu"));
  b.tap(() => b.stack.open("menu/new"));
  b.tap(() => b.stack.setHold("menu/new", "ask"));
  b.tap(() => b.stack.open("header/account"));
  b.androidBack();
  assert.equal(b.stack.getSnapshot().holdPrompt, null);
  assert.deepEqual(b.screens(), ["menu", "menu/new"]);
  b.androidBack();
  assert.equal(b.stack.getSnapshot().holdPrompt, "ask");
  b.tap(() => b.stack.keep());
  b.tap(() => b.stack.open("header/account"));
  b.tap(() => b.stack.back());
  assert.equal(b.stack.getSnapshot().holdPrompt, "ask");
  b.tap(() => b.stack.discard());
  b.flush();
  assert.deepEqual(b.screens(), ["menu"]);
  assert.equal(b.index, 1);
  ok("unsaved changes under a header menu: the menu closes freely, the page asks before closing");
}

// 22. Sign-in and sign-up of Merchant and Rider: Back returns, it does not leave.
{
  const b = fakeBrowser();
  b.stack.start(false, "rider-access");
  b.tap(() => b.stack.open("register"));
  b.androidBack();
  assert.deepEqual(b.screens(), []);
  ok("nothing typed: Back returns from the sign-up to the sign-in without asking");
  b.tap(() => b.stack.open("register"));
  b.tap(() => b.stack.setHold("register", "ask"));
  b.tap(() => b.stack.open("register/sign"));
  b.tap(() => b.stack.open("register/contract"));
  b.androidBack();
  assert.deepEqual(b.screens(), ["register", "register/sign"]);
  b.androidBack();
  assert.deepEqual(b.screens(), ["register"]);
  assert.equal(b.stack.getSnapshot().holdPrompt, null);
  assert.equal(b.androidBack(), true);
  assert.equal(b.stack.getSnapshot().holdPrompt, "ask");
  assert.deepEqual(b.screens(), ["register"]);
  ok("agreement -> signature -> details: one step per Back, and what was typed is not lost without asking");
  b.tap(() => b.stack.keep());
  b.tap(() => b.stack.open("register/sign"));
  b.stack.setHold("register", null); // Sent.
  b.stack.close("register/sign");
  b.flush();
  assert.deepEqual(b.screens(), ["register"]);
  assert.equal(b.androidBack(), true);
  assert.deepEqual(b.screens(), []);
  assert.equal(b.stack.getSnapshot().holdPrompt, null);
  ok("request sent: Back returns to the sign-in, with nothing left to ask");
  b.tap(() => b.stack.open("register"));
  b.stack.noteActivation();
  b.stack.stop(); // Access granted: the panel takes the history over.
  b.stack.start(true, "rider");
  b.stack.afterActivation();
  b.flush();
  b.runTimers();
  assert.deepEqual(b.screens(), []);
  assert.equal(b.index, 0);
  ok("access granted: the panel starts on its first screen, with no sign-up behind it");
}

// 22b. v1.3.0: Back of OmniDrop for Android asks the page first. One press, one step.
{
  const b = fakeBrowser();
  assert.equal(b.stack.deviceBack(), false);
  b.stack.start(false, "customer");
  assert.equal(b.stack.deviceBack(), false);
  b.tap(() => b.stack.open("profile"));
  b.tap(() => b.stack.open("profile/wallet"));
  assert.equal(b.stack.deviceBack(), true);
  assert.equal(b.stack.deviceBack(), true); // Double press before the first one lands.
  b.flush();
  assert.deepEqual(b.screens(), ["profile"]);
  assert.equal(b.stack.deviceBack(), true);
  b.flush();
  assert.deepEqual(b.screens(), []);
  assert.equal(b.index, 0);
  assert.equal(b.stack.deviceBack(), false);
  ok("Android app: Back closes one screen per press and only at the root is left to Android");
  b.stack.setExitGuard(true);
  b.tap();
  assert.equal(b.stack.deviceBack(), true);
  b.flush();
  assert.equal(b.stack.getSnapshot().exitPrompt, true);
  assert.equal(b.stack.deviceBack(), true);
  assert.equal(b.stack.getSnapshot().exitPrompt, false);
  assert.equal(b.stack.deviceBack(), true);
  b.flush();
  assert.equal(b.stack.getSnapshot().exitPrompt, true);
  ok("Android app: with a shift or order active Back asks; Back again stays, and the next one asks again");
}
{
  const b = fakeBrowser();
  b.stack.start(false, "customer");
  b.tap(() => b.stack.open("cart"));
  b.tap(() => b.stack.setHold("cart", "block"));
  for (let press = 0; press < 6; press += 1) {
    assert.equal(b.stack.deviceBack(), true);
    b.flush();
    assert.deepEqual(b.screens(), ["cart"]);
  }
  ok("Android app: Back never leaves the cart while it is paying");
}

// 23. The views use the stack; only the provider listens to popstate.
{
  const customer = readFileSync("components/omnidrop/customer-view.tsx", "utf8");
  const merchant = readFileSync("components/omnidrop/merchant-view.tsx", "utf8");
  const cart = readFileSync("components/omnidrop/cart-sheet.tsx", "utf8");
  const around = ["app-header", "preview-access-screen", "testnet-access", "role-onboarding-form"]
    .map((name) => readFileSync(`components/omnidrop/${name}.tsx`, "utf8"))
    .join("\n");
  const ids = [...(customer + merchant + around).matchAll(/(?:nav\.(?:open|reset|close)|useNavigationWindow)\("([^"]+)"\)|LanguageSelector (?:compact )?screen="([^"]+)"/g)].map((match) => match[1] ?? match[2]);
  for (const id of ["menu/remove", "profile/help/issue", "header/account", "header/demo", "header/account/language", "header/demo/language", "register", "register/sign", "register/contract"]) {
    assert.ok(ids.includes(id), id);
  }
  for (const id of [...ids, "store/hours", "store/team", "store/account", "orders/delivered", "orders/cancelled"]) assert.ok(nav.isScreenId(id), id);
  for (const page of ["personal", "coupons", "plus", "help", "addresses", "favorites", "wallet", "notifications", "legal"]) {
    assert.ok(nav.isScreenId(`profile/${page}`), page);
  }
  ok("every Customer, Merchant, header and access screen id is valid for the history");
  assert.ok(cart.indexOf('setHold("cart", "block")') < cart.indexOf("await runCheckout()"));
  assert.match(cart, /finally \{\s*payingRef\.current = false;\s*setHold\("cart", null\);/);
  ok("the cart is held from the first tap on Pay and always freed at the end");
}

console.log(results.join("\n"));
console.log(`\n${results.length} checks passed`);
