import { changeHours, type HoursAction, type Operations } from "@/lib/omnidrop/store-availability";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { isRecord, isStaff, readBody, reply, resolveActor, type Actor, type JsonRecord } from "@/app/api/orders/shared";
import { DEMO_PROMOTIONS, PRODUCTS, getStore } from "@/lib/omnidrop/data";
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
 * suspensions. merchant_operations: catalog additions, stock, pauses and
 * closures, promotions, placements, ad prices (product photos stay on each
 * device).
 *
 * Callers: demo sync key (while demo sync is on) or a verified Pi session.
 * Writing platform_config: admin or demo_sync.
 * Writing merchant_operations: admin, moderator (Moderador Principal),
 * demo_sync, or a merchant (only its operating sections, not the ad price list).
 * R5: a merchant only changes its own store (the rest is kept as stored) and
 * never the review of a promotion or placement (only admin and moderator).
 * R5: reading is filtered by role (see forReader).
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TABLE = "omnidrop_shared_state";
const KEYS = ["platform_config", "merchant_operations"] as const;
type SharedKey = (typeof KEYS)[number];
const MAX_VALUE_CHARS = 400_000;
const MAX_ATTEMPTS = 3;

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

function mayWrite(actor: Actor, key: SharedKey, sections: JsonRecord): boolean {
  if (actor.kind === "demo_sync") return true;
  if (actor.role === "admin") return true;
  if (key === "platform_config") return false;
  if (actor.role === "moderator") return true;
  if (actor.role === "merchant") {
    return Boolean(actor.actorId) && Object.keys(sections).every((name) => MERCHANT_ROLE_SECTIONS.has(name));
  }
  return false;
}

/** R5: fields of a placement request only admin and moderator set. */
const PLACEMENT_REVIEW = ["approval", "reviewedAt", "featuredUntil", "rejectionNote", "omniRefunded"] as const;
const TREASURY_FIELDS = ["treasuryOperationsPercent", "treasuryReservePercent"];
const DEMO_PROMOTION_IDS = new Set(DEMO_PROMOTIONS.map((promotion) => promotion.id));

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const dict = (value: unknown): JsonRecord => (isRecord(value) ? value : {});

/**
 * R5: what a merchant sends, reduced to its own store. Other stores' entries
 * come from the stored value; promotions and placements keep the stored
 * review (a new one starts "pending"; preloaded demo promotions "approved").
 */
function ownStoreSections(storeId: string, stored: JsonRecord, sections: JsonRecord): JsonRecord {
  const own = (item: unknown) => isRecord(item) && item.storeId === storeId;
  const storedProducts = list(stored.customProducts).filter(isRecord);
  const otherIds = new Set([
    ...PRODUCTS.filter((product) => product.storeId !== storeId).map((product) => product.id),
    ...storedProducts.filter((product) => !own(product)).map((product) => String(product.id)),
  ]);
  const sentProducts = list(sections.customProducts).filter(
    (product) => own(product) && !otherIds.has(String((product as JsonRecord).id)),
  );
  const productStore = new Map<string, unknown>([
    ...PRODUCTS.map((product): [string, unknown] => [product.id, product.storeId]),
    ...[...storedProducts, ...(sentProducts as JsonRecord[])].map((product): [string, unknown] => [
      String(product.id),
      product.storeId,
    ]),
  ]);
  const isOwnProduct = (id: unknown) => typeof id === "string" && productStore.get(id) === storeId;
  const reviewed = (name: string, item: unknown): JsonRecord => {
    const sent = item as JsonRecord;
    const before = list(stored[name]).find((old) => isRecord(old) && old.id === sent.id && own(old)) as
      | JsonRecord
      | undefined;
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
  };

  const out: JsonRecord = {};
  for (const [name, value] of Object.entries(sections)) {
    if (name === "customProducts") {
      out[name] = [...storedProducts.filter((product) => !own(product)), ...sentProducts];
    } else if (name === "removedProductIds") {
      out[name] = [
        ...list(stored[name]).filter((id) => !isOwnProduct(id)),
        ...list(value).filter(isOwnProduct),
      ];
    } else if (name === "stockStatus") {
      out[name] = {
        ...Object.fromEntries(Object.entries(dict(stored[name])).filter(([id]) => !isOwnProduct(id))),
        ...Object.fromEntries(Object.entries(dict(value)).filter(([id]) => isOwnProduct(id))),
      };
    } else if (name === "storeDetails" || name === "storePauses" || name === "storeClosures") {
      const { [storeId]: _mine, ...others } = dict(stored[name]);
      const sent = dict(value);
      out[name] = storeId in sent ? { ...others, [storeId]: sent[storeId] } : others;
    } else if (name === "promotions" || name === "placementRequests") {
      const others = list(stored[name]).filter((item) => !own(item));
      const taken = new Set(others.map((item) => (item as JsonRecord).id));
      out[name] = [
        ...others,
        ...list(value)
          .filter((item) => own(item) && !taken.has((item as JsonRecord).id))
          .map((item) => reviewed(name, item)),
      ];
    }
  }
  return out;
}

