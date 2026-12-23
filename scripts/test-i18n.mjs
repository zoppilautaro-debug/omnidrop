import assert from "node:assert/strict";
import test from "node:test";
import { LANGUAGE_OPTIONS, isLanguage, attributes, detectLanguage } from "../lib/i18n/languages.ts";
import { registerHooks } from "node:module";
registerHooks({
  resolve(specifier, context, next) {
    return next(specifier === "./languages" ? "./languages.ts" : specifier, context);
  },
});
const { translate, createLoader, readPreference, persistPreference, isFirstVisit } = await import("../lib/i18n/resolve.ts");

test("51 unique choices, distinct Chinese scripts and RTL reset", () => {
  assert.equal(new Set(LANGUAGE_OPTIONS.map(o => o.id)).size, 51);
  assert.equal(isLanguage("constructor"), false);
  assert.equal(attributes("zh").lang, "zh-Hans");
  assert.equal(attributes("zh-TW").lang, "zh-Hant-TW");
  assert.deepEqual(LANGUAGE_OPTIONS.filter(o => o.dir === "rtl").map(o => o.id).sort(), ["ar","fa","he","ur"]);
  assert.equal(attributes("ar").dir, "rtl");
  assert.equal(attributes("es").dir, "ltr");
});
test("preferences survive reload and blocked storage is safe", () => {
  let value = "unknown";
  const storage = { getItem: () => value, setItem: (_, v) => {value = v;} };
  assert.equal(readPreference(storage), "en");
  persistPreference(storage, "ja");
  assert.equal(readPreference(storage), "ja");
  const blocked = {getItem(){throw Error()},setItem(){throw Error()}};
  assert.equal(readPreference(blocked), "en");
  persistPreference(blocked, "ar");
});
test("first visit: asked once, never with blocked storage", () => {
  let value = null;
  const storage = { getItem: () => value, setItem: (_, v) => { value = v; } };
  assert.equal(isFirstVisit(storage), true);
  persistPreference(storage, "en");
  assert.equal(isFirstVisit(storage), false);
  assert.equal(isFirstVisit({ getItem() { throw Error(); } }), false);
});
test("the browser's language maps to one of the 51", () => {
  for (const { id } of LANGUAGE_OPTIONS) assert.equal(detectLanguage([id]), id);
  for (const [tags, id] of [
    [["es-AR", "en"], "es"], [["pt-BR"], "pt"], [["zh-CN"], "zh"], [["zh"], "zh"], [["zh-Hans-HK"], "zh"],
    [["zh-HK"], "zh-TW"], [["zh-Hant"], "zh-TW"], [["tl-PH"], "fil"], [["nb-NO"], "no"], [["iw-IL"], "he"],
    [["in"], "id"], [["xx", "fr-CA"], "fr"], [["xx"], null], [[], null],
  ]) assert.equal(detectLanguage(tags), id, tags.join());
});
test("welcome and Back texts (NAV-3, NAV-4) in all 51 languages", async () => {
  for (const { id } of LANGUAGE_OPTIONS) {
    const { nav, picker } = (await import(`../lib/i18n/locales/${id}.ts`)).default;
    for (const key of ["exitOrder", "exitStore", "payingHold", "unsavedTitle", "unsavedKeep", "unsavedDiscard"]) {
      assert.ok(nav[key]?.trim(), `${id} nav.${key}`);
    }
    assert.ok(picker.welcomeTitle?.trim(), id);
    assert.equal(picker.welcomeContinue.split("{language}").length, 2, id);
  }
});
test("Demo Local and Testnet pilot access texts in all 51 languages", async () => {
  for (const { id } of LANGUAGE_OPTIONS) {
    const { ui } = (await import(`../lib/i18n/locales/${id}.ts`)).default;
    const { freeAccess, withPiAccount, withApproval } = ui.authLoadingScreen;
    assert.ok(freeAccess?.trim() && withApproval?.trim(), id);
    assert.match(withPiAccount, /Pi/, id);
    if (id !== "en") assert.notEqual(withApproval, "With a real sign-up, approved by the team.", id);
  }
});
test("compact header texts (CAB-5) in all 51 languages", async () => {
  const keys = ["header.account", "header.cityNotSaved", "customer.home.chooseAddress",
    "customer.profile.preferences", "customer.profile.referenceCurrency", "customer.profile.currencyNote",
    "customer.profile.rateEstimate", "customer.profile.adjustRate", "customer.profile.rateLabel",
    "customer.profile.invalidRate", "customer.profile.rateTemporary", "customer.profile.applyRate",
    "merchant.personalPreferences"];
  const lookup = (map, key) => key.split(".").reduce((value, part) => value?.[part], map);
  const holes = text => (text.match(/\{\w+\}/g) ?? []).sort().join();
  const en = (await import("../lib/i18n/locales/en.ts")).default;
  for (const {id, dir} of LANGUAGE_OPTIONS) {
    const map = (await import(`../lib/i18n/locales/${id}.ts`)).default;
    for (const key of keys) {
      const text = lookup(map, key);
      assert.ok(typeof text === "string" && text.trim(), `${id} ${key}`);
      assert.equal(holes(text), holes(lookup(en, key)), `${id} ${key} placeholders`);
    }
    assert.match(lookup(map, "customer.profile.currencyNote"), /Test-Pi/, id);
    assert.match(lookup(map, "customer.profile.rateEstimate"), /1 π ≈ \{value\} \{code\}/, id);
    if (dir === "rtl") assert.match(lookup(map, "customer.profile.preferences"), /[\u0590-\u06ff]/, id);
  }
});
test("nested and blank fallback", () => {
  const en = {a:{b:"Hi"}};
  assert.equal(translate({a:{b:" "}},en,"a.b"),"Hi");
  assert.equal(translate({},en,"a.b"),"Hi");
  assert.equal(translate({},en,"a.c"),"a.c");
});
test("deduplicate concurrent loads, retry failures and ignore stale responses", async () => {
  let count=0, finish;
  const loader=createLoader(async id=>{
    count++;
    if(id==="fr") return new Promise(done=>{finish=done});
    if(count===2) throw Error("offline");
    return {name:id};
  });
  const session=loader.session();
  let selected;
  const apply=d=>{selected=d.name};
  const first=session("fr",apply);
  const second=session("fr",apply);
  await assert.rejects(session("ja",apply));
  await session("ja",apply);
  finish({name:"fr"});
  await Promise.all([first,second]);
  assert.equal(selected,"ja");
  await session("ja",apply);
  assert.equal(count,3);
});