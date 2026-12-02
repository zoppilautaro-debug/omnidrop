import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { LEDGER_TABLE } from "@/lib/omnidrop/ledger-server";
import { isStaff, reply, resolveActor, text } from "@/app/api/orders/shared";

/**
 * GET /api/ledger?since=<ISO> — ledger movements (Bloque 5).
 *
 * - demo sync key: every movement (scope "all"); each device decides which
 *   are its own (its orders, its stores and riders), as in the ?sync= test.
 * - Pi session: a customer gets its own movements, a merchant those of its
 *   store and a rider its own (scope "own"); admin, moderator and support
 *   read all (scope "all").
 * `since` returns movements from that time on (ids are idempotent, so the
 * device can safely receive one again).
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const LIMIT = 500;
const COLUMNS = "id,actor_uid,actor_role,currency,amount,reason,order_id,created_at";

interface LedgerRow {
  id: string;
  actor_uid: string | null;
  actor_role: string;
  currency: string;
  amount: number | string;
  reason: string;
  order_id: string | null;
  created_at: string;
}

export async function GET(request: Request) {
  const client = getSupabaseAdminClient();
  if (!client) return reply(503, { ok: false, reason: "supabase_not_configured" });
  const auth = await resolveActor(request, client);
  if ("response" in auth) return auth.response;
  const { actor } = auth;

  let scope: "all" | "own" = "all";
  let query = client.from(LEDGER_TABLE).select(COLUMNS);
  if (actor.kind === "pi" && !isStaff(actor)) {
    scope = "own";
    if (actor.role === "customer") {
      query = query.eq("actor_role", "customer").eq("actor_uid", actor.uid);
    } else if ((actor.role === "merchant" || actor.role === "rider") && actor.actorId) {
      query = query.eq("actor_role", actor.role).eq("actor_uid", actor.actorId);
    } else {
      return reply(403, { ok: false, reason: "role_not_linked" });
    }
  }
  const since = text(new URL(request.url).searchParams.get("since"));
  if (since && Number.isFinite(Date.parse(since))) query = query.gte("created_at", new Date(since).toISOString());

  const { data, error } = await query.order("created_at", { ascending: false }).limit(LIMIT);
  if (error) return reply(503, { ok: false, reason: "ledger_unavailable", table: LEDGER_TABLE });
  const entries = (data as LedgerRow[])
    .reverse()
    .map((row) => ({
      id: row.id,
      actorUid: row.actor_uid,
      actorRole: row.actor_role,
      currency: row.currency,
      amount: Number(row.amount),
      reason: row.reason,
      orderId: row.order_id,
      createdAt: row.created_at,
    }));
  return reply(200, { ok: true, scope, entries });
}
