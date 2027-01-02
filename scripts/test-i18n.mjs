import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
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
  // Nothing chosen yet: the phone's language. A saved choice always wins.
  assert.equal(readPreference({ getItem: () => null }, ["pt-BR", "en-US"]), "pt");
  assert.equal(readPreference({ getItem: () => null }, ["xx"]), "en");
  assert.equal(readPreference(blocked, ["ar-EG"]), "ar");
  assert.equal(readPreference(storage, ["es-AR"]), "ja");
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
test("the app is offered by its name, never as an Android one, in all 51 languages", async () => {
  for (const { id } of LANGUAGE_OPTIONS) {
    const file = readFileSync(new URL(`../lib/i18n/locales/${id}.ts`, import.meta.url), "utf8");
    assert.doesNotMatch(file, /Android/i, id);
    assert.equal((await import(`../lib/i18n/locales/${id}.ts`)).default.nativeApp.download.split("{app}").length, 2, id);
  }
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
test("operator requests, own stores, order audit, older orders, evaluator tour, permissions, reports and updates in all 51 languages", async () => {
  const flat = (tree, prefix) => Object.entries(tree).flatMap(([key, value]) =>
    typeof value === "object" ? flat(value, `${prefix}.${key}`) : [[`${prefix}.${key}`, value]]);
  const texts = async id => {
    const map = (await import(`../lib/i18n/locales/${id}.ts`)).default;
    return new Map(["operators", "audit", "history", "tour", "ownStore", "alerts", "report", "update"].flatMap(name => flat(map[name], name)));
  };
  const holes = text => (text.match(/\{\w+\}/g) ?? []).sort().join();
  const en = await texts("en");
  assert.equal(en.size, 123);
  for (const {id, dir} of LANGUAGE_OPTIONS) {
    const own = await texts(id);
    assert.deepEqual([...own.keys()], [...en.keys()], id);
    const english = [];
    for (const [key, text] of own) {
      assert.ok(text.trim(), `${id} ${key}`);
      assert.equal(holes(text), holes(en.get(key)), `${id} ${key} placeholders`);
      if (dir === "rtl") assert.match(text, /[\u0590-\u06ff]/, `${id} ${key}`);
      // "Autostart" is the same word in eleven of them.
      if (id !== "en" && key !== "alerts.autostart" && text === en.get(key)) english.push(key);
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
/** Source files under a folder. */
const sources = (folder, type) => readdirSync(new URL(`../${folder}`, import.meta.url), { recursive: true })
  .map(name => `${folder}/${String(name).replaceAll("\\", "/")}`).filter(path => type.test(path));
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
// components/ui: ready-made pieces, almost all unused; the ones in use get their texts from the screens.
const SCREENS = [...sources("components", /\.tsx$/), ...sources("app", /\.tsx$/)].filter(path => !path.startsWith("components/ui/"));

test("no screen keeps text of its own: only brands, units, names and the legal contract", async () => {
  const ts = (await import("typescript")).default;
  const ALLOWED = new Set(["OMNI", "Pi Browser", "SHA", "OmniDrop", "OmniDrop π", "OmniDrop Plus", "Demo", "Demo Local", "Test-Pi", "KYC", "ID", "UTC", "km",
    "Mar del Plata", "Google Maps", "OpenStreetMap", "@username", "soporte@omnidrop.app", "https://",
    // Splash (about a second, before any language loads) and legal pages: the line Pi asks for.
    "Independent application compatible with Pi Network"]);
  // Demo riders, page titles for the browser tab, and the console (never on screen).
  const skip = node => (ts.isVariableDeclaration(node) && ["CONTRACTS", "metadata"].includes(node.name.getText()))
    || (ts.isCallExpression(node) && /^console\.|\bError$/.test(node.expression.getText())) || ts.isNewExpression(node);
  const SHOWN = /^(label|title|alt|placeholder|aria-label|closeLabel|text|description)$/;
  const found = [];
  for (const path of SCREENS) {
    const file = ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const visit = node => {
      if (skip(node)) return;
      const text = ts.isJsxText(node) ? node.text
        : ts.isStringLiteralLike(node) && (/[áéíóúñ¿¡]/i.test(node.text)
          || (ts.isJsxAttribute(node.parent) && SHOWN.test(node.parent.name.getText()))
          || (ts.isJsxExpression(node.parent) && !ts.isJsxAttribute(node.parent.parent))) ? node.text : "";
      const words = text.replace(/\s+/g, " ").trim().replace(/^[^\p{L}@]+|[^\p{L}/]+$/gu, "");
      const name = /^\p{Lu}\p{Ll}+(?: \p{Lu}\p{Ll}+)?$/u.test(words) && /[áéíóúñ]/.test(words) && path.endsWith("control-tower-view.tsx");
      if (/\p{L}{2,}/u.test(words) && !ALLOWED.has(words) && !name) found.push(`${path}: ${words.slice(0, 80)}`);
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  assert.deepEqual(found, []);
});
test("no text is chosen between Spanish and English in the code: 51 languages everywhere", () => {
  // Left on purpose: the Mainnet lock (R6) of lib/system-config.ts, and the legal pages, which only
  // add in the other 50 languages that the Spanish text is the valid one.
  const code = [...SCREENS, ...sources("contexts", /\.tsx$/), ...sources("lib/omnidrop", /\.tsx?$/)]
    .filter(path => !/^app\/(privacy|terms)\//.test(path));
  assert.ok(code.length > 60);
  for (const path of code) {
    assert.doesNotMatch(read(path), /\b(?:language|locale|lang)\s*[!=]==?\s*["'`]e[sn]["'`]|\bisSpanish\b|\bes\s*:\s*["'`][^"'`]*["'`],\s*en\s*:/, path);
  }
});
test("texts kept in the data (shifts, tickets, promotions, menus) are keys that exist in the 51 catalogs", async () => {
  const es = (await import("../lib/i18n/locales/es.ts")).default;
  const lookup = key => key.split(".").reduce((value, part) => value?.[part], es);
  const code = [...SCREENS, ...sources("contexts", /\.tsx$/), ...sources("lib/omnidrop", /\.tsx?$/), "lib/i18n/languages.ts", "lib/i18n/rider-apk.ts"].map(read).join("\n");
  const groups = Object.keys(es).filter(name => name !== "app").join("|");
  // Every quoted "group.name.name" of the code, and every `group.name.${…}` that is completed at run time.
  const keys = new Set([...code.matchAll(new RegExp(`["'\`]((?:${groups})(?:\\.[A-Za-z0-9_]+){1,5})["'\`]`, "g"))].map(match => match[1]));
  const built = new Set([...code.matchAll(new RegExp(`\`((?:${groups})(?:\\.[A-Za-z0-9_]+){1,4})\\.\\$\\{`, "g"))].map(match => match[1]));
  assert.ok(keys.size > 1500 && built.size > 10, `${keys.size} keys, ${built.size} groups`);
  assert.deepEqual([...keys].filter(key => lookup(key) === undefined), []);
  assert.deepEqual([...built].filter(key => typeof lookup(key) !== "object"), []);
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