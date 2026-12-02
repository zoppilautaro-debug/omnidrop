import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { isTestnetEnv } from "@/lib/system-config";
import { piApiKeyConfigured } from "@/lib/omnidrop/pi-platform-server";
import {
  isRecord,
  readSecrets,
  reply,
  resolveActor,
  type Actor,
  type AdminClient,
  type CustodySecrets,
  type JsonRecord,
} from "@/app/api/orders/shared";
import { PAYMENTS_TABLE, isManager } from "@/app/api/orders/order-rules";

/**
 * Bloque 6B: shared pieces of /api/pi/approve and /api/pi/complete.
 * One row per Pi payment in omnidrop_payments (server only, RLS deny-all).
 * Real payments run only on the Pi Testnet deploy (pi_mainnet stays
 * blocked; demo_local keeps the simulated balance).
 */

export const PAYMENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
export const TXID_PATTERN = /^[A-Za-z0-9_-]{1,256}$/;
/** One order per store of the cart. */
export const MAX_PAID_ORDERS = 10;
const PAYMENT_COLUMNS = "payment_id,customer_uid,quote_id,amount_pi,order_ids,drafts,status,txid,network,order_status";

export type PiActor = Extract<Actor, { kind: "pi" }>;

/** An order as the server priced it at approval, with its custody codes. */
export interface PaymentDraft {
  order: JsonRecord;
  secrets: CustodySecrets;
}

export interface PaymentRow {
  payment_id: string;
  customer_uid: string;
  quote_id: string;
  amount_pi: number;
  order_ids: string[];
  /** Kept until /api/pi/complete creates the orders; then cleared. */
  drafts: PaymentDraft[] | null;
  status: "approved" | "completed" | "cancelled";
  txid: string | null;
  network: string | null;
  order_status: "pending" | "created" | "missing";
}

/**
 * Both payment routes need: the Testnet deploy, the server Pi API key,
 * Supabase, and a verified Pi session that may buy (customer, or
 * admin/moderator as in POST /api/orders). Never the demo sync key.
 */
export async function openPaymentRequest(
  request: Request,
): Promise<{ client: AdminClient; actor: PiActor } | { response: Response }> {
  if (!isTestnetEnv()) return { response: reply(403, { ok: false, reason: "payments_disabled" }) };
  if (!piApiKeyConfigured()) return { response: reply(503, { ok: false, reason: "pi_api_key_missing" }) };
  const client = getSupabaseAdminClient();
  if (!client) return { response: reply(503, { ok: false, reason: "supabase_not_configured" }) };
  const auth = await resolveActor(request, client);
  if ("response" in auth) return { response: auth.response };
  const { actor } = auth;
  if (actor.kind !== "pi") return { response: reply(403, { ok: false, reason: "pi_session_required" }) };
  if (actor.role !== "customer" && !isManager(actor)) {
    return { response: reply(403, { ok: false, reason: "role_forbidden" }) };
  }
  return { client, actor };
}

/** The recorded payment (failed: the table could not be read). */
export async function readPaymentRow(
  client: AdminClient,
  paymentId: string,
): Promise<{ row: PaymentRow | null; failed: boolean }> {
  const { data, error } = await client
    .from(PAYMENTS_TABLE)
    .select(PAYMENT_COLUMNS)
    .eq("payment_id", paymentId)
    .maybeSingle();
  if (error) return { row: null, failed: true };
  if (!isRecord(data)) return { row: null, failed: false };
  const drafts = Array.isArray(data.drafts)
    ? data.drafts.filter(isRecord).map((draft) => ({
        order: isRecord(draft.order) ? draft.order : {},
        secrets: readSecrets(draft.secrets) ?? {},
      }))
    : null;
  return {
    row: {
      payment_id: String(data.payment_id),
      customer_uid: String(data.customer_uid),
      quote_id: String(data.quote_id),
      amount_pi: Number(data.amount_pi),
      order_ids: Array.isArray(data.order_ids)
        ? data.order_ids.filter((id): id is string => typeof id === "string")
        : [],
      drafts,
      status: data.status === "completed" || data.status === "cancelled" ? data.status : "approved",
      txid: typeof data.txid === "string" ? data.txid : null,
      network: typeof data.network === "string" ? data.network : null,
      order_status: data.order_status === "created" || data.order_status === "missing" ? data.order_status : "pending",
    },
    failed: false,
  };
}

/** OmniDrop totals have 2 decimals; Pi amounts are numbers: compare with a tolerance. */
export function sameAmount(a: number, b: number): boolean {
  return Math.abs(a - b) < 0.000001;
}
