import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { isTestnetEnv } from "@/lib/system-config";
import { DEMO_RIDERS, getStore } from "@/lib/omnidrop/data";
import {
  ID_PATTERN,
  USERS_TABLE,
  isRecord,
  overMemoryLimit,
  rateLimitedReply,
  readBody,
  readPiUser,
  reply,
  resolveActor,
  text,
  type Actor,
  type AdminClient,
  type JsonRecord,
} from "@/app/api/orders/shared";

/**
 * /api/admin/operator-requests — Merchant and Rider sign-ups of the Testnet
 * pilot, as /api/operator-access stores them.
 *
 * GET   every request (never its salt or hash) and who is already linked to
 *       each store or rider.
 * POST  { module, uid, decision: "approve" | "reject", actorId }
 *       approve: the request becomes "approved" with that actorId, and the
 *       account gets the role and actor_id in omnidrop_users (the login asks
 *       for both). A rejected request can still be approved: the applicant
 *       cannot send another one.
 *       reject: a pending request becomes "rejected"; the account is untouched.
 *
 * Only the Propietario (role admin, read fresh from the database on every
 * call) on Pi Testnet: assigning a role is never open to a moderator,
 * support or the demo key, and Mainnet stays blocked (R6).
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TABLE = "omnidrop_shared_state";
const PREFIX = "operator_request:";
/** Newest first. The pilot has a handful of stores and riders. */
const LIST_LIMIT = 500;

type OperatorModule = "merchant" | "rider";
type StoredRequest = JsonRecord & { module: OperatorModule; uid: string };

const isModule = (value: unknown): value is OperatorModule => value === "merchant" || value === "rider";
const unavailable = (table: string) => reply(503, { ok: false, reason: "requests_unavailable", table });
const refused = (reason: string, detail = {}) => reply(409, { ok: false, reason, ...detail });

/** Same check as the operator login: a store or rider that exists in the app. */
function targetExists(module: OperatorModule, id: string): boolean {
  return module === "merchant" ? getStore(id) !== undefined : DEMO_RIDERS.some((rider) => rider.id === id);
}

async function openAsOwner(
  request: Request,
): Promise<{ client: AdminClient; actor: Extract<Actor, { kind: "pi" }> } | { response: Response }> {
  if (!isTestnetEnv()) return { response: reply(403, { ok: false, reason: "testnet_only" }) };
  const client = getSupabaseAdminClient();
  if (!client) return { response: reply(503, { ok: false, reason: "supabase_not_configured" }) };
  const auth = await resolveActor(request, client);
  if ("response" in auth) return auth;
  if (auth.actor.kind !== "pi" || auth.actor.role !== "admin") {
    return { response: reply(403, { ok: false, reason: "role_forbidden" }) };
  }
  return { client, actor: auth.actor };
}

/** The stored request, only when it belongs to its key. */
function readRequest(key: unknown, value: unknown): StoredRequest | null {
  if (!isRecord(value) || !isModule(value.module) || typeof value.uid !== "string") return null;
  return key === `${PREFIX}${value.module}:${value.uid}` ? (value as StoredRequest) : null;
}

/** The only fields that leave the server: the salt and the hash never do. */
function publicRequest(record: StoredRequest) {
  return {
    module: record.module,
    uid: record.uid,
    username: text(record.username) ?? "",
    level: record.level === "employee" ? "employee" : "owner",
    name: text(record.name) ?? "",
    detail: text(record.detail) ?? "",
    status: record.status === "approved" || record.status === "rejected" ? record.status : "pending",
    submittedAt: text(record.submittedAt),
    actorId: text(record.actorId),
    reviewedAt: text(record.reviewedAt),
    reviewedBy: text(record.reviewedBy),
  };
}

export async function GET(request: Request) {
  const opened = await openAsOwner(request);
  if ("response" in opened) return opened.response;
  const { client } = opened;

  const stored = await client
    .from(TABLE)
    .select("key,value")
    .like("key", `${PREFIX}%`)
    .order("updated_at", { ascending: false })
    .limit(LIST_LIMIT);
  if (stored.error) return unavailable(TABLE);
  const linked = await client
    .from(USERS_TABLE)
    .select("pi_uid,username,role,actor_id")
    .in("role", ["merchant", "rider"])
    .eq("verification_status", "pi_verified")
    .not("actor_id", "is", null)
    .limit(LIST_LIMIT);
  if (linked.error) return unavailable(USERS_TABLE);

  return reply(200, {
    ok: true,
    requests: (stored.data ?? []).flatMap((row) => {
      const record = readRequest(row.key, row.value);
      return record ? [publicRequest(record)] : [];
    }),
    links: (linked.data ?? []).map((user) => ({
      module: user.role,
      actorId: user.actor_id,
      uid: user.pi_uid,
      username: user.username,
    })),
  });
}

