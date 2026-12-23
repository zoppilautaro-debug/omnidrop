import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
test("operator requests, order audit, older orders and evaluator tour in all 51 languages", async () => {
  const flat = (tree, prefix) => Object.entries(tree).flatMap(([key, value]) =>
    typeof value === "object" ? flat(value, `${prefix}.${key}`) : [[`${prefix}.${key}`, value]]);
  const texts = async id => {
    const map = (await import(`../lib/i18n/locales/${id}.ts`)).default;
    return new Map(["operators", "audit", "history", "tour"].flatMap(name => flat(map[name], name)));
  };
  const holes = text => (text.match(/\{\w+\}/g) ?? []).sort().join();
  const en = await texts("en");
  assert.equal(en.size, 74);
  for (const {id, dir} of LANGUAGE_OPTIONS) {
    const own = await texts(id);
    assert.deepEqual([...own.keys()], [...en.keys()], id);
    const english = [];
    for (const [key, text] of own) {
      assert.ok(text.trim(), `${id} ${key}`);
      assert.equal(holes(text), holes(en.get(key)), `${id} ${key} placeholders`);
      if (dir === "rtl") assert.match(text, /[\u0590-\u06ff]/, `${id} ${key}`);
      if (id !== "en" && text === en.get(key)) english.push(key);
    }
    // "Date" is also the French word, and the app says "Riders" in Spanish.
    assert.deepEqual(english, { fr: ["operators.date"], es: ["operators.riders"] }[id] ?? [], id);
  }
});
test("the evaluator tour names buttons that exist, with their own text in every language", async () => {
  const source = readFileSync(new URL("../components/omnidrop/evaluator-guide.tsx", import.meta.url), "utf8");
  const buttons = Function(`return ${source.match(/const TOUR_BUTTONS[^=]*= (\{[\s\S]*?\n\});/)[1]}`)();
  assert.deepEqual(Object.keys(buttons), ["customer", "merchant", "rider", "admin"]);
  for (const {id} of LANGUAGE_OPTIONS) {
    const map = (await import(`../lib/i18n/locales/${id}.ts`)).default;
    for (const [role, names] of Object.entries(buttons)) {
      assert.deepEqual(map.tour[role].match(/\{\w+\}/g).sort(), Object.keys(names).map(name => `{${name}}`).sort(), `${id} ${role}`);
      for (const key of Object.values(names)) {
        const text = key.split(".").reduce((value, part) => value?.[part], map);
        assert.ok(typeof text === "string" && text.trim(), `${id} ${key}`);
      }
    }
  }
});
test("the new /admin sections keep no text of their own", () => {
  const read = path => readFileSync(new URL(`../components/omnidrop/${path}`, import.meta.url), "utf8");
  const admin = read("control-tower-view.tsx");
  const part = (start, end) => {
    const from = admin.indexOf(start);
    const to = admin.indexOf(end, from);
    assert.ok(from >= 0 && to > from, start);
    return admin.slice(from, to).replace(/^\s*(?:\/\*|\*|\/\/).*$/gm, "");
  };
  const own = [
    // Approval of stores and riders, sign-ups of both kinds and rider documents.
    part("function ApprovalStatusActions(", "/** Admin decision on a store"),
    part("function OnboardingRequests(", "function AdPricingEditor("),
    part("function RiderDocumentReview(", "export function ControlTowerView("),
    read("order-settlement.tsx"), read("order-history.tsx"), read("evaluator-guide.tsx"),
  ];
  for (const source of own) {
    // `language` only knows es/en: texts, dates and amounts follow the real locale.
    assert.doesNotMatch(source, /\bes \?|\blanguage\b|[áéíóúñ¿¡]/i);
  }
  // The store file and the list of actors still hand `language` to panels of other blocks.
  const files = part("function MerchantFullPage(", "/** Merit awards") + part('{activeSection === "actors" && (', '{activeSection === "audit" && (');
  assert.doesNotMatch(files, /\bes \?|[áéíóúñ¿¡]/i);
  for (const source of [...own.slice(0, 3), files]) {
    // Words between tags, or in the props a person reads or hears.
    assert.doesNotMatch(source, />\s*[A-Za-z]{3,}[^<>{}=;]*<\/|(?:label|title|alt|placeholder|value|aria-label)=\{?["`][A-Z]?[a-z]{2,}/);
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