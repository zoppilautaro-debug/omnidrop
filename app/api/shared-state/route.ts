import { changeHours, type HoursAction, type Operations } from "@/lib/omnidrop/store-availability";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { isRecord, isStaff, readBody, reply, resolveActor, type Actor, type JsonRecord } from "@/app/api/orders/shared";
import { DEMO_PROMOTIONS, PRODUCTS, getStore, readCoveredPoint } from "@/lib/omnidrop/data";
import { STORE_LIMITS, cleanText, isOwnStoreId, readProduct } from "@/lib/omnidrop/own-stores";
import { OWN_STORE_MAX_CHARS, OWN_STORES_MAX_CHARS, operatedStore, readableStores } from "@/lib/omnidrop/own-stores-server";
import { DEFAULT_PRICING_CONFIG, PLACEMENT_OFFER_PROMOTION_PREFIX, addCommissionChange } from "@/lib/omnidrop/pricing";
import { isDemoLocalEnv } from "@/lib/system-config";

/**
 * /api/shared-state — operating state shared by every device (Bloque 4C).
 *
 * GET    { state: { platform_config, merchant_operations } }, each
 *        { value, updatedAt, updatedBy } or null when never saved.
 * PATCH  { key, sections }  merges those top-level sections into the stored
 *        value (last write wins per section), with updated_at / updated_by.
 *
 * platform_config: commission, rider fee tiers, treasury, Pi rate, admin
 * suspensions, and the history of the commission, which only this route writes
 * and only the admin reads. merchant_operations: catalog additions, stock, pauses and
 * closures, promotions, placements, ad prices, and the version of each photo
 * (the photos themselves are in /api/stores/photo, which writes it).
 *
 * Callers: demo sync key (while demo sync is on) or a verified Pi session.
 * Writing platform_config: admin or demo_sync.
 * Writing merchant_operations: admin, moderator (Moderador Principal),
 * demo_sync, or a merchant (only its operating sections, not the ad price list).
 * R5: a merchant only changes its own store (the rest is kept as stored) and
 * never the review of a promotion or placement (only admin and moderator).
 * v1.5.2: from an Android app the team works as a store does: the configuration, the
 * ad prices and the reviews are decided in /admin.
 * R5: reading is filtered by role (see forReader).
 * Own stores (lib/omnidrop/own-stores-server.ts): the section `ownStores` is only read
 * here. While it waits for its approval, the account that signed one up changes its menu,
 * stock, promotions and hours as a merchant does, and nobody else reads any of it.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TABLE = "omnidrop_shared_state";
const KEYS = ["platform_config", "merchant_operations"] as const;
type SharedKey = (typeof KEYS)[number];
const MAX_VALUE_CHARS = 400_000;
const MAX_ATTEMPTS = 3;
/** Promotions, and ad requests, of one sample store. */
const SAMPLE_STORE_ITEMS = 50;

const PLATFORM_CONFIG_NUMBERS = [
  "platformCommissionPercent",
  "riderBaseFeePi",
  "riderTier2FeePi",
  "riderTier3FeePi",
  "riderExtraPerKmPi",
  "piExchangeRate",
  "treasuryOperationsPercent",
  "treasuryReservePercent",
] as const;

/** Section → expected JSON kind. */
const MERCHANT_SECTIONS: Record<string, "array" | "object" | "number"> = {
  customProducts: "array",
  removedProductIds: "array",
  stockStatus: "object",
  promotions: "array",
  storeDetails: "object",
  storePauses: "object",
  storeClosures: "object",
  hoursAction: "object",
  placementRequests: "array",
  adPricing: "object",
  adPricingVersion: "number",
};
/** What a merchant session may change (not the ad price list). */
const MERCHANT_ROLE_SECTIONS = new Set([
  "customProducts",
  "removedProductIds",
  "stockStatus",
  "promotions",
  "storeDetails",
  "storePauses",
  "storeClosures",
  "hoursAction",
  "placementRequests",
]);

interface SharedRow {
  key: SharedKey;
  value: JsonRecord;
  updated_at: string;
  updated_by: string | null;
}

function isKey(value: unknown): value is SharedKey {
  return typeof value === "string" && (KEYS as readonly string[]).includes(value);
}

