import { randomBytes } from "node:crypto";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { PRODUCTS } from "@/lib/omnidrop/data";
import { isOwnStoreId } from "@/lib/omnidrop/own-stores";
import { SHARED_KEY, changeRow, operatedStore, savedStores } from "@/lib/omnidrop/own-stores-server";
import { isDemoLocalEnv } from "@/lib/system-config";
import {
  ID_PATTERN,
  isCrossSiteRequest,
  isRecord,
  overMemoryLimit,
  rateLimitedReply,
  readBody,
  reply,
  resolveActor,
  text,
  type JsonRecord,
} from "../../orders/shared";

/**
 * /api/stores/photo — the photo or logo of an own store and the photos of the products, as every customer sees them.
 *
 * GET ?id=<store or product>&v=<version>   the image. Its version is new with each photo and cannot be guessed: it
 *      comes in the section `photos` of "merchant_operations", where each one only reads the stores it may see
 *      (/api/shared-state). So the photos of a store in review are only for its owner and the team.
 * POST { id, image }   a photo as a data URL, already made small by the device, or null to take it off. Only for the
 *      store this account operates; the team, for any.
 *
 * One row per photo in omnidrop_shared_state, apart from the operating state, which every device reads all the time.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TABLE = "omnidrop_shared_state";
const PREFIX = "store_photo:";
const IMAGE = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
const IMAGE_MAX_CHARS = 200_000;
const unavailable = () => reply(503, { ok: false, reason: "photos_unavailable" });
const invalid = () => reply(422, { ok: false, reason: "invalid_request" });
const unknown = () => reply(404, { ok: false, reason: "not_found" });

/** What the file really is, whatever it says: only the three kinds of photo a browser makes. */
function readImage(value: unknown) {
  const [, type, data] = (typeof value === "string" && value.length <= IMAGE_MAX_CHARS && IMAGE.exec(value)) || [];
  if (!type || !data) return null;
  const bytes = Buffer.from(data, "base64");
  const head = bytes.toString("latin1", 0, 12);
  const real = type === "jpeg" ? head.startsWith("\xff\xd8\xff") : type === "png" ? head.startsWith("\x89PNG") : /^RIFF[^]{4}WEBP$/.test(head);
  return real ? { type: `image/${type}`, bytes } : null;
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const id = params.get("id") ?? "";
  const client = getSupabaseAdminClient();
  if (!client) return unavailable();
  if (!ID_PATTERN.test(id)) return unknown();
  const { data, error } = await client.from(TABLE).select("value").eq("key", PREFIX + id).maybeSingle();
  if (error) return unavailable();
  const saved: JsonRecord = data && isRecord(data.value) ? data.value : {};
  const image = text(saved.version) !== null && saved.version === params.get("v") ? readImage(saved.image) : null;
  if (!image) return unknown();
  return new Response(new Uint8Array(image.bytes), {
    // For good in each phone: another photo has another address. A day in the network of the host.
    headers: { "Content-Type": image.type, "Cache-Control": "public, max-age=31536000, s-maxage=86400, immutable" },
  });
}

export async function POST(request: Request) {
  if (isDemoLocalEnv()) return reply(403, { ok: false, reason: "not_in_demo" });
  if (isCrossSiteRequest(request)) return reply(403, { ok: false, reason: "cross_site" });
  const client = getSupabaseAdminClient();
  if (!client) return unavailable();
  const auth = await resolveActor(request, client);
  if ("response" in auth) return auth.response;
  const { actor } = auth;
  if (actor.kind !== "pi") return reply(403, { ok: false, reason: "pi_session_required" });
  // A whole menu goes up one by one the first time its panel is opened.
  if (overMemoryLimit(`store-photo:${actor.uid}`, 100, 60_000)) return rateLimitedReply(60);
  const body = await readBody(request);
  const id = text(body?.id);
  const image = body?.image;
  if (!id || !ID_PATTERN.test(id) || (image !== null && !readImage(image))) return invalid();

  const { data, error } = await client.from(TABLE).select("value").eq("key", SHARED_KEY).maybeSingle();
  if (error) return unavailable();
  const operations: JsonRecord = data && isRecord(data.value) ? data.value : {};
  const products = [...PRODUCTS, ...(Array.isArray(operations.customProducts) ? operations.customProducts : [])];
  // A product that was just added gets here a moment later: the device tries again.
  const storeId = isOwnStoreId(id) ? id : products.find((product) => isRecord(product) && product.id === id)?.storeId;
  if (typeof storeId !== "string" || (isOwnStoreId(storeId) && !savedStores(operations).has(storeId))) return unknown();
  const team = actor.role === "admin" || actor.role === "moderator";
  if (!team && operatedStore(actor, operations) !== storeId) return reply(403, { ok: false, reason: "role_forbidden" });

  const version = randomBytes(9).toString("base64url");
  const row = { key: PREFIX + id, value: { image, version }, updated_at: new Date().toISOString(), updated_by: actor.label };
  const written = image === null
    ? await client.from(TABLE).delete().eq("key", PREFIX + id)
    : await client.from(TABLE).upsert(row, { onConflict: "key" });
  if (written.error) return unavailable();
  const marked = await changeRow(client, actor.label, SHARED_KEY, (saved) => {
    const { [id]: _before, ...photos } = saved && isRecord(saved.photos) ? saved.photos : {};
    return { ...saved, photos: image === null ? photos : { ...photos, [id]: version } };
  });
  return marked ? reply(200, { ok: true, version: image === null ? null : version }) : unavailable();
}
