// CAB-6 (PLAN_CABECERA_COMPACTA.md): the compact header by role, the account
// and Demo menus, My Profile → Preferences (language and reference currency),
// the π price format and the Rider language dialog in the navigation stack.
// Server render (react-dom/server) and plain logic over a fake history: no
// browser, no network, no storage. The contexts the header reads (Pi session,
// orders, team, navigation, language) are replaced by small stand-ins.
// Run from the project root:
// node --no-warnings --experimental-strip-types --test scripts/test-compact-header.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import React from "react";
import ReactDOMServer from "react-dom/server";
import ts from "typescript";

const ROOT = pathToFileURL(`${process.cwd()}/`).href;
const read = (path) => readFileSync(new URL(path, ROOT), "utf8");

const MOCKS = {
  "@/contexts/pi-auth-context": "export const usePiAuth = () => globalThis.__test.auth;",
  "@/lib/omnidrop/store": "export const useOmnidrop = () => globalThis.__test.store;",
  "@/contexts/subaccount-context": "export const useSubAccounts = () => globalThis.__test.sub;",
  "@/contexts/merchant-operations-context":
    "export const useMerchantOperations = () => ({ resetMerchantDemoState() {} });",
  "@/contexts/omnidrop-navigation-context":
    `export const useOmniNavigation = () => globalThis.__test.nav;
export const useNavigationWindow = (id) => id === undefined ? [false, () => {}] : [
  globalThis.__test.nav.top === id,
  (open) => (open ? globalThis.__test.nav.open(id) : globalThis.__test.nav.close(id)),
];`,
  "@/lib/i18n": `export { LANGUAGE_OPTIONS } from ${JSON.stringify(`${ROOT}lib/i18n/languages.ts`)};
export const useTranslation = () => globalThis.__test.i18n;`,
  // Keeps the language dialog's props, so its open state and onOpenChange can be checked.
  "dialog-spy": `export function Dialog(props) { globalThis.__test.dialog = props; return props.children; }
export const DialogTrigger = ({ children }) => children;
export const DialogContent = () => null;
export const DialogTitle = ({ children }) => children;
export const DialogClose = ({ children }) => children;`,
};
const EXTENSIONS = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];
const isProjectFile = (url) => url.startsWith(ROOT) && !url.includes("/node_modules/");

