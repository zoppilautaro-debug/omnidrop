import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { isTestnetEnv } from "@/lib/system-config";
import { CLAIMABLE_STATUSES, DEMO_RIDERS, getStore } from "@/lib/omnidrop/data";
import { STORE_LIMITS, cleanText, isOwnStoreId, isPublished, sameName, type OwnStoreStatus } from "@/lib/omnidrop/own-stores";
import { answered, changeOwnStore, ensureOwnStore, isOwnSignup, readStoresForReview } from "@/lib/omnidrop/own-stores-server";
import { signupContact } from "@/lib/omnidrop/signup";
import {
  ID_PATTERN,
  ROW_COLUMNS,
  USERS_TABLE,
  isMissingColumn,
  isRecord,
  overMemoryLimit,
  rateLimitedReply,
  readBody,
  readPiUser,
  reply,
  resolveActor,
  text,
  toColumns,
  type Actor,
  type AdminClient,
  type JsonRecord,
  type OrderRow,
} from "@/app/api/orders/shared";

/**
 * /api/admin/operator-requests — Merchant and Rider sign-ups of the Testnet
 * pilot, as /api/operator-access stores them.
 *
 * GET   every request (never its salt or hash), with all that the merchant
 *       loaded of its own store, and who is already linked to each store or rider.
 * POST  { module, uid, decision: "approve" | "reject" | "draft" | "revoke", actorId, name, note }
 *       approve: the request becomes "approved" with that actorId, and the
 *       account gets the role and actor_id in omnidrop_users (the login asks
 *       for both). A rejected or revoked request can still be approved: the
 *       applicant cannot send another one.
 *       reject: a pending request becomes "rejected"; the account is untouched.
 *       revoke: an account with access goes back to customer and its request
 *       becomes "revoked". Every API reads the role on each call, so its
 *       orders and GPS close at once. A rider's phone is unlinked too, and its
 *       orders not picked up yet are free again for the others.
 *       A merchant that signed up its own store is approved with that store, never
 *       with `actorId`: the customers start to see it. `name` is the one the team read:
 *       if its merchant changed it meanwhile, it is looked at again. "draft" gives it back to
 *       be corrected, and `note` says why; rejecting and revoking take it out of sight.
 *
 * Only the Propietario (role admin, read fresh from the database on every
 * call) on Pi Testnet: assigning a role is never open to a moderator,
 * support or the demo key, and Mainnet stays blocked (R6).
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TABLE = "omnidrop_shared_state";
const ORDERS_TABLE = "omnidrop_orders";
const PREFIX = "operator_request:";
/** Newest first. The pilot has a handful of stores and up to RIDER_SLOTS riders. */
const LIST_LIMIT = 500;

const DECISIONS: readonly unknown[] = ["approve", "reject", "draft", "revoke"];
const REVIEWED: readonly unknown[] = ["approved", "rejected", "revoked", "draft"];

type OperatorModule = "merchant" | "rider";
type StoredRequest = JsonRecord & { module: OperatorModule; uid: string };

const isModule = (value: unknown): value is OperatorModule => value === "merchant" || value === "rider";
const unavailable = (table: string) => reply(503, { ok: false, reason: "requests_unavailable", table });
const refused = (reason: string, detail = {}) => reply(409, { ok: false, reason, ...detail });

/** Same check as the operator login: a store or rider that exists. An employee may work in an own store. */
async function targetExists(client: AdminClient, module: OperatorModule, id: string): Promise<boolean> {
  if (module === "rider") return DEMO_RIDERS.some((rider) => rider.id === id);
  if (!isOwnStoreId(id)) return getStore(id) !== undefined;
  return typeof (await changeOwnStore(client, "", id, () => null)) !== "string";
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
    ...signupContact(record),
    status: REVIEWED.includes(record.status) ? record.status : "pending",
    submittedAt: text(record.submittedAt),
    actorId: text(record.actorId),
    reviewedAt: text(record.reviewedAt),
    reviewedBy: text(record.reviewedBy),
  };
}

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/**
 * What a rider takes with it when it loses access: nothing it has not picked
 * up. Those orders are free again, as when a rider releases one (store.tsx,
 * "release"). False if one could not be freed.
 */
