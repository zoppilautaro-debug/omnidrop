// node --no-warnings --experimental-strip-types scripts/check-i18n.mjs [--json]
import { readFile, readdir } from "node:fs/promises";
import { registerHooks } from "node:module";
import { LANGUAGE_OPTIONS, attributes } from "../lib/i18n/languages.ts";

registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.includes("/lib/i18n/") && specifier.startsWith("./") && !specifier.endsWith(".ts")) {
      return next(specifier + ".ts", context);
    }
    return next(specifier, context);
  },
});
const { loaders } = await import("../lib/i18n/loaders.ts");
const { translate } = await import("../lib/i18n/resolve.ts");
const problems = [];
const check = (ok, message) => { if (!ok) problems.push(message); };
function flatten(tree, prefix = "", out = new Map()) {
  for (const [name, value] of Object.entries(tree)) {
    const key = prefix + name;
    if (value && typeof value === "object" && !Array.isArray(value)) flatten(value, key + ".", out);
    else out.set(key, value);
  }
  return out;
}
const ids = LANGUAGE_OPTIONS.map(o => o.id);
const files = (await readdir(new URL("../lib/i18n/locales/", import.meta.url))).filter(f => f.endsWith(".ts"));
check(ids.length === 51 && new Set(ids).size === 51, "Expected 51 distinct locales");
check(files.length === ids.length && Object.keys(loaders).length === ids.length, "Loader/file count mismatch");
check(attributes("zh").lang === "zh-Hans" && attributes("zh-TW").lang === "zh-Hant-TW", "Chinese scripts");
const en = await loaders.en();
const base = flatten(en);
check(translate({}, en, "nav.customer") === en.nav.customer, "English fallback");
const placeholders = text => (text.match(/\{[\w.-]+\}/g) ?? []).sort().join("|");
const fileNames = text => (text.match(/[\w-]+\.apk/g) ?? []).join("|");
const brands = ["OmniDrop", "$OMNI", "Pi Network", "Pi Browser", "Test-Pi", "Testnet", "Mainnet", "Supabase", "Android", "OpenStreetMap"];
const report = [];
for (const id of ids) {
  const start = problems.length;
  const expectedDir = ["ar", "fa", "he", "ur"].includes(id) ? "rtl" : "ltr";
  check(attributes(id).dir === expectedDir, id + " direction");
  if (!files.includes(id + ".ts") || !Object.hasOwn(loaders, id)) {
    problems.push(id + " missing module");
    continue;
  }
  const tree = await loaders[id]();
  check(tree === (await import("../lib/i18n/locales/" + id + ".ts")).default, id + " wrong loader");
  const current = flatten(tree);
  const equal = [];
  let missing = 0, placeholdersFailed = 0;
  for (const [key, original] of base) {
    const text = current.get(key);
    if (typeof text !== "string" || !text.trim()) {
      missing++;
      problems.push(id + " missing string " + key);
      continue;
    }
    if (placeholders(text) !== placeholders(original)) {
      placeholdersFailed++;
      problems.push(id + " placeholders " + key);
    }
    check(fileNames(text) === fileNames(original), id + " file name " + key);
    check(!/�|[①-⑳]|ZXQ\d|Ã©|â€™/.test(text), id + " encoding " + key);
    for (const brand of brands) {
      check(!original.includes(brand) || text.includes(brand), id + " " + brand + " " + key);
    }
    if (id !== "en" && text === original && /[a-z]{3}/i.test(text) && !brands.includes(text)) equal.push(key);
  }
  for (const key of current.keys()) check(base.has(key), id + " unexpected " + key);
  report.push({ id, keys: base.size, present: base.size - missing, missing, placeholdersFailed,
    errors: problems.length - start, sameAsEnglish: equal.length, ...(process.argv.includes("--details") && { equal }) });
}

// Catch typos introduced while moving literal UI copy into the catalog.
for (const folder of ["components/omnidrop", "components", "app/privacy", "app/terms"]) {
  for (const file of await readdir(folder)) {
    if (!file.endsWith(".tsx")) continue;
    const source = await readFile(folder + "/" + file, "utf8");
    for (const [,key] of source.matchAll(/\bt\("([a-zA-Z0-9_.-]+)"\s*[,)]/g)) {
      check(base.has(key), file + " unknown key " + key);
    }
  }
}
if (process.argv.includes("--json")) console.log(JSON.stringify({report, problems}, null, 2));
else {
  console.table(report);
  console.log(ids.length + " locales, " + base.size + " keys, " + problems.length + " errors");
  if (problems.length) console.error(problems.slice(0, 30).join("\n"));
}
if (problems.length) process.exitCode = 1;