/** Shape check of the sections sent; null when valid, else the reason. */
function sectionsError(key: SharedKey, sections: JsonRecord): string | null {
  const entries = Object.entries(sections);
  if (entries.length === 0) return "no_sections";
  for (const [name, value] of entries) {
    if (key === "platform_config") {
      if ((PLATFORM_CONFIG_NUMBERS as readonly string[]).includes(name)) {
        if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return `invalid_${name}`;
        if (name === "piExchangeRate" && value <= 0) return `invalid_${name}`;
        if (name === "platformCommissionPercent" && value > 100) return `invalid_${name}`;
        continue;
      }
      if (name === "actorStatuses") {
        if (!isRecord(value) || Object.values(value).some((active) => typeof active !== "boolean")) {
          return "invalid_actorStatuses";
        }
        continue;
      }
      return `unknown_section_${name}`;
    }
    const kind = MERCHANT_SECTIONS[name];
    if (!kind) return `unknown_section_${name}`;
    const valid =
      kind === "array" ? Array.isArray(value) : kind === "object" ? isRecord(value) : typeof value === "number";
    if (!valid) return `invalid_${name}`;
  }
  return null;
}

/** The team changes every store; a merchant, only `storeId`, the one it operates. */
function mayWrite(actor: Actor, key: SharedKey, sections: JsonRecord, storeId: string | null): boolean {
  if (actor.kind === "demo_sync") return true;
  if (key === "platform_config") return actor.role === "admin" && !actor.app;
  if (actor.role === "admin" || actor.role === "moderator") return true;
  return storeId !== null && Object.keys(sections).every((name) => MERCHANT_ROLE_SECTIONS.has(name));
}

/** A new commission leaves in the history who set it, when, and the one it replaces. */
function withCommissionHistory(actor: Actor, stored: JsonRecord, sections: JsonRecord): JsonRecord {
  const from = Number(stored.platformCommissionPercent ?? DEFAULT_PRICING_CONFIG.platformCommissionPercent);
  const to = Number(sections.platformCommissionPercent ?? from);
  if (to === from) return sections;
  const by = actor.kind === "pi" ? `@${actor.username}` : actor.label;
  return { ...sections, commissionHistory: addCommissionChange(stored.commissionHistory, { at: Date.now(), by, from, to }) };
}

/** R5: fields of a placement request only admin and moderator set. */
const PLACEMENT_REVIEW = ["approval", "reviewedAt", "featuredUntil", "rejectionNote", "omniRefunded"] as const;
const ADMIN_FIELDS = ["treasuryOperationsPercent", "treasuryReservePercent", "commissionHistory"];
const DEMO_PROMOTION_IDS = new Set(DEMO_PROMOTIONS.map((promotion) => promotion.id));

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const dict = (value: unknown): JsonRecord => (isRecord(value) ? value : {});
const inOwnStore = (item: unknown) => isRecord(item) && isOwnStoreId(item.storeId);

/** As every device reads a promotion (same fields and order), or null: a wrong one would stop them all. */
function readPromotion(raw: unknown, storeId: string): JsonRecord | null {
  const { id, title, kind, discountPercent, createdAt, targetProductId, targetProductName } = dict(raw);
  const clean = cleanText(title, 1, 80);
  const percent = typeof discountPercent === "number" && discountPercent >= 1 && discountPercent <= 90 ? discountPercent : null;
  if (typeof id !== "string" || id.length > 80 || !clean || typeof createdAt !== "number" || !Number.isFinite(createdAt)) return null;
  if (kind !== "free_delivery" && (kind !== "discount" || percent === null)) return null;
  const target = kind === "discount" ? cleanText(targetProductId, 1, 80) : null;
  const targetName = target ? cleanText(targetProductName, 1, 120) : null;
  return {
    id, storeId, title: clean, kind,
    ...(kind === "discount" && { discountPercent: percent }),
    ...(target && { targetProductId: target, ...(targetName && { targetProductName: targetName }) }),
    createdAt,
  };
}

const finiteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** As every device reads an ad request, without its review (see reviewed), or null. */
function readPlacement(raw: unknown, storeId: string): JsonRecord | null {
  const { id, days, paymentPreference, createdAt, slot, weekStart, totalAmount, offer, omniCharged } = dict(raw);
  if (typeof id !== "string" || !id || id.length > 80 || !finiteNumber(createdAt)) return null;
  if (!finiteNumber(days) || days < 1 || days > 60) return null;
  if (paymentPreference !== "pi" && paymentPreference !== "omni") return null;
  const { kind, text: sentText, discountPercent, targetProductId, targetProductName } = dict(offer);
  const discount = kind === "discount" && finiteNumber(discountPercent) && discountPercent >= 1 && discountPercent <= 90;
  const label = cleanText(sentText, 0, 80);
  const target = discount ? cleanText(targetProductId, 1, 80) : null;
  const targetName = target ? cleanText(targetProductName, 1, 120) : null;
  return {
    id, storeId, days, paymentPreference, createdAt,
    ...((slot === "hero" || slot === "category" || slot === "promos") && { slot }),
    ...(finiteNumber(weekStart) && { weekStart }),
    ...(finiteNumber(totalAmount) && totalAmount >= 0 && { totalAmount }),
    ...((discount || kind === "free_delivery") && label !== null && {
      offer: {
        kind, text: label,
        ...(discount && { discountPercent }),
        ...(target && { targetProductId: target, ...(targetName && { targetProductName: targetName }) }),
      },
    }),
    ...(omniCharged === true && { omniCharged: true }),
  };
}

/** The entry of a sample store in one of its sections, or null: a wrong one would stop every device. */
function readStoreEntry(name: string, raw: unknown): unknown {
  if (name === "storeClosures") return finiteNumber(raw) ? raw : null;
  if (!isRecord(raw)) return null;
  if (name === "storePauses") {
    const { since, until } = raw;
    return finiteNumber(since) && (until === null || finiteNumber(until)) ? { since, until } : null;
  }
  const details: JsonRecord = {};
  for (const [field, max] of [["name", 80], ["tagline", 80], ["eta", 80], ["address", 160]] as const) {
    if (raw[field] === undefined) continue;
    const value = cleanText(raw[field], 1, max);
    if (value === null) return null;
    details[field] = value;
  }
  const pickupPoint = readCoveredPoint(raw.pickupPoint);
  return pickupPoint ? { ...details, pickupPoint } : details;
}

/** Everything one store keeps here, in characters: no store may fill the room of the others. */
function storeSize(value: JsonRecord, storeId: string): number {
  const own = (item: unknown) => isRecord(item) && item.storeId === storeId;
  const products = list(value.customProducts).filter(own) as JsonRecord[];
  const stock = dict(value.stockStatus);
  return JSON.stringify([
    products, list(value.promotions).filter(own), list(value.placementRequests).filter(own),
    products.filter(({ id }) => String(id) in stock).map(({ id }) => id),
  ]).length;
}

/**
 * What the team sends, without touching the own stores: their merchants write them, and a
 * device of the team that has not read them yet would erase them. Of their promotions and
 * placements it only takes the review, and the offer an approved placement brings along.
 * With decides off (an Android app), no review nor ad price changes.
 */
function teamSections(stored: JsonRecord, sections: JsonRecord, decides: boolean): JsonRecord {
  const ownProducts = new Set(list(stored.customProducts).filter(inOwnStore).map((product) => (product as JsonRecord).id));
  const pick = (value: unknown, own: boolean) =>
    Object.entries(dict(value)).filter(([id]) => (isOwnStoreId(id) || ownProducts.has(id)) === own);
  const out: JsonRecord = { ...sections };
  if (!decides) {
    delete out.adPricing;
    delete out.adPricingVersion;
  }
  for (const [name, value] of Object.entries(sections)) {
    if (name === "customProducts") {
      out[name] = [...list(value).filter((item) => !inOwnStore(item)), ...list(stored[name]).filter(inOwnStore)];
    } else if (name === "removedProductIds") {
      out[name] = [
        ...list(value).filter((id) => !ownProducts.has(id)),
        ...list(stored[name]).filter((id) => ownProducts.has(id)),
      ];
    } else if (["stockStatus", "storeDetails", "storePauses", "storeClosures"].includes(name)) {
      out[name] = Object.fromEntries([...pick(value, false), ...pick(stored[name], true)]);
    } else if (name === "promotions" || name === "placementRequests") {
      const sent = new Map(list(value).filter(isRecord).map((item) => [item.id, decides ? item : reviewed(name, item, stored)]));
      const before = list(stored[name]).filter(isRecord);
      const fields = !decides ? [] : name === "promotions" ? ["approval"] : [...PLACEMENT_REVIEW, "offer"];
      const kept = new Set(before.filter(inOwnStore).map((item) => item.id));
      out[name] = [
        ...[...sent.values()].filter((item) =>
          inOwnStore(item) ? !kept.has(item.id) && String(item.id).startsWith(PLACEMENT_OFFER_PROMOTION_PREFIX) : true),
        ...before.filter(inOwnStore).map((item) => {
          const review = sent.get(item.id);
          return review ? { ...item, ...Object.fromEntries(fields.filter((field) => field in review).map((field) => [field, review[field]])) } : item;
        }),
      ];
    }
  }
  return out;
}

