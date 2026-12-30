/**
 * Sign-up of a store or a rider, in the pilot (/api/operator-access) and in Mainnet
 * (/api/applications): the form and the server share these rules. They are only for new
 * sign-ups: the older ones, without all these details, are still listed and still sign in.
 */

/** The wording each person accepted (signup.terms and signup.duty). Another wording, another version. */
const TERMS_VERSION = "OD-ALTA-2026.12-v1";

/** Also the `pattern` of each field. No "?" nor "&": the address goes in a mailto link of /admin. */
export const EMAIL_PATTERN = '[^\\s@<>"?&]+@[^\\s@<>"?&]+\\.[^\\s@<>"?&]{2,}';
/** Six digits or more, as each person writes them: "+54 9 223 555-0100". */
export const PHONE_PATTERN = "\\+?(?:[\\s\\(\\)\\.\\-]*\\d){6,}";
const EMAIL = new RegExp(`^${EMAIL_PATTERN}$`, "u");
const PHONE = new RegExp(`^${PHONE_PATTERN}$`, "u");

export const isEmail = (value: string) => value.length <= 120 && EMAIL.test(value);

/** A new key: 8 characters, a capital letter and a number. An older one still opens its panel. */
export const isStrongKey = (key: string) => key.trim().length >= 8 && /\p{Lu}/u.test(key) && /\p{Nd}/u.test(key);

/** A trimmed text between two lengths, or null. */
function field(value: unknown, min: number, max: number): string | null {
  const clean = typeof value === "string" ? value.trim() : "";
  return clean.length >= min && clean.length <= max ? clean : null;
}

/** How to reach the person, or null when something is missing or wrong. */
export function readContact(body: Record<string, unknown>) {
  const city = field(body.city, 2, 80);
  const email = field(body.email, 6, 120);
  const contact = field(body.contact, 6, 40);
  return city && email && EMAIL.test(email) && contact && PHONE.test(contact) ? { city, email, contact } : null;
}

/**
 * What the server keeps of the form, or null when something is missing, wrong or not accepted.
 * `detail`: the vehicle of a rider, the store of a merchant. An own store also says what it
 * sells and its address (lib/omnidrop/own-stores.ts reads them); they can be filled in later.
 */
export function readSignup(body: Record<string, unknown>) {
  const name = field(body.name, 2, 100);
  const detail = field(body.detail, 2, 160);
  const reach = readContact(body);
  if (!name || !detail || !reach || body.consent !== true || body.terms !== true) return null;
  const category = field(body.category, 1, 40);
  const address = field(body.address, 1, 160);
  const now = new Date().toISOString();
  return {
    name, detail, ...(category && { category }), ...(address && { address }), ...reach,
    consentAt: now, termsAt: now, termsVersion: TERMS_VERSION,
  };
}

/** For /admin: how to reach the person and what it accepted. Null in the older sign-ups. */
export function signupContact(record: Record<string, unknown>) {
  const text = (value: unknown) => (typeof value === "string" && value ? value : null);
  return {
    city: text(record.city),
    email: text(record.email),
    contact: text(record.contact),
    termsAt: text(record.termsAt),
    termsVersion: text(record.termsVersion),
  };
}