export async function POST(request: Request) {
  const opened = await openAsOwner(request);
  if ("response" in opened) return opened.response;
  const { client, actor } = opened;
  if (overMemoryLimit(`operator-review:${actor.uid}`, 30, 60_000)) return rateLimitedReply(60);

  const body = await readBody(request);
  const module = body?.module;
  const uid = text(body?.uid);
  const decision = body?.decision;
  if (!isModule(module) || !uid || !ID_PATTERN.test(uid) || (decision !== "approve" && decision !== "reject")) {
    return reply(422, { ok: false, reason: "invalid_request" });
  }

  const key = `${PREFIX}${module}:${uid}`;
  const found = await client.from(TABLE).select("value,updated_at").eq("key", key).maybeSingle();
  if (found.error) return unavailable(TABLE);
  const record = readRequest(key, found.data?.value);
  if (!found.data || !record) return reply(404, { ok: false, reason: "request_not_found" });

  /** Compare-and-set: two reviews at the same moment never overwrite each other. */
  const save = (value: JsonRecord, from: string) =>
    client
      .from(TABLE)
      .update({ value, updated_at: new Date().toISOString(), updated_by: actor.label })
      .eq("key", key)
      .eq("updated_at", from)
      .select("updated_at")
      .maybeSingle();
  const status = publicRequest(record).status;
  const review = { reviewedAt: new Date().toISOString(), reviewedBy: actor.username };

  if (decision === "reject") {
    if (status !== "pending") return refused("already_reviewed", { status });
    const saved = await save({ ...record, ...review, status: "rejected" }, found.data.updated_at);
    if (saved.error) return unavailable(TABLE);
    return saved.data ? reply(200, { ok: true, status: "rejected" }) : refused("conflict");
  }

  const actorId = text(body?.actorId);
  if (!actorId || !targetExists(module, actorId)) return reply(422, { ok: false, reason: "invalid_actor" });
  // Approving again with the same store or rider only completes a link that was left halfway.
  if (status === "approved" && text(record.actorId) !== actorId) return refused("already_reviewed", { status });

  const { user, failed } = await readPiUser(client, uid);
  if (failed) return unavailable(USERS_TABLE);
  if (!user) return refused("user_not_found");
  if (user.verification_status === "suspended") return refused("user_suspended");
  // One Pi account has one role: never demote the team nor move an operator to another role or store.
  if (user.role !== "customer" && user.role !== module) return refused("role_conflict", { role: user.role });
  if (user.role === module && user.actor_id && user.actor_id !== actorId) return refused("already_linked");
  if (module === "rider") {
    // Two accounts on one rider would share its orders and GPS. A store may have an owner and employees.
    const others = await client
      .from(USERS_TABLE)
      .select("pi_uid")
      .eq("role", "rider")
      .eq("actor_id", actorId)
      .neq("pi_uid", uid)
      .limit(1);
    if (others.error) return unavailable(USERS_TABLE);
    if ((others.data ?? []).length > 0) return refused("rider_taken");
  }

  // The request first: an approved request without its role opens nothing,
  // while a role without the approval would already pass the orders API.
  const saved = await save({ ...record, ...review, status: "approved", actorId }, found.data.updated_at);
  if (saved.error) return unavailable(TABLE);
  if (!saved.data) return refused("conflict");
  const linked = await client
    .from(USERS_TABLE)
    .update({ role: module, actor_id: actorId })
    .eq("pi_uid", uid)
    .eq("role", user.role)
    .eq("verification_status", "pi_verified")
    .select("pi_uid")
    .maybeSingle();
  if (linked.error || !linked.data) {
    // Back to how it was. If this fails too, the list shows it approved without access and it can be approved again.
    await save(record, saved.data.updated_at);
    return unavailable(USERS_TABLE);
  }
  return reply(200, { ok: true, status: "approved", actorId });
}
