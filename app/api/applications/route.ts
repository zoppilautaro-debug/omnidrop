import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { isMainnetBlocked } from "@/lib/system-config";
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
 * It is only a list of people to contact. No answer here ever writes
 * omnidrop_users: a pre-approved application gives no role, panel, order or
 * payment, and R6 stays as it is. The Testnet pilot keeps its own sign-up
 * (/api/operator-access), under other keys.
 *
 * GET              is it open for me, and my own applications.
 * GET ?review=1    every application; only the Propietario (role admin).
 * POST { action: "submit", module, name, detail, contact, consent: true }
 * POST { action: "review", module, uid, decision: "approve" | "reject" }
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

/** What the person sees of its own application, and the Propietario of each one. */
function publicApplication(record: JsonRecord, review: boolean) {
  return {
    module: record.module,
    status: record.status === "approved" || record.status === "rejected" ? record.status : "pending",
    submittedAt: text(record.submittedAt),
    ...(review && {
      uid: record.uid,
      username: text(record.username) ?? "",
      name: text(record.name) ?? "",
      detail: text(record.detail) ?? "",
      contact: text(record.contact) ?? "",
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
    if (error) return unavailable();
    return reply(200, {
      ok: true,
      applications: (data ?? []).flatMap(({ value }) => (isRecord(value) ? [publicApplication(value, true)] : [])),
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

/** A trimmed text between two lengths, or null. */
function field(value: unknown, min: number, max: number): string | null {
  const clean = typeof value === "string" ? value.trim() : "";
  return clean.length >= min && clean.length <= max ? clean : null;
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
    const name = field(body.name, 2, 100);
    const detail = field(body.detail, 2, 160);
    const contact = field(body.contact, 6, 40);
    if (!name || !detail || !contact || !/^[+\d][\d\s().-]*$/.test(contact) || contact.replace(/\D/g, "").length < 6 || body.consent !== true) {
      return reply(422, { ok: false, reason: "invalid_request" });
    }
    const value = {
      uid: actor.uid, username: actor.username, module, name, detail, contact,
      status: "pending", submittedAt: now, consentAt: now,
    };
    // One per account and module: the key is unique, so two taps give one.
    const { error } = await client
      .from(TABLE)
      .insert({ key: keyOf(module, actor.uid), value, updated_at: now, updated_by: actor.label });
    if (error?.code === "23505") return reply(409, { ok: false, reason: "already_registered" });
    if (error) return unavailable();
    return reply(201, { ok: true, application: publicApplication(value, false) });
  }

  if (body.action === "review") {
    if (actor.role !== "admin") return reply(403, { ok: false, reason: "role_forbidden" });
    const uid = text(body.uid);
    if (!uid || !ID_PATTERN.test(uid) || (body.decision !== "approve" && body.decision !== "reject")) {
      return reply(422, { ok: false, reason: "invalid_request" });
    }
    const key = keyOf(module, uid);
    const found = await client.from(TABLE).select("value,updated_at").eq("key", key).maybeSingle();
    if (found.error) return unavailable();
    if (!found.data || !isRecord(found.data.value)) return reply(404, { ok: false, reason: "request_not_found" });
    const status = body.decision === "approve" ? "approved" : "rejected";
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
    return saved.data ? reply(200, { ok: true, status }) : reply(409, { ok: false, reason: "conflict" });
  }
  return reply(422, { ok: false, reason: "invalid_request" });
}
