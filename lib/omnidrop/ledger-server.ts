import type { getSupabaseAdminClient } from "@/lib/supabase/server";
import type { Order } from "@/lib/omnidrop/data";
import { calculateOmniTokenRewards } from "@/lib/omnidrop/financials";
import { orderObligations, roundPi } from "@/lib/omnidrop/pricing";

/**
 * Idempotent ledger on the server (Bloque 5). Every effect has a
 * deterministic id (refund:<order>, omni_delivery_rider:<order>, …) and is
 * inserted with ON CONFLICT DO NOTHING: retries, two devices or two requests
 * at the same moment never duplicate a refund or a $OMNI credit.
 * PI_OBLIGATION rows are informative (what is owed): not a settlement.
 * Server only.
 */

type AdminClient = NonNullable<ReturnType<typeof getSupabaseAdminClient>>;

export const LEDGER_TABLE = "omnidrop_ledger";

export type LedgerRole = "customer" | "merchant" | "rider" | "platform";
export type LedgerCurrency = "TEST_PI" | "OMNI" | "PI_OBLIGATION";

export interface LedgerEntry {
  id: string;
  actor_uid: string | null;
  actor_role: LedgerRole;
  currency: LedgerCurrency;
  /** > 0 credit, < 0 debit. */
  amount: number;
  reason: string;
  order_id: string | null;
  metadata?: Record<string, unknown>;
}

/** Inserts the entries once; an id already recorded is left untouched. */
export async function recordLedgerEntries(client: AdminClient, entries: readonly LedgerEntry[]): Promise<boolean> {
  const rows = entries
    .filter((entry) => Number.isFinite(entry.amount) && entry.amount !== 0)
    .map((entry) => ({ ...entry, amount: roundPi(entry.amount), metadata: entry.metadata ?? {} }));
  if (rows.length === 0) return true;
  const { error } = await client.from(LEDGER_TABLE).upsert(rows, { onConflict: "id", ignoreDuplicates: true });
  if (error) {
    console.error(`Ledger not recorded (${error.code ?? "error"}): ${rows.map((row) => row.id).join(", ")}`);
    return false;
  }
  return true;
}

/** Customer of an order: its Pi uid, or its name in the demo test. */
function customerOf(order: Record<string, unknown>, customerUid: string | null | undefined): string {
  return customerUid || `customer:${typeof order.customer === "string" ? order.customer : "unknown"}`;
}

/** Refund of an order cancelled before pickup (the amount the customer paid). */
export function refundLedgerEntry(
  order: Record<string, unknown>,
  customerUid: string | null | undefined,
  recordedBy: string,
): LedgerEntry | null {
  const id = typeof order.id === "string" ? order.id : null;
  const total = typeof order.total === "number" && Number.isFinite(order.total) ? order.total : 0;
  if (!id || total <= 0) return null;
  return {
    id: `refund:${id}`,
    actor_uid: customerOf(order, customerUid),
    actor_role: "customer",
    currency: "TEST_PI",
    amount: total,
    reason: "Refund: order cancelled before pickup",
    order_id: id,
    metadata: { recordedBy },
  };
}

/**
 * Effects of a delivered order: what is owed to the store, the rider (with its
 * bonus) and OmniDrop (net of that bonus and of any free-delivery subsidy), and
 * the $OMNI credits with the rules the app already uses (calculateOmniTokenRewards).
 * Without a Pi payment nobody is owed Pi: a mandado uses the simulated balance,
 * so it only leaves its $OMNI.
 */
export function deliveryLedgerEntries(
  order: Record<string, unknown>,
  customerUid: string | null | undefined,
  deliveredAt: number,
  recordedBy: string,
): LedgerEntry[] {
  const id = typeof order.id === "string" ? order.id : null;
  if (!id) return [];
  const storeId = typeof order.storeId === "string" ? order.storeId : null;
  const riderId = typeof order.riderId === "string" ? order.riderId : null;
  const courier = order.isCourier === true;
  const money = orderObligations(order);
  // The customer always exists on the server ("mine" only means "this device").
  const omni = calculateOmniTokenRewards({ ...(order as unknown as Order), mine: true }, deliveredAt);
  const metadata = { recordedBy, deliveredAt: new Date(deliveredAt).toISOString() };
  const entries: LedgerEntry[] = [];

  if (!courier && storeId) {
    entries.push({
      id: `obligation_merchant:${id}`,
      actor_uid: storeId,
      actor_role: "merchant",
      currency: "PI_OBLIGATION",
      amount: money.merchantPi,
      reason: "Owed to the store for a delivered order",
      order_id: id,
      metadata,
    });
  }
  if (riderId) {
    entries.push({
      id: `obligation_rider:${id}`,
      actor_uid: riderId,
      actor_role: "rider",
      currency: "PI_OBLIGATION",
      amount: money.riderPi,
      reason: "Owed to the rider for a delivered order",
      order_id: id,
      metadata: { ...metadata, bonusPi: money.bonusPi },
    });
  }
  entries.push({
    id: `obligation_platform:${id}`,
    actor_uid: "omnidrop",
    actor_role: "platform",
    currency: "PI_OBLIGATION",
    amount: money.netPlatformPi,
    reason: money.subsidyPi + money.bonusPi > 0 ? "OmniDrop net: commission minus free delivery and rider bonus" : "OmniDrop commission",
    order_id: id,
    metadata: {
      ...metadata, commissionPi: money.commissionPi, subsidyPi: money.subsidyPi, bonusPi: money.bonusPi, chargePi: money.chargePi,
    },
  });

  entries.push({
    id: `omni_delivery_customer:${id}`,
    actor_uid: customerOf(order, customerUid),
    actor_role: "customer",
    currency: "OMNI",
    amount: omni.customer,
    reason: "Completed order reward",
    order_id: id,
    metadata,
  });
  if (storeId && !courier) {
    entries.push({
      id: `omni_delivery_merchant:${id}`,
      actor_uid: storeId,
      actor_role: "merchant",
      currency: "OMNI",
      amount: omni.merchant,
      reason: "On-time delivery reward",
      order_id: id,
      metadata,
    });
  }
  if (riderId) {
    entries.push({
      id: `omni_delivery_rider:${id}`,
      actor_uid: riderId,
      actor_role: "rider",
      currency: "OMNI",
      amount: omni.rider,
      reason: omni.riderRecordTime ? "Delivery and record-time reward" : "Completed delivery reward",
      order_id: id,
      metadata,
    });
  }
  return order.payment ? entries : entries.filter((entry) => entry.currency !== "PI_OBLIGATION");
}
