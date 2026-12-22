// NAV-1 checks: the navigation stack over a fake browser history (no DOM, no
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

/** Browser history: go() lands later (flush), like a real popstate. */
function fakeBrowser(initial = [NEXT_STATE], current = initial.length - 1) {
  const entries = initial.map((state) => structuredClone(state));
  let index = current;
  const queued = [];
  const timers = [];
  const calls = { push: 0, replace: 0, go: [] };
  let stack;
  const history = {
    get state() {
      return structuredClone(entries[index]);
    },
    pushState(data) {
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
    /** Android Back pressed by the rider (not the app's own go()). */
    androidBack() {
      if (index === 0) return false;
      index -= 1;
      stack.land(structuredClone(entries[index]));
      return true;
    },
    runTimers() {
      while (timers.length > 0) timers.shift().callback();
    },
    /** One tap: capture, the app's handler, bubble. */
    tap(handler = () => undefined) {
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

// 8. One tap = one entry, and the guard leaves quietly when the shift ends.
{
  const b = fakeBrowser();
  b.stack.start(false);
  b.stack.setExitGuard(true);
  b.tap(() => b.stack.open("menu"));
  assert.equal(b.calls.push, 1);
  assert.deepEqual(navOf(b.entries[b.index]), { s: ["menu"] });
  ok("a tap that opens a screen adds only that screen (never screen + guard at once)");
  b.tap(() => b.stack.closeAll());
  b.flush();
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
    { [nav.NAV_STATE_KEY]: { s: Array(9).fill("menu") } },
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
  assert.deepEqual(b.calls.go, [-1]);
  b.flush();
  assert.equal(b.index, 0);
  ok("leaving the Rider module (role switch) removes its entries: no stale Back elsewhere");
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
  assert.equal(rider.match(/openCompanionApp\(/g)?.length, 2);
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
  store.set("omnidrop_operator_access:rider", JSON.stringify({ ...saved, savedAt: now, lockedRiderId: "rider 1; drop" }));
  assert.equal(access.recallOperator(tab, "uid-1", "rider", now), null);
  assert.equal(store.has("omnidrop_operator_access:rider"), false);
  store.set("omnidrop_operator_access:rider", "{not json");
  assert.equal(access.recallOperator(tab, "uid-1", "rider", now), null);
  const blocked = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); }, removeItem: () => undefined };
  access.rememberOperator(blocked, "uid-1", "rider", granted, now);
  assert.equal(access.recallOperator(blocked, "uid-1", "rider", now), null);
  ok("a changed or broken saved copy is ignored, and blocked storage is safe");
}

console.log(results.join("\n"));
console.log(`\n${results.length} checks passed`);