/**
 * R5: what each caller reads. Admin: everything. Others: no treasury.
 * Outside staff: suspensions only of stores and of the caller itself;
 * promotions of other stores only approved; placement requests of other
 * stores without the rejected ones and the rejection notes.
 */
function forReader(actor: Actor, key: SharedKey, value: JsonRecord): JsonRecord {
  if (actor.kind === "demo_sync" || actor.role === "admin") return value;
  const result: JsonRecord = { ...value };
  if (key === "platform_config") {
    for (const field of TREASURY_FIELDS) delete result[field];
    if (!isStaff(actor) && isRecord(value.actorStatuses)) {
      result.actorStatuses = Object.fromEntries(
        Object.entries(value.actorStatuses).filter(([id]) => getStore(id) !== undefined || id === actor.actorId),
      );
    }
    return result;
  }
  if (result.storeOpeningMetrics) {
    const id = actor.role === "merchant" && actor.actorId;
    const metrics = dict(result.storeOpeningMetrics);
    result.storeOpeningMetrics = id && metrics[id] ? { [id]: metrics[id] } : {};
  }
  if (isStaff(actor)) return result;
  const mine = (item: JsonRecord) => Boolean(actor.actorId) && item.storeId === actor.actorId;
  if (Array.isArray(value.promotions)) {
    result.promotions = value.promotions.filter(
      (item) => isRecord(item) && (mine(item) || item.approval === "approved"),
    );
  }
  if (Array.isArray(value.placementRequests)) {
    result.placementRequests = value.placementRequests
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
  if (!mayWrite(actor, key, sections)) return reply(403, { ok: false, reason: "role_forbidden" });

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
    // R5: a merchant changes only its own store.
    const merchant = actor.kind === "pi" && actor.role === "merchant";
    let written: JsonRecord;
    if ("hoursAction" in sections) {
      const action = dict(sections.hoursAction);
      const id = action.storeId;
      if (Object.keys(sections).length !== 1 || typeof id !== "string" || !getStore(id)) {
        return reply(422, { ok: false, reason: "invalid_store" });
      }
      if (merchant && actor.actorId !== id) return reply(403, { ok: false, reason: "role_forbidden" });
      const changed = changeHours((row?.value ?? {}) as Operations, id, action as HoursAction, Date.now(), !isDemoLocalEnv());
      if (!changed) return reply(422, { ok: false, reason: "invalid_hours" });
      written = changed;
    } else written = merchant ? ownStoreSections(actor.actorId as string, row?.value ?? {}, sections) : sections;
    const value = { ...(row?.value ?? {}), ...written };
    if (JSON.stringify(value).length > MAX_VALUE_CHARS) return reply(413, { ok: false, reason: "state_too_large" });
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