// "@/" paths, extensionless imports and .tsx files, as Next.js resolves them.
registerHooks({
  resolve(specifier, context, next) {
    const parent = context.parentURL ?? "";
    if (specifier === "@/components/ui/dialog" && parent.endsWith("?spy")) {
      return { url: "mock:dialog-spy", shortCircuit: true };
    }
    if (Object.hasOwn(MOCKS, specifier)) return { url: `mock:${specifier}`, shortCircuit: true };
    if (parent.startsWith("mock:")) return next(specifier, { ...context, parentURL: import.meta.url });
    const base = specifier.startsWith("@/")
      ? new URL(specifier.slice(2), ROOT).href
      : /^\.\.?\//.test(specifier) && isProjectFile(parent)
        ? new URL(specifier, parent).href
        : null;
    for (const extension of base ? EXTENSIONS : []) {
      const path = fileURLToPath(base + extension);
      if (existsSync(path) && statSync(path).isFile()) return { url: base + extension, shortCircuit: true };
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.startsWith("mock:")) return { format: "module", source: MOCKS[url.slice(5)], shortCircuit: true };
    const file = url.replace(/\?.*$/, "");
    if (!isProjectFile(file) || !/\.tsx?$/.test(file)) return next(url, context);
    const path = fileURLToPath(file);
    const { outputText } = ts.transpileModule(readFileSync(path, "utf8"), {
      fileName: path,
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

// Testnet build: the pilot badge shows unless the browser demo (previewMode) is on.
process.env.NEXT_PUBLIC_OMNIDROP_ENV = "pi_testnet";
const STORE = {
  balance: 40,
  sync: "saved",
  cloudSync: "online",
  retryCloudSync() {},
  role: "customer",
  setRole() {},
  orders: [],
  resetPreviewDemo() {},
};
const SUB = { adminPreviewMode: "owner", previewAccess: null, setPreviewAccess() {} };
/** Navigation stand-in: the top screen, and the open/close calls it received. */
function navStub(top) {
  const calls = [];
  return {
    top,
    screens: top ? [top] : [],
    calls,
    open: (screen) => calls.push(["open", screen]),
    close: (screen) => calls.push(["close", screen]),
  };
}
globalThis.__test = { auth: null, store: STORE, sub: SUB, nav: navStub(null), i18n: null, dialog: null };

const h = React.createElement;
const { translate } = await import(`${ROOT}lib/i18n/resolve.ts`);
const { LANGUAGE_OPTIONS, attributes } = await import(`${ROOT}lib/i18n/languages.ts`);
const { CurrencyProvider, currencyCodes, formatAmount } = await import(`${ROOT}lib/currency-context.tsx`);
const { CITIES } = await import(`${ROOT}lib/omnidrop/cities.ts`);
const navigation = await import(`${ROOT}lib/omnidrop/navigation-stack.ts`);
const { AppHeader, AccountPanel, DemoPreferences, headerVariant, switchDemoCity } = await import(
  `${ROOT}components/omnidrop/app-header.tsx`
);
const { CustomerPreferences, currencyName, parseRate, rateDraft } = await import(
  `${ROOT}components/omnidrop/customer-preferences.tsx`
);
const { Price } = await import(`${ROOT}components/omnidrop/price.tsx`);
const { LanguageSelector } = await import(`${ROOT}components/omnidrop/language-selector.tsx`);
const { LanguageSelector: SpiedSelector } = await import(
  `${ROOT}components/omnidrop/language-selector.tsx?spy`
);

const dictionaries = new Map();
async function dictionary(id) {
  if (!dictionaries.has(id)) {
    dictionaries.set(id, (await import(`${ROOT}lib/i18n/locales/${id}.ts`)).default);
  }
  return dictionaries.get(id);
}
const EN = await dictionary("en");

/** The app's t() (lib/i18n.tsx): English fallback, values isolated in right-to-left text. */
async function speak(id) {
  const map = await dictionary(id);
  const rtl = attributes(id).dir === "rtl";
  const t = (key, values) => {
    const text = translate(map, EN, key);
    if (!values) return text;
    return text.replace(/\{(\w+)\}/g, (placeholder, name) =>
      Object.hasOwn(values, name)
        ? rtl ? `\u2068${String(values[name])}\u2069` : String(values[name])
        : placeholder);
  };
  globalThis.__test.i18n = { locale: id, language: id === "es" ? "es" : "en", status: "ready", setLanguage() {}, t };
  return t;
}

function render(element, currency = "USD") {
  return ReactDOMServer.renderToStaticMarkup(h(CurrencyProvider, { initialCurrency: currency }, element));
}
const count = (text, part) => text.split(part).length - 1;
/** Value of the checked radio (React writes checked before value). */
const checkedValue = (html) => /<input[^>]*\bchecked=""[^>]*>/.exec(html)?.[0].match(/value="([^"]*)"/)?.[1];
const PI_USER = { uid: "u-1", username: "ana" };
const DEMO_USER = { uid: "demo-001", username: "demo" };
function header(role, { previewMode = false, user = PI_USER, roleTabs = true } = {}) {
  globalThis.__test.auth = { user, previewMode };
  globalThis.__test.store = { ...STORE, role };
  return render(h(AppHeader, { roleTabs }));
}
/** What the old third row held, plus the rate typed as a number. */
const PREFERENCES_ROW = [
  'id="omnidrop-currency"',
  'id="omnidrop-city"',
  "data-language=",
  'type="number"',
  "border-t border-white/15",
];

test("header layout comes from the role tabs and the role, never from the URL", () => {
  assert.equal(headerVariant(true, "customer"), "customer");
  assert.equal(headerVariant(true, "merchant"), "operator");
  assert.equal(headerVariant(true, "rider"), "operator");
  assert.equal(headerVariant(true, "admin"), "admin");
  for (const role of ["customer", "merchant", "rider", "admin"]) {
    assert.equal(headerVariant(false, role), "admin", `/admin page (no role tabs) as ${role}`);
  }
});

test("Customer: roles and one brand row, the Test-Pi balance, Account only with a real Pi session", async () => {
  const t = await speak("en");
  const testnet = header("customer");
  assert.ok(testnet.includes('aria-controls="omnidrop-account-menu"'));
  assert.ok(testnet.includes(`aria-label="${t("header.account")} · ${t("customer.profile.testBalance")} · ${t("common.testPi")} 40.00"`));
  assert.ok(testnet.includes(`>${t("customer.profile.testBalance")}</span>`), "the balance is marked as a demo one");
  assert.ok(testnet.includes(`${t("common.testPi")} 40.00`));
  assert.ok(!testnet.includes("@ana"), "the username waits in the account menu");
  assert.ok(testnet.includes(t("ui.appHeader.testnetPilot")), "the localized pilot badge stays");
  assert.equal(count(testnet, "<li "), 3, "no Admin tab outside the demo");
  assert.ok(!testnet.includes('aria-controls="omnidrop-demo-menu"'));
  assert.equal(count(testnet, 'min-h-[44px] w-full'), 3, "role tabs keep 44 px");

  const demo = header("customer", { previewMode: true, user: DEMO_USER });
  assert.ok(!demo.includes('aria-controls="omnidrop-account-menu"'), "Demo has no session to sign out");
  assert.ok(demo.includes(`${t("common.testPi")} 40.00`) && demo.includes(`>${t("customer.profile.testBalance")}</span>`));
  assert.ok(demo.includes('aria-controls="omnidrop-demo-menu"') && demo.includes("Demo Local"));
  assert.equal(count(demo, "<li "), 4);
  for (const html of [testnet, demo]) {
    for (const part of PREFERENCES_ROW) assert.ok(!html.includes(part), `Customer header without ${part}`);
  }
});

test("Merchant and Rider: no wallet or balance; Account 44×44 with a Pi session or before login; Demo uses Demo ▾", async () => {
  const t = await speak("en");
  for (const role of ["merchant", "rider"]) {
    const testnet = header(role, { user: { uid: "u-2", username: "luis" } });
    const login = header(role, { user: null });
    const demo = header(role, { previewMode: true, user: DEMO_USER });
    assert.ok(testnet.includes(`aria-label="${t("header.account")}"`), role);
    assert.ok(testnet.includes("flex size-11 items-center justify-center rounded-full"), `${role}: 44×44 target`);
    assert.ok(!testnet.includes("@luis"), `${role}: identity shows when Account opens`);
    assert.ok(login.includes('aria-controls="omnidrop-account-menu"'), `${role}: language reachable before login`);
    assert.ok(!demo.includes('aria-controls="omnidrop-account-menu"'), `${role}: Demo ▾ holds the language`);
    assert.ok(demo.includes('aria-controls="omnidrop-demo-menu"'));
    for (const html of [testnet, login, demo]) {
      assert.ok(!html.includes(t("common.testPi")) && !html.includes("lucide-wallet"), `${role}: no wallet`);
      for (const part of PREFERENCES_ROW) assert.ok(!html.includes(part), `${role} header without ${part}`);
    }
  }
});

test("Admin keeps its full header and its financial permissions", async () => {
  const t = await speak("en");
  const demo = header("admin", { previewMode: true, user: DEMO_USER });
  for (const part of PREFERENCES_ROW) assert.ok(demo.includes(part), `Admin keeps ${part}`);
  assert.ok(demo.includes(`${t("common.testPi")} 40.00`));
  const page = header("customer", { roleTabs: false, user: { uid: "u-3", username: "owner" } });
  assert.ok(page.includes('id="omnidrop-currency"'), "/admin page keeps the preferences row");
  assert.ok(!page.includes(`aria-label="${t("nav.evaluatorLabel")}"`), "/admin page has no role tabs");
  globalThis.__test.sub = { ...SUB, adminPreviewMode: "support" };
  try {
    const support = header("admin", { previewMode: true, user: DEMO_USER });
    assert.ok(!support.includes('id="omnidrop-currency"') && !support.includes("40.00"), "support sees no amounts");
  } finally {
    globalThis.__test.sub = SUB;
  }
});

test("Account menu: the Pi user, language for Merchant and Rider, sign-out states, Escape", async () => {
  const t = await speak("en");
  const run = () => undefined;
  const operator = render(h(AccountPanel, {
    operator: true,
    username: "luis",
    signOut: { busy: false, error: null, run },
    onEscape: run,
  }));
  for (const part of [
    'id="omnidrop-account-menu"',
    'role="group"',
    `aria-label="${t("header.account")}"`,
    "@luis",
    "data-language=",
    t("ui.appHeader.signsYouOutOnEveryPhoneAnd"),
    t("ui.appHeader.signOutOnAllDevices"),
    "min-h-11",
  ]) {
    assert.ok(operator.includes(part), part);
  }
  const note = t("customer.courier.pilotBalance");
  const customer = render(h(AccountPanel, { operator: false, username: "ana", signOut: null, onEscape: run, note }));
  assert.ok(customer.includes(note) && !operator.includes(note), "Customer: what the simulated balance is for");
  assert.ok(customer.includes("@ana") && !customer.includes("data-language="), "Customer: language in My Profile");
  assert.ok(!customer.includes(t("ui.appHeader.signOutOnAllDevices")));
  const partial = t("ui.appHeader.signedOutOnThisDeviceSignOut");
  const busy = render(h(AccountPanel, {
    operator: true,
    username: null,
    signOut: { busy: true, error: partial, run },
    onEscape: run,
  }));
  assert.ok(busy.includes('disabled=""') && busy.includes(t("ui.appHeader.signingOut")));
  assert.ok(busy.includes(`role="alert" class="font-semibold text-red-700">${partial}`));

  // Escape closes the menu (focus goes back to Account), unless the language dialog took it.
  let closed = 0;
  const panel = AccountPanel({ operator: true, username: "luis", signOut: null, onEscape: () => { closed += 1; } });
  panel.props.onKeyDown({ key: "Escape", defaultPrevented: true });
  panel.props.onKeyDown({ key: "Enter", defaultPrevented: false });
  assert.equal(closed, 0);
  panel.props.onKeyDown({ key: "Escape", defaultPrevented: false });
  assert.equal(closed, 1);
});

test("Demo ▾: language for Merchant and Rider, the city list closed, nothing reset before Yes", async () => {
  const t = await speak("en");
  const onSwitchCity = () => assert.fail("no switch without Yes");
  const operator = render(h(DemoPreferences, { operator: true, cityId: "mdp", onSwitchCity }));
  const city = CITIES.find((item) => item.id === "mdp");
  assert.ok(operator.includes("data-language="));
  assert.ok(operator.includes(`${t("ui.appHeader.city")} · ${city.name}`));
  assert.ok(operator.includes('aria-controls="omnidrop-demo-cities"') && operator.includes('aria-expanded="false"'));
  assert.ok(operator.includes('id="omnidrop-demo-cities" hidden=""'));
  assert.equal(count(operator, 'name="omnidrop-demo-city"'), CITIES.length);
  assert.equal(count(operator, "flex min-h-11 cursor-pointer"), CITIES.length, "44 px city rows");
  assert.equal(count(operator, 'checked=""'), 1);
  assert.equal(checkedValue(operator), "mdp");
  assert.ok(!operator.includes('role="alert"'), "the warning shows only after choosing a city");
  const customer = render(h(DemoPreferences, { operator: false, cityId: "mdp", onSwitchCity }));
  assert.ok(!customer.includes("data-language="), "Customer changes the language in My Profile");
});

test("City switch: saved first; if saving fails, the address and the demo orders stay", () => {
  const steps = [];
  const plan = (saved) => ({
    save: (id) => {
      steps.push(`save:${id}`);
      return saved;
    },
    reset: () => steps.push("reset"),
    forgetAddress: () => steps.push("forget"),
    reload: () => steps.push("reload"),
  });
  assert.equal(switchDemoCity("bcn", plan(false)), false);
  assert.deepEqual(steps, ["save:bcn"]);
  steps.length = 0;
  assert.equal(switchDemoCity("bcn", plan(true)), true);
  assert.deepEqual(steps, ["save:bcn", "reset", "forget", "reload"]);
});

test("My Profile → Preferences: language and reference currency as 44 px rows, inline list, USD first", async () => {
  const t = await speak("en");
  const html = render(h(CustomerPreferences));
  assert.ok(html.includes(t("customer.profile.preferences")) && html.includes('data-language="en"'));
  assert.ok(html.includes(`aria-label="${t("customer.profile.referenceCurrency")} · US Dollar (USD)"`));
  assert.ok(html.includes('aria-controls="customer-currency-options"'));
  assert.ok(html.includes('id="customer-currency-options" hidden=""'), "no other screen or history entry");
  assert.equal(count(html, 'name="customer-reference-currency"'), currencyCodes.length);
  assert.equal(count(html, "flex min-h-11 cursor-pointer"), currencyCodes.length);
  assert.equal(count(html, 'checked=""'), 1);
  assert.equal(checkedValue(html), "USD");
  for (const name of ["US Dollar", "Argentine Peso", "Euro", "Brazilian Real"]) assert.ok(html.includes(name), name);
  assert.ok(html.includes(t("customer.profile.currencyNote")));
  assert.ok(html.includes(t("customer.profile.rateEstimate", { value: "1.00", code: "USD" })));
  assert.ok(html.includes('aria-controls="customer-rate-adjust"'));
  assert.ok(html.includes('id="customer-rate-adjust" hidden=""'), "the adjustment opens only on request");
  assert.ok(!html.includes('type="number"'), "a typed rate is checked, never turned into 0");

  const es = await speak("es");
  const ars = render(h(CustomerPreferences), "ARS");
  assert.ok(checkedValue(ars) === "ARS" && ars.includes("peso argentino"));
  assert.ok(ars.includes(es("customer.profile.rateEstimate", { value: "1200,00", code: "ARS" })));
  assert.ok(ars.includes(es("customer.profile.currencyNote")) && ars.includes("Test-Pi"));

  await speak("ar");
  const ar = render(h(CustomerPreferences));
  assert.ok(ar.includes("\u20681.00\u2069") && ar.includes("\u2068USD\u2069"), "values isolated in Arabic");
});

test("Price: π first and whole, then ≈ the reference by its ISO code, in the language's format", async () => {
  const visible = (html) =>
    html
      .replace(/<span class="sr-only">[^<]*<\/span>/g, "")
      .replace(/<[^>]+>/g, "")
      .replaceAll("\u00a0", " ");
  await speak("es");
  const es = render(h(Price, { amount: 2.5 }));
  assert.equal(visible(es), "π 2,50 · ≈ USD 2,50");
  assert.ok(es.includes('<span class="sr-only">Test-Pi </span>'), "screen readers hear Test-Pi");
  assert.ok(
    es.startsWith('<span class="font-semibold tabular-nums"><bdi dir="ltr" class="whitespace-nowrap">'),
    "the π total never wraps or gets cut; the reference may go to a second line",
  );
  assert.ok(!es.includes("$"), "no currency symbol that could read as the real total");
  assert.equal(visible(render(h(Price, { amount: 2.5 }), "ARS")), "π 2,50 · ≈ ARS 3000,00");
  await speak("en");
  assert.equal(visible(render(h(Price, { amount: 2.5 }))), "π 2.50 · ≈ USD 2.50");
  assert.ok(render(h(Price, { amount: 1, className: "text-lg" })).startsWith('<span class="font-semibold tabular-nums text-lg">'));
  await speak("ar");
  const ar = render(h(Price, { amount: 2.5 }));
  assert.equal(visible(ar), "π 2.50 · ≈ USD 2.50");
  assert.equal(count(ar, '<bdi dir="ltr"'), 2, "π and the reference are isolated in right-to-left text");
});

test("amounts and typed rates follow each language's separators, with Latin digits (51 languages)", () => {
  assert.equal(formatAmount(2.5, "es"), "2,50");
  assert.equal(formatAmount(2.5, "en"), "2.50");
  assert.equal(formatAmount(2, "en", 6), "2.00");
  assert.equal(formatAmount(1 / 3, "en", 6), "0.333333");
  assert.equal(LANGUAGE_OPTIONS.length, 51);
  for (const { id } of LANGUAGE_OPTIONS) {
    const lang = attributes(id).lang;
    assert.match(formatAmount(1234567.5, lang), /^[0-9][0-9.,\u00a0\u202f ]*$/, id);
    for (const rate of [0.92, 1, 17, 1200.5, 1550.123456]) {
      assert.equal(parseRate(rateDraft(rate, lang), lang), rate, `${id}: ${rate}`);
    }
  }
  assert.equal(parseRate("1,5", "es"), 1.5);
  assert.equal(parseRate("1.200", "es"), null, "a thousands separator is not read as a decimal");
  assert.equal(parseRate("1.5", "en"), 1.5);
  assert.equal(parseRate("1,5", "en"), null);
  assert.equal(parseRate("1.5", "fr"), 1.5);
  assert.equal(parseRate(" 2.5 ", "en"), 2.5);
  assert.equal(parseRate("١٫٥", "ar"), 1.5);
  assert.equal(parseRate("۱٫۵", "fa"), 1.5);
  for (const text of ["", " ", "0", "0.0", "-1", "abc", "1e3", "1..2", "Infinity", "NaN"]) {
    assert.equal(parseRate(text, "en"), null, JSON.stringify(text));
  }
  assert.equal(rateDraft(1200, "es"), "1200");
  assert.equal(rateDraft(0.92, "es"), "0,92");
  assert.equal(currencyName("ARS", "es"), "peso argentino");
  assert.equal(currencyName("USD", "en"), "US Dollar");
});

test("language dialog: a screen of the stack when it has a path; without one it keeps its own state", async () => {
  await speak("en");
  globalThis.__test.nav = navStub("hub/settings");
  const closed = render(h(LanguageSelector, { screen: "hub/settings/language" }));
  assert.ok(closed.includes('aria-expanded="false"') && closed.includes('data-state="closed"'));
  globalThis.__test.nav = navStub("hub/settings/language");
  const open = render(h(LanguageSelector, { screen: "hub/settings/language" }));
  assert.ok(open.includes('aria-expanded="true"') && open.includes('data-state="open"'));
  assert.ok(render(h(LanguageSelector)).includes('aria-expanded="false"'));

  // Customer Home: globe and code in a 44 px pill, following the stack.
  globalThis.__test.nav = navStub("language");
  const pill = render(h(LanguageSelector, { compact: true, screen: "language" }));
  assert.ok(pill.includes("lucide-globe") && pill.includes(">EN</bdi>") && pill.includes("min-h-[44px] min-w-[44px]"));
  assert.ok(pill.includes('data-state="open"'));

  // Radix calls onOpenChange for the trigger, ×, Escape and the backdrop.
  const rider = navStub("hub/settings");
  globalThis.__test.nav = rider;
  render(h(SpiedSelector, { screen: "hub/settings/language" }));
  assert.equal(globalThis.__test.dialog.open, false);
  globalThis.__test.dialog.onOpenChange(true);
  globalThis.__test.dialog.onOpenChange(false);
  assert.deepEqual(rider.calls, [["open", "hub/settings/language"], ["close", "hub/settings/language"]]);
  const elsewhere = navStub("menu");
  globalThis.__test.nav = elsewhere;
  render(h(SpiedSelector));
  globalThis.__test.dialog.onOpenChange(true);
  globalThis.__test.dialog.onOpenChange(false);
  assert.deepEqual(elsewhere.calls, [], "without a path it adds no history entry");
  globalThis.__test.nav = navStub(null);
  // Choosing a language closes the dialog the same way.
  assert.match(read("components/omnidrop/language-selector.tsx"), /setLanguage\(id\); setOpen\(false\);/);
  assert.match(read("components/omnidrop/rider-hub-sheets.tsx"), /<LanguageSelector screen="hub\/settings\/language" \/>/);
});

/** Browser history for the real stack: the app's go() lands later (flush), like popstate. */
function fakeHistory() {
  const entries = [{ __NA: true }];
  let index = 0;
  const queued = [];
  const calls = { push: 0, go: [] };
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
    },
    go(delta) {
      calls.go.push(delta);
      queued.push(delta);
    },
  };
  const stack = navigation.createNavigationStack(history, { set: () => null, clear: () => undefined });
  return {
    stack,
    calls,
    depth: () => index,
    flush() {
      while (queued.length > 0) {
        const target = index + queued.shift();
        if (target < 0 || target >= entries.length) continue;
        index = target;
        stack.land(structuredClone(entries[index]));
      }
    },
    androidBack() {
      index -= 1;
      stack.land(structuredClone(entries[index]));
    },
    tap(action) {
      stack.noteActivation();
      action();
      stack.afterActivation();
    },
    screens: () => stack.getSnapshot().screens,
  };
}

/** What Rider shows for a stack (rider-view.tsx: useScreen, isScreen; the dialog: top === screen). */
function riderLayers(screens) {
  const top = screens.at(-1) ?? null;
  const hubPage = [...screens].reverse().find((screen) => navigation.isScreen(screen, "hub")) ?? null;
  return {
    menu: navigation.isScreen(top, "menu"),
    settings: navigation.isScreen(top, "hub") && navigation.isScreen(hubPage, "hub/settings"),
    language: top === "hub/settings/language",
  };
}

test("Rider: Map → Menu → Settings → Language; Android Back closes only the top layer", () => {
  assert.ok(navigation.isScreenId("hub/settings/language"));
  const b = fakeHistory();
  b.stack.start(false);
  b.tap(() => b.stack.open("menu"));
  b.tap(() => b.stack.open("hub/settings"));
  b.tap(() => b.stack.open("hub/settings/language"));
  b.tap(() => b.stack.open("hub/settings/language"));
  assert.deepEqual(b.screens(), ["menu", "hub/settings", "hub/settings/language"]);
  assert.equal(b.calls.push, 3, "a second tap on Language adds no entry");
  assert.deepEqual(riderLayers(b.screens()), { menu: false, settings: true, language: true });

  b.androidBack();
  assert.deepEqual(b.screens(), ["menu", "hub/settings"]);
  assert.deepEqual(riderLayers(b.screens()), { menu: false, settings: true, language: false });
  assert.deepEqual(b.calls.go, [], "the app adds no back of its own: no double jump");
  b.androidBack();
  assert.deepEqual(riderLayers(b.screens()), { menu: true, settings: false, language: false });
  b.androidBack();
  assert.deepEqual(b.screens(), []);
  assert.equal(b.depth(), 0, "no ghost entries left");
});

test("Rider: picking a language, ×, Escape or the backdrop close only the dialog; × on Settings closes all", () => {
  const b = fakeHistory();
  b.stack.start(false);
  b.tap(() => b.stack.open("menu"));
  b.tap(() => b.stack.open("hub/settings"));
  b.tap(() => b.stack.open("hub/settings/language"));
  b.tap(() => b.stack.close("hub/settings/language"));
  b.flush();
  assert.deepEqual(b.screens(), ["menu", "hub/settings"]);
  assert.deepEqual(b.calls.go, [-1]);
  assert.equal(b.depth(), 2, "one history entry per open screen");
  b.tap(() => b.stack.open("hub/settings/language"));
  b.tap(() => b.stack.closeAll());
  b.flush();
  assert.deepEqual(b.screens(), []);
  assert.equal(b.depth(), 0);
  assert.deepEqual(b.calls.go, [-1, -3]);
});

test("placement: Customer Home row, Preferences after the greeting, Merchant owner and employees", () => {
  const customer = read("components/omnidrop/customer-view.tsx");
  const start = customer.indexOf('{tab === "home" && !activeStore && (');
  assert.ok(start > 0);
  const home = customer.slice(start, customer.indexOf("customer.home.searchPlaceholder", start));
  assert.ok(home.includes('openProfilePage("addresses")') && home.includes("customer.home.deliveryTo"));
  assert.ok(home.includes("customer.home.openCart"), "the cart and its count stay on Home");
  const pill = home.indexOf('<LanguageSelector compact screen="language" />');
  assert.ok(home.indexOf("customer.home.deliveryTo") < pill && pill < home.indexOf("customer.home.openCart"),
    "the language pill sits between the destination and the cart, in the same row");
  assert.doesNotMatch(home, /Headphones|<Bell/, "help and notifications live in My Profile");
  const greeting = customer.indexOf('t("customer.profile.greeting")');
  const preferences = customer.indexOf("<CustomerPreferences />");
  const plus = customer.indexOf('<span className="text-xl font-bold">OmniDrop Plus</span>');
  assert.ok(greeting > 0 && greeting < preferences && preferences < plus);
  assert.equal(preferences, customer.lastIndexOf("<CustomerPreferences />"));
  assert.match(customer, /id === "profile" && hasUpdates/, "the Profile tab keeps the updates dot");
  assert.match(customer, /page === "notifications" && hasUpdates/);

  const merchant = read("components/omnidrop/merchant-view.tsx");
  const account = merchant.slice(merchant.indexOf('{page === "store/account" && ('));
  assert.match(account, /merchant\.personalPreferences[\s\S]*?<LanguageSelector screen="store\/account\/language" \/>/);
  assert.match(merchant, /merchantView === "counter"\s*\? MERCHANT_TABS\.filter\(\(\{ id \}\) => id === "orders"\)/);

  // One global language and currency: no remount keys, no extra history listener.
  for (const file of ["components/omnidrop/omnidrop-app.tsx", "components/app-wrapper.tsx"]) {
    assert.doesNotMatch(read(file), /key=\{[^}]*(locale|language|currency)/, file);
  }
  for (const file of [
    "components/omnidrop/app-header.tsx",
    "components/omnidrop/customer-preferences.tsx",
    "components/omnidrop/language-selector.tsx",
    "components/omnidrop/price.tsx",
    "components/omnidrop/customer-view.tsx",
    "components/omnidrop/merchant-view.tsx",
  ]) {
    assert.doesNotMatch(read(file), /popstate/, file);
  }
});