/** A promotion or an ad request as it was sent, with the review that is stored: a new one waits for its own. */
function reviewed(name: string, sent: JsonRecord, stored: JsonRecord): JsonRecord {
  const before = list(stored[name]).filter(isRecord).find((old) => old.id === sent.id && old.storeId === sent.storeId);
  if (name === "promotions") {
    const approval = before ? before.approval : DEMO_PROMOTION_IDS.has(String(sent.id)) ? "approved" : "pending";
    return { ...sent, approval };
  }
  const result: JsonRecord = { ...sent };
  for (const field of PLACEMENT_REVIEW) delete result[field];
  if (isRecord(result.offer)) {
    const offer: JsonRecord = { ...result.offer };
    delete offer.promotionId;
    if (before && isRecord(before.offer) && before.offer.promotionId !== undefined) {
      offer.promotionId = before.offer.promotionId;
    }
    result.offer = offer;
  }
  if (!before) return { ...result, approval: "pending", reviewedAt: null, featuredUntil: null };
  for (const field of PLACEMENT_REVIEW) if (before[field] !== undefined) result[field] = before[field];
  return result;
}

/**
 * R5: what a merchant sends, reduced to its own store. Other stores' entries
 * come from the stored value; promotions and placements keep the stored
 * review (a new one starts "pending"; preloaded demo promotions "approved").
 */
function ownStoreSections(storeId: string, stored: JsonRecord, sections: JsonRecord): JsonRecord {
  const own = (item: unknown) => isRecord(item) && item.storeId === storeId;
  // Anyone can sign up an own store: it has a limit, and its details go through /api/stores.
  const limited = isOwnStoreId(storeId);
  const storedProducts = list(stored.customProducts).filter(isRecord);
  const otherIds = new Set([
    ...PRODUCTS.filter((product) => product.storeId !== storeId).map((product) => product.id),
    ...storedProducts.filter((product) => !own(product)).map((product) => String(product.id)),
  ]);
  const sentIds = new Set<string>();
  const sentProducts = list(sections.customProducts)
    .flatMap((raw) => {
      const product = own(raw) ? readProduct(raw, storeId) : null;
      if (!product || otherIds.has(product.id) || sentIds.has(product.id)) return [];
      sentIds.add(product.id);
      return [product];
    })
    .slice(0, limited ? STORE_LIMITS.products : undefined);
  const productStore = new Map<string, unknown>([
    ...PRODUCTS.map((product): [string, unknown] => [product.id, product.storeId]),
    ...[...storedProducts, ...sentProducts].map((product): [string, unknown] => [String(product.id), product.storeId]),
  ]);
  const isOwnProduct = (id: unknown) => typeof id === "string" && productStore.get(id) === storeId;

  const out: JsonRecord = {};
  for (const [name, value] of Object.entries(sections)) {
    if (name === "customProducts") {
      out[name] = [...storedProducts.filter((product) => !own(product)), ...sentProducts];
    } else if (name === "removedProductIds") {
      out[name] = [
        ...list(stored[name]).filter((id) => !isOwnProduct(id)),
        ...new Set(list(value).filter(isOwnProduct)),
      ];
    } else if (name === "stockStatus") {
      out[name] = {
        ...Object.fromEntries(Object.entries(dict(stored[name])).filter(([id]) => !isOwnProduct(id))),
        ...Object.fromEntries(Object.entries(dict(value)).filter(([id, inStock]) => isOwnProduct(id) && typeof inStock === "boolean")),
      };
    } else if (name === "storeDetails" || name === "storePauses" || name === "storeClosures") {
      if (limited) continue;
      const { [storeId]: _mine, ...others } = dict(stored[name]);
      const sent = dict(value);
      const entry = storeId in sent ? readStoreEntry(name, sent[storeId]) : null;
      out[name] = entry !== null ? { ...others, [storeId]: entry } : storeId in sent ? dict(stored[name]) : others;
    } else if (name === "promotions" || name === "placementRequests") {
      const others = list(stored[name]).filter((item) => !own(item));
      const taken = new Set(others.map((item) => (item as JsonRecord).id));
      out[name] = [
        ...others,
        ...list(value)
          .flatMap((raw) => {
            const item = !own(raw) ? null : name === "promotions" ? readPromotion(raw, storeId) : readPlacement(raw, storeId);
            return item && !taken.has(item.id) ? [reviewed(name, item, stored)] : [];
          })
          .slice(0, limited ? STORE_LIMITS.promotions : SAMPLE_STORE_ITEMS),
      ];
    }
  }
  return out;
}

