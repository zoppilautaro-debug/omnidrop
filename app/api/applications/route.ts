import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { isMainnetBlocked } from "@/lib/system-config";
import { STORE_LIMITS, cleanText, isPublished, sameName, type OwnStoreStatus } from "@/lib/omnidrop/own-stores";
import {
  answered,
  changeOwnStore,
  ensureOwnStore,
  isOwnSignup,
  newStoreId,
  readStoresForReview,
} from "@/lib/omnidrop/own-stores-server";
import { readSignup, signupContact } from "@/lib/omnidrop/signup";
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
  type AdminClient,
  type JsonRecord,
} from "../orders/shared";

/**
 * /api/applications — early sign-up of stores and riders in Mainnet.
 *
 * No answer here ever writes omnidrop_users: an approved application gives no role,
 * order or payment, and R6 stays as it is. A rider is only someone to contact. A
 * merchant gets its own store at once, in review, and fills it in (/api/stores);
 * approving it shows it in the catalog of Mainnet, where nobody can buy yet. The
 * Testnet pilot keeps its own sign-up (/api/operator-access), under other keys.
 *
 * GET              is it open for me, and my own applications.
 * GET ?review=1    every application; only the Propietario (role admin).
 * POST { action: "submit", module, name, detail, category, address, city, email, contact, terms: true, consent: true }
 * POST { action: "review", module, uid, decision: "approve" | "reject" | "draft", name, note }
 *      "draft" gives an own store back to be corrected; `note` says why. `name` is the one the
 *      team read: if its merchant changed it meanwhile, it is not approved.
 *
 * Switch: the row "feature:mainnet_signup" of omnidrop_shared_state, read on
 * every call: { "mode": "off" | "test" | "on", "users": ["name"] }. "test"
 * opens it only for those Pi users. No row, another value or a failure: off.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TABLE = "omnidrop_shared_state";
const SWITCH = "feature:mainnet_signup";
const PREFIX = "mainnet_application:";
const LIST_LIMIT = 500;

type Module = "merchant" | "rider";
const MODULES: readonly Module[] = ["merchant", "rider"];
const isModule = (value: unknown): value is Module => MODULES.includes(value as Module);
const unavailable = () => reply(503, { ok: false, reason: "applications_unavailable" });
const keyOf = (module: Module, uid: string) => `${PREFIX}${module}:${uid}`;
const plainName = (value: unknown) => (typeof value === "string" ? value.trim().replace(/^@/, "").toLowerCase() : "");

async function isOpenFor(client: AdminClient, username: string): Promise<boolean> {
  const { data, error } = await client.from(TABLE).select("value").eq("key", SWITCH).maybeSingle();
  const value: unknown = data?.value;
  if (error || !isRecord(value)) return false;
  if (value.mode === "on") return true;
  return value.mode === "test" && Array.isArray(value.users) && value.users.some((user) => plainName(user) === plainName(username));
}

const DECISIONS = new Map<unknown, OwnStoreStatus>([["approve", "approved"], ["reject", "rejected"], ["draft", "draft"]]);
const ANSWERS: readonly unknown[] = [...DECISIONS.values()];

/** What the person sees of its own application, and the Propietario of each one. */
function publicApplication(record: JsonRecord, review: boolean) {
  // Approved when it was only a list of people: its store has not been reviewed yet.
  const unseen = record.status === "approved" && isOwnSignup(record) && !record.actorId;
  return {
    module: record.module,
    status: ANSWERS.includes(record.status) && !unseen ? record.status : "pending",
    submittedAt: text(record.submittedAt),
    ...(review && {
      uid: record.uid,
      username: text(record.username) ?? "",
      name: text(record.name) ?? "",
      detail: text(record.detail) ?? "",
      ...signupContact(record),
      reviewedAt: text(record.reviewedAt),
      reviewedBy: text(record.reviewedBy),
    }),
  };
}