async function freeOrders(client: AdminClient, riderId: string, label: string): Promise<boolean> {
  const reason = "Acceso del rider revocado por el Propietario";
  // Read again after writing: an order that changed at the same moment goes in the next turn.
  for (let turn = 0; turn < 3; turn += 1) {
    const { data, error } = await client
      .from(ORDERS_TABLE)
      .select(ROW_COLUMNS)
      .eq("claimed_by_rider_id", riderId)
      .in("status", CLAIMABLE_STATUSES)
      .eq("picked_up", false)
      .not("payload", "is", null);
    if (error) return false;
    if (data.length === 0) return true;
    for (const { id, payload, updated_at } of data as OrderRow[]) {
      const { riderId: _rider, claimedByRiderId: _holder, claimedAt, ...order } = payload ?? {};
      const now = Date.now();
      const { id: _id, created_at: _createdAt, ...columns } = toColumns(
        {
          ...order,
          claimed: false,
          riderPriorityPassApplied: false,
          previousRiderAssignments: [
            ...listOf(order.previousRiderAssignments),
            { riderId, ...(claimedAt !== undefined && { claimedAt }), releasedAt: now, reason },
          ],
          events: [
            ...listOf(order.events),
            { status: "reassigned", actor: "admin_owner", timestamp: new Date(now).toISOString(), note: reason },
          ],
        },
        label,
      );
      await client.from(ORDERS_TABLE).update(columns).eq("id", id).eq("updated_at", updated_at);
    }
  }
  return false;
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
  const storeOf = await readStoresForReview(client);
  if (!storeOf) return unavailable(TABLE);

  return reply(200, {
    ok: true,
    requests: (stored.data ?? []).flatMap((row) => {
      const record = readRequest(row.key, row.value);
      if (!record) return [];
      const own = isOwnSignup(record);
      const store = own ? storeOf(record) : null;
      return [{ ...publicRequest(record), own, store, ...(store && { status: store.status }) }];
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
  const note = cleanText(body?.note, 0, STORE_LIMITS.note);
  if (!isModule(module) || !uid || !ID_PATTERN.test(uid) || !DECISIONS.includes(decision) || note === null) {
    return reply(422, { ok: false, reason: "invalid_request" });
  }

  const key = `${PREFIX}${module}:${uid}`;
  const found = await client.from(TABLE).select("value,updated_at").eq("key", key).maybeSingle();
  if (found.error) return unavailable(TABLE);
  let record = readRequest(key, found.data?.value);
  let savedAt = String(found.data?.updated_at);
  // A merchant with its own store is reviewed by that store: what the customers see is what counts.
  const own = isOwnSignup(record) ? await ensureOwnStore(client, actor.label, uid) : "none";
  if (own === "unavailable") return unavailable(TABLE);
  const store = own === "none" ? null : own;
  if (store) {
    record = readRequest(key, store.record);
    savedAt = store.updatedAt;
  }

  const status = store ? store.store.status : record && publicRequest(record).status;
  const notFound = () => reply(404, { ok: false, reason: "request_not_found" });
  const review = { reviewedAt: new Date().toISOString(), reviewedBy: actor.username };

  /** Compare-and-set: two reviews at the same moment never overwrite each other. */
  const save = (value: JsonRecord, from: string) =>
    client
      .from(TABLE)
      .update({ value, updated_at: new Date().toISOString(), updated_by: actor.label })
      .eq("key", key)
      .eq("updated_at", from)
      .select("updated_at")
      .maybeSingle();

  /** The answer, on the own store: closing it goes before anything else and publishing it, last. */
  const show = async (next: OwnStoreStatus) =>
    !store ||
    typeof (await changeOwnStore(client, actor.label, store.id, (before) => before && answered(before, next, note))) !== "string";

  /** Takes this role away from the account, never another one. False if it could not be written. */
  const unlink = async () => {
    const write = (values: JsonRecord) => client.from(USERS_TABLE).update(values).eq("pi_uid", uid).eq("role", module);
    const role = { role: "customer", actor_id: null };
    let { error } = await write(module === "rider" ? { ...role, rider_device_id: null, rider_shift: null } : role);
    // The phone's columns may not exist yet (Bloque 7C SQL): the role alone already closes everything.
    if (isMissingColumn(error?.code)) ({ error } = await write(role));
    return !error;
  };

  if (decision === "revoke") {
    const { user, failed } = await readPiUser(client, uid);
    if (failed) return unavailable(USERS_TABLE);
    const linked = user?.role === module;
    if (!linked && status !== "approved") return record ? refused("already_reviewed", { status }) : notFound();
    const actorId = store?.id ?? ((linked && user?.actor_id) || text(record?.actorId));
    if (!(await show("revoked"))) return unavailable(TABLE);
    // The account first: if something fails after this, its access is already closed and it can be revoked again.
    if (!(await unlink())) return unavailable(USERS_TABLE);
    if (module === "rider" && actorId && !(await freeOrders(client, actorId, actor.label))) {
      return unavailable(ORDERS_TABLE);
    }
    // An account linked by hand in the database, without a sign-up, has nothing else to change.
    if (record) {
      const saved = await save({ ...record, ...review, status: "revoked", actorId }, savedAt);
      if (saved.error) return unavailable(TABLE);
      if (!saved.data) return refused("conflict");
      // Once more, in case an approval finishing at this moment gave the role back.
      if (!(await unlink())) return unavailable(USERS_TABLE);
    }
    return reply(200, { ok: true, status: "revoked" });
  }
  if (!record || !found.data) return notFound();

  if (decision === "reject" || decision === "draft") {
    if (decision === "draft" && !store) return reply(422, { ok: false, reason: "invalid_request" });
    if (status !== "pending" && !(store && status === "draft")) return refused("already_reviewed", { status });
    const next = decision === "draft" ? "draft" : "rejected";
    if (!(await show(next))) return unavailable(TABLE);
    if (store && next === "rejected") {
      // It was approved once and went back to review with another name: it does not operate it any more.
      const { user, failed } = await readPiUser(client, uid);
      if (failed || (user?.actor_id === store.id && !(await unlink()))) return unavailable(USERS_TABLE);
    }
    const saved = await save({ ...record, ...review, status: next }, savedAt);
    if (saved.error) return unavailable(TABLE);
    return saved.data ? reply(200, { ok: true, status: next }) : refused("conflict");
  }

  if (store && typeof body?.name === "string" && !sameName(body.name, store.store.name)) return refused("conflict");
  const actorId = store ? store.id : text(body?.actorId);
  if (!actorId || (!store && !(await targetExists(client, module, actorId)))) {
    return reply(422, { ok: false, reason: "invalid_actor" });
  }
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
    // A rider keeps its slot, also after a revocation: its orders, earnings and
    // customers hang from the slot, and another account would inherit them.
    // (A store is not a person: it may have an owner and employees.)
    if (status === "revoked" && text(record.actorId) && text(record.actorId) !== actorId) {
      return refused("already_linked");
    }
    const others = await client
      .from(USERS_TABLE)
      .select("pi_uid")
      .eq("role", "rider")
      .eq("actor_id", actorId)
      .neq("pi_uid", uid)
      .limit(1);
    if (others.error) return unavailable(USERS_TABLE);
    const before = await client
      .from(TABLE)
      .select("key")
      .like("key", `${PREFIX}rider:%`)
      .eq("value->>actorId", actorId)
      .neq("key", key)
      .limit(1);
    if (before.error) return unavailable(TABLE);
    if ((others.data ?? []).length > 0 || (before.data ?? []).length > 0) return refused("rider_taken");
  }

  // The request first: an approved request without its role opens nothing,
  // while a role without the approval would already pass the orders API.
  const saved = await save({ ...record, ...review, status: "approved", actorId }, savedAt);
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
  // A revocation at this same moment wins: never a role without its approval.
  const now = await client.from(TABLE).select("value").eq("key", key).maybeSingle();
  const still = readRequest(key, now.data?.value);
  if (still?.status !== "approved" || text(still.actorId) !== actorId) {
    await unlink();
    return now.error ? unavailable(TABLE) : refused("conflict");
  }
  if (!(await show("approved"))) return unavailable(TABLE);
  // Approved without its door on the map: it appears by itself as soon as its merchant marks it.
  return reply(200, { ok: true, status: "approved", actorId, ...(store && { published: isPublished({ ...store.store, status: "approved" }) }) });
}