/** The shared value with only the own stores this caller reads: of the rest, not even that they exist. */
function withReadableStores(actor: Actor, value: JsonRecord): JsonRecord {
  const ownStores = readableStores(actor, value);
  const hidden = (id: unknown) => isOwnStoreId(id) && !(id in ownStores);
  const products = new Set(
    list(value.customProducts).flatMap((item) => (isRecord(item) && hidden(item.storeId) ? [item.id] : [])),
  );
  return {
    ...Object.fromEntries(
      Object.entries(value).map(([name, section]) => [
        name,
        Array.isArray(section)
          ? section.filter((item) => (isRecord(item) ? !hidden(item.storeId) : !products.has(item)))
          : isRecord(section)
            ? Object.fromEntries(Object.entries(section).filter(([id]) => !hidden(id) && !products.has(id)))
            : section,
      ]),
    ),
    ownStores,
  };
}

/**
 * R5: what each caller reads. Admin: everything. Others: no treasury nor history of the commission.
 * Outside staff: suspensions only of stores and of the caller itself;
 * promotions of other stores only approved; placement requests of other
 * stores without the rejected ones and the rejection notes; nothing at all of
 * an own store that is not published.
 */
function forReader(actor: Actor, key: SharedKey, value: JsonRecord): JsonRecord {
  const readable: JsonRecord = key === "platform_config" ? value : withReadableStores(actor, value);
  if (actor.kind === "demo_sync" || actor.role === "admin") return readable;
  const result: JsonRecord = { ...readable };
  if (key === "platform_config") {
    for (const field of ADMIN_FIELDS) delete result[field];
    if (!isStaff(actor) && isRecord(value.actorStatuses)) {
      result.actorStatuses = Object.fromEntries(
        Object.entries(value.actorStatuses).filter(
          ([id]) => getStore(id) !== undefined || isOwnStoreId(id) || id === actor.actorId,
        ),
      );
    }
    return result;
  }
  const operated = operatedStore(actor, value);
  if (result.storeOpeningMetrics) {
    const id = operated;
    const metrics = dict(result.storeOpeningMetrics);
    result.storeOpeningMetrics = id && metrics[id] ? { [id]: metrics[id] } : {};
  }
  if (isStaff(actor)) return result;
  const mine = (item: JsonRecord) => operated !== null && item.storeId === operated;
  if (Array.isArray(result.promotions)) {
    result.promotions = result.promotions.filter(
      (item) => isRecord(item) && (mine(item) || item.approval === "approved"),
    );
  }
  if (Array.isArray(result.placementRequests)) {
    result.placementRequests = result.placementRequests
      .filter((item): item is JsonRecord => isRecord(item) && (mine(item) || item.approval !== "rejected"))
      .map((item) => {
        if (mine(item)) return item;
        const { rejectionNote: _note, ...rest } = item;
        return rest;
      });
  }
  return result;
}

function toClient(actor: Actor, row: SharedRow | undefined) {
  return row
    ? { value: forReader(actor, row.key, row.value), updatedAt: row.updated_at, updatedBy: row.updated_by }
    : null;
}

