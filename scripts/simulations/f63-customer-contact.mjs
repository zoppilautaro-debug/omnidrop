// F6.3 check: the rider's one-tap WhatsApp link to the customer. Argentine
// mobiles need the 9 after +54 for WhatsApp (the phone call keeps the number
// as typed); other countries go as typed; no or bad phone -> no button.
// Pure function, no network. Run from the project root:
// node --no-warnings --experimental-strip-types scripts/simulations/f63-customer-contact.mjs
import { register } from "node:module";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const ROOT = pathToFileURL(`${process.cwd()}/`).href;
const hook = `
export async function resolve(specifier, context, next) {
  if (specifier.startsWith("@/")) {
    const path = specifier.slice(2);
    return next(new URL(path.endsWith(".ts") ? path : path + ".ts", ${JSON.stringify(ROOT)}).href, context);
  }
  return next(specifier, context);
}`;
register(`data:text/javascript,${encodeURIComponent(hook)}`, import.meta.url);

const data = await import(`${ROOT}lib/omnidrop/data.ts`);
const results = [];
const ok = (label) => results.push(`ok  ${label}`);
const text = encodeURIComponent(data.RIDER_WHATSAPP_ARRIVAL_TEXT);

assert.equal(data.customerWhatsAppUrl("+54 2235551234"), `https://wa.me/5492235551234?text=${text}`);
ok("Argentina without the 9 (\"+54 2235551234\") -> wa.me/5492235551234");
assert.equal(data.customerWhatsAppUrl("+54 92235551234"), `https://wa.me/5492235551234?text=${text}`);
ok("Argentina already with the 9 -> not added twice");
assert.equal(data.customerWhatsAppUrl("+34 612345678"), `https://wa.me/34612345678?text=${text}`);
assert.equal(data.customerWhatsAppUrl("+1 (305) 555-0101"), `https://wa.me/13055550101?text=${text}`);
ok("other countries -> digits only, as typed");
assert.match(data.customerWhatsAppUrl("+54 2235551234"), /text=Hola%2C%20soy%20tu%20rider%20de%20OmniDrop%20%CF%80\.%20Estoy%20en%20la%20puerta/);
assert.equal(data.customerWhatsAppUrl("+54 2235551234", "a&b"), "https://wa.me/5492235551234?text=a%26b");
ok("the arrival message goes encoded (accents, π, & safe)");
for (const bad of [undefined, null, "", "   ", "abc", "+54 12", 2235551234]) {
  assert.equal(data.customerWhatsAppUrl(bad), null);
}
ok("no phone or a bad one -> no link (the rider does not see the button)");

console.log(results.join("\n"));
console.log(`\n${results.length} checks passed`);
