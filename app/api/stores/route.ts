import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { isDemoLocalEnv } from "@/lib/system-config";
import { isOpenStatus, readProfile, sameName } from "@/lib/omnidrop/own-stores";
import {
  OWN_STORES_MAX_CHARS,
  changeOwnStore,
  changeSignup,
  documentKey,
  ensureOwnStore,
} from "@/lib/omnidrop/own-stores-server";
import { readContact, signupContact } from "@/lib/omnidrop/signup";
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
} from "../orders/shared";

/**
 * /api/stores — the own store of the merchant who calls, in the pilot and in Mainnet.
 *
 * GET                    its store: status, what the customers will see, and its private part.
 *                        Rejected or revoked it is in `closed`, with the reason, and cannot be opened.
 * GET ?document=<uid>    the photo it sent as proof; without an uid, its own. Another one's,
 *                        only the Propietario.
 * POST { action: "save", name, type, address, coordinates, tagline, eta, city, email, contact }
 * POST { action: "document", image }   a photo as a data URL, already made small by the device.
 *
 * Being the owner is what the verified Pi account gives here, never the body, and only while the
 * store is open (in review, given back or approved). Saving never publishes: only the
 * Propietario approves (/api/admin/operator-requests, /api/applications). A store that was
 * given back goes to review again when it is saved, and so does an approved one with a new name:
 * nobody becomes another store after its approval. The menu goes through /api/shared-state.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TABLE = "omnidrop_shared_state";
const IMAGE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const IMAGE_MAX_CHARS = 500_000;
const unavailable = () => reply(503, { ok: false, reason: "stores_unavailable" });
const invalid = () => reply(422, { ok: false, reason: "invalid_request" });

async function open(request: Request) {
  if (isDemoLocalEnv()) return { response: reply(403, { ok: false, reason: "not_in_demo" }) };
  if (isCrossSiteRequest(request)) return { response: reply(403, { ok: false, reason: "cross_site" }) };
  const client = getSupabaseAdminClient();
  if (!client) return { response: unavailable() };
  const auth = await resolveActor(request, client);
  if ("response" in auth) return auth;
  if (auth.actor.kind !== "pi") return { response: reply(403, { ok: false, reason: "pi_session_required" }) };
  return { client, actor: auth.actor };
}

export async function GET(request: Request) {
  const opened = await open(request);
  if ("response" in opened) return opened.response;
  const { client, actor } = opened;

  const asked = new URL(request.url).searchParams.get("document");
  if (asked !== null) {
    const uid = asked || actor.uid;
    if (!ID_PATTERN.test(uid)) return invalid();
    if (uid !== actor.uid && actor.role !== "admin") return reply(403, { ok: false, reason: "role_forbidden" });
    const { data, error } = await client.from(TABLE).select("value").eq("key", documentKey(uid)).maybeSingle();
    if (error) return unavailable();
    return reply(200, { ok: true, image: data && isRecord(data.value) ? text(data.value.image) : null });
  }

  const own = await ensureOwnStore(client, actor.label, actor.uid);
  if (own === "unavailable") return unavailable();
  if (own === "none") return reply(200, { ok: true, store: null });
  const { owner: _owner, ...store } = own.store;
  if (!isOpenStatus(own.record.status)) return reply(200, { ok: true, store: null, closed: { id: own.id, ...store } });
  const document = await client.from(TABLE).select("key").eq("key", documentKey(actor.uid)).maybeSingle();
  if (document.error) return unavailable();
  const { city, email, contact } = signupContact(own.record);
  return reply(200, { ok: true, store: { id: own.id, ...store, city, email, contact, document: document.data !== null } });
}

export async function POST(request: Request) {
  const opened = await open(request);
  if ("response" in opened) return opened.response;
  const { client, actor } = opened;
  if (overMemoryLimit(`own-store:${actor.uid}`, 20, 60_000)) return rateLimitedReply(60);
  const body = await readBody(request);
  if (!body) return invalid();

  const own = await ensureOwnStore(client, actor.label, actor.uid);
  if (own === "unavailable") return unavailable();
  if (own === "none" || !isOpenStatus(own.record.status) || !isOpenStatus(own.store.status)) {
    return reply(403, { ok: false, reason: "no_store" });
  }

  if (body.action === "document") {
    const { image } = body;
    if (typeof image !== "string" || image.length > IMAGE_MAX_CHARS || !IMAGE.test(image)) return invalid();
    const { error } = await client.from(TABLE).upsert(
      { key: documentKey(actor.uid), value: { uid: actor.uid, image }, updated_at: new Date().toISOString(), updated_by: actor.label },
      { onConflict: "key" },
    );
    return error ? unavailable() : reply(200, { ok: true });
  }

  if (body.action !== "save") return invalid();
  const profile = readProfile(body);
  const reach = readContact(body);
  if (!profile || !reach || profile.address.length < 4) return invalid();
  // Outside the area there is no delivery: it says so instead of saving a store nobody will see.
  if (isRecord(body.coordinates) && !profile.coordinates) return reply(422, { ok: false, reason: "outside_area" });

  const saved = await changeOwnStore(client, actor.label, own.id, (before) => {
    if (!before || !isOpenStatus(before.status)) return null;
    const again = before.status === "draft" || (before.status === "approved" && !sameName(before.name, profile.name));
    return { owner: before.owner, status: again ? "pending" : before.status, ...(before.since && { since: before.since }), ...profile };
  }, OWN_STORES_MAX_CHARS);
  if (saved === "full") return reply(413, { ok: false, reason: "state_too_large" });
  if (typeof saved === "string") return unavailable();
  if (!isOpenStatus(saved.status)) return reply(403, { ok: false, reason: "no_store" });
  const written = await changeSignup(client, actor.label, actor.uid, (record) => ({
    ...record,
    ...reach,
    status: saved.status,
    ...(record.status !== saved.status && { submittedAt: new Date().toISOString() }),
  }));
  if (!written) return unavailable();
  const { owner: _owner, ...store } = saved;
  return reply(200, { ok: true, store: { id: own.id, ...store, ...reach } });
}