export async function GET(request: Request) {
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });
  const auth = await resolveActor(request, client);
  if ("response" in auth) return auth.response;
  const { actor } = auth;

  const { data, error } = await client.from(TABLE).select("key,value,updated_at,updated_by").in("key", [...KEYS]);
  if (error) return reply(503, { ok: false, reason: "shared_state_unavailable", table: TABLE });
  const rows = new Map((data as SharedRow[]).map((row) => [row.key, row]));
  return reply(200, {
    ok: true,
    state: {
      platform_config: toClient(actor, rows.get("platform_config")),
      merchant_operations: toClient(actor, rows.get("merchant_operations")),
    },
  });
}

export async function PATCH(request: Request) {
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });
  const auth = await resolveActor(request, client);
  if ("response" in auth) return auth.response;
  const { actor } = auth;

  const body = await readBody(request);
  const key = body?.key;
  const sections = body?.sections;
  if (!isKey(key)) return reply(422, { ok: false, reason: "invalid_key" });
  if (!isRecord(sections)) return reply(422, { ok: false, reason: "invalid_sections" });
  const invalid = sectionsError(key, sections);
  if (invalid) return reply(422, { ok: false, reason: invalid });

  // Merge per section with compare-and-set, so two devices changing different
  // sections at the same moment do not erase each other.
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const current = await client
      .from(TABLE)
      .select("key,value,updated_at,updated_by")
      .eq("key", key)
      .maybeSingle();
    if (current.error) return reply(503, { ok: false, reason: "shared_state_unavailable", table: TABLE });
    const row = current.data as SharedRow | null;
    // R5: a merchant changes only the store it operates.
    const storeId = operatedStore(actor, row?.value ?? {});
    if (!mayWrite(actor, key, sections, storeId)) return reply(403, { ok: false, reason: "role_forbidden" });
    const team = actor.kind === "demo_sync" || actor.role === "admin" || actor.role === "moderator";
    let written: JsonRecord;
    if ("hoursAction" in sections) {
      const action = dict(sections.hoursAction);
      const id = action.storeId;
      const exists = typeof id === "string" && (getStore(id) !== undefined || id in readableStores(actor, row?.value ?? {}));
      if (Object.keys(sections).length !== 1 || typeof id !== "string" || !exists) {
        return reply(422, { ok: false, reason: "invalid_store" });
      }
      if (!team && storeId !== id) return reply(403, { ok: false, reason: "role_forbidden" });
      const changed = changeHours((row?.value ?? {}) as Operations, id, action as HoursAction, Date.now(), !isDemoLocalEnv());
      if (!changed) return reply(422, { ok: false, reason: "invalid_hours" });
      written = changed;
    } else if (key === "platform_config") written = withCommissionHistory(actor, row?.value ?? {}, sections);
    else if (team) written = teamSections(row?.value ?? {}, sections, actor.kind === "demo_sync" || !actor.app);
    else written = ownStoreSections(storeId as string, row?.value ?? {}, sections);
    const value = { ...(row?.value ?? {}), ...written };
    const max = !team && isOwnStoreId(storeId) ? OWN_STORES_MAX_CHARS : MAX_VALUE_CHARS;
    if (JSON.stringify(value).length > max || (!team && storeSize(value, storeId as string) > OWN_STORE_MAX_CHARS)) {
      return reply(413, { ok: false, reason: "state_too_large" });
    }
    const now = new Date().toISOString();

    if (!row) {
      const inserted = await client
        .from(TABLE)
        .insert({ key, value, updated_at: now, updated_by: actor.label })
        .select("key,value,updated_at,updated_by")
        .single();
      if (!inserted.error) return reply(200, { ok: true, [key]: toClient(actor, inserted.data as SharedRow) });
      if (inserted.error.code === "23505") continue; // created meanwhile: merge again
      return reply(503, { ok: false, reason: "shared_state_unavailable", table: TABLE });
    }

    const updated = await client
      .from(TABLE)
      .update({ value, updated_at: now, updated_by: actor.label })
      .eq("key", key)
      .eq("updated_at", row.updated_at)
      .select("key,value,updated_at,updated_by")
      .maybeSingle();
    if (updated.error) return reply(503, { ok: false, reason: "shared_state_unavailable", table: TABLE });
    if (updated.data) return reply(200, { ok: true, [key]: toClient(actor, updated.data as SharedRow) });
    // Someone wrote in between: read again and merge.
  }
  return reply(409, { ok: false, reason: "conflict" });
}