async function open(request: Request) {
  if (!isMainnetBlocked()) return { response: reply(403, { ok: false, reason: "mainnet_only" }) };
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

  if (new URL(request.url).searchParams.has("review")) {
    if (actor.role !== "admin") return reply(403, { ok: false, reason: "role_forbidden" });
    const { data, error } = await client
      .from(TABLE)
      .select("key,value")
      .like("key", `${PREFIX}%`)
      .order("updated_at", { ascending: false })
      .limit(LIST_LIMIT);
    const storeOf = await readStoresForReview(client);
    if (error || !storeOf) return unavailable();
    return reply(200, {
      ok: true,
      applications: (data ?? []).flatMap(({ value }) => {
        if (!isRecord(value)) return [];
        const store = isOwnSignup(value) ? storeOf(value) : null;
        return [{ ...publicApplication(value, true), store, ...(store && { status: store.status }) }];
      }),
    });
  }

  // Closed: nothing else is asked, and the screen stays as it was.
  if (!(await isOpenFor(client, actor.username))) return reply(200, { ok: true, open: false, applications: [] });
  const { data, error } = await client
    .from(TABLE)
    .select("value")
    .in("key", MODULES.map((module) => keyOf(module, actor.uid)));
  if (error) return unavailable();
  return reply(200, {
    ok: true,
    open: true,
    applications: (data ?? []).flatMap(({ value }) => (isRecord(value) ? [publicApplication(value, false)] : [])),
  });
}

export async function POST(request: Request) {
  const opened = await open(request);
  if ("response" in opened) return opened.response;
  const { client, actor } = opened;
  if (overMemoryLimit(`application:${actor.uid}`, actor.role === "admin" ? 30 : 6, 60_000)) return rateLimitedReply(60);
  const body = await readBody(request);
  const module = body?.module;
  if (!body || !isModule(module)) return reply(422, { ok: false, reason: "invalid_request" });
  const now = new Date().toISOString();

  if (body.action === "submit") {
    if (!(await isOpenFor(client, actor.username))) return reply(403, { ok: false, reason: "signup_closed" });
    const signup = readSignup(body);
    if (!signup) return reply(422, { ok: false, reason: "invalid_request" });
    const actorId = module === "merchant" ? newStoreId() : null;
    const value = {
      uid: actor.uid, username: actor.username, module, ...signup, ...(actorId && { actorId }), status: "pending", submittedAt: now,
    };
    // One per account and module: the key is unique, so two taps give one.
    const { error } = await client
      .from(TABLE)
      .insert({ key: keyOf(module, actor.uid), value, updated_at: now, updated_by: actor.label });
    if (error?.code === "23505") return reply(409, { ok: false, reason: "already_registered" });
    if (error) return unavailable();
    // If this one fails, the store is made when it is opened.
    if (actorId) await ensureOwnStore(client, actor.label, actor.uid);
    return reply(201, { ok: true, application: publicApplication(value, false) });
  }

  if (body.action === "review") {
    if (actor.role !== "admin") return reply(403, { ok: false, reason: "role_forbidden" });
    const uid = text(body.uid);
    const note = cleanText(body.note, 0, STORE_LIMITS.note);
    const status = DECISIONS.get(body.decision);
    if (!uid || !ID_PATTERN.test(uid) || !status || note === null || (status === "draft" && module !== "merchant")) {
      return reply(422, { ok: false, reason: "invalid_request" });
    }
    const own = module === "merchant" ? await ensureOwnStore(client, actor.label, uid) : "none";
    if (own === "unavailable") return unavailable();
    if (status === "approved" && own !== "none" && typeof body.name === "string" && !sameName(body.name, own.store.name)) {
      return reply(409, { ok: false, reason: "conflict" });
    }
    /** The answer, on its own store: closing it goes first and publishing it, last. */
    const show = async () =>
      own === "none" ||
      typeof (await changeOwnStore(client, actor.label, own.id, (before) => before && answered(before, status, note))) !== "string";
    if (status !== "approved" && !(await show())) return unavailable();
    const key = keyOf(module, uid);
    const found = await client.from(TABLE).select("value,updated_at").eq("key", key).maybeSingle();
    if (found.error) return unavailable();
    if (!found.data || !isRecord(found.data.value)) return reply(404, { ok: false, reason: "request_not_found" });
    // Two reviews at the same moment never overwrite each other.
    const saved = await client
      .from(TABLE)
      .update({
        value: { ...found.data.value, status, reviewedAt: now, reviewedBy: actor.username },
        updated_at: now,
        updated_by: actor.label,
      })
      .eq("key", key)
      .eq("updated_at", found.data.updated_at)
      .select("key")
      .maybeSingle();
    if (saved.error) return unavailable();
    if (!saved.data) return reply(409, { ok: false, reason: "conflict" });
    if (status === "approved" && !(await show())) return unavailable();
    return reply(200, { ok: true, status, ...(own !== "none" && { published: isPublished({ ...own.store, status }) }) });
  }
  return reply(422, { ok: false, reason: "invalid_request" });
}
