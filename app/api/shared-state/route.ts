import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { isRecord, readBody, reply, resolveActor, type Actor, type JsonRecord } from "@/app/api/orders/shared";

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
 * Everyone may read. Writing platform_config: admin or demo_sync.
 * Writing merchant_operations: admin, moderator, demo_sync, or a merchant
 * (only its operating sections, not the ad price list). Per-store ownership
 * of a merchant's changes is not enforced yet.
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

function toClient(row: SharedRow | undefined) {
  return row ? { value: row.value, updatedAt: row.updated_at, updatedBy: row.updated_by } : null;
}

export async function GET(request: Request) {
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });
  const auth = await resolveActor(request, client);
  if ("response" in auth) return auth.response;

  const { data, error } = await client.from(TABLE).select("key,value,updated_at,updated_by").in("key", [...KEYS]);
  if (error) return reply(503, { ok: false, reason: "shared_state_unavailable", table: TABLE });
  const rows = new Map((data as SharedRow[]).map((row) => [row.key, row]));
  return reply(200, {
    ok: true,
    state: {
      platform_config: toClient(rows.get("platform_config")),
      merchant_operations: toClient(rows.get("merchant_operations")),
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
    const value = { ...(row?.value ?? {}), ...sections };
    if (JSON.stringify(value).length > MAX_VALUE_CHARS) return reply(413, { ok: false, reason: "state_too_large" });
    const now = new Date().toISOString();

    if (!row) {
      const inserted = await client
        .from(TABLE)
        .insert({ key, value, updated_at: now, updated_by: actor.label })
        .select("key,value,updated_at,updated_by")
        .single();
      if (!inserted.error) return reply(200, { ok: true, [key]: toClient(inserted.data as SharedRow) });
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
    if (updated.data) return reply(200, { ok: true, [key]: toClient(updated.data as SharedRow) });
    // Someone wrote in between: read again and merge.
  }
  return reply(409, { ok: false, reason: "conflict" });
}
