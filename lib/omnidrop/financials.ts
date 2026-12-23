import type { PlatformConfig } from "@/contexts/platform-config-context";
import {
  decodeItems,
  DEMO_DISTANCE_KM,
  PRODUCTS,
  getOnTimeDeadline,
  type Order,
  type Product,
} from "@/lib/omnidrop/data";

function roundPi(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Distance tiers of the rider fee (Bloque 3B). */
export const RIDER_TIER_1_MAX_KM = 2;
export const RIDER_TIER_2_MAX_KM = 4;

export type RiderFeeConfig = Pick<
  PlatformConfig,
  "riderBaseFeePi" | "riderTier2FeePi" | "riderTier3FeePi" | "riderExtraPerKmPi"
>;

/**
 * Rider fee by trip distance, like real delivery apps:
 * up to 2 km (~20 blocks) the base fee; from 2 to 4 km the middle fee;
 * over 4 km the long fee plus an extra per km past 4 km.
 * Existing orders keep the fee saved with them (riderFeePi / split_rider_pi).
 */
export function calculateRiderFee(distanceKm: number, config: RiderFeeConfig): number {
  const km = Number.isFinite(distanceKm) && distanceKm > 0 ? distanceKm : 0;
  if (km <= RIDER_TIER_1_MAX_KM) return roundPi(config.riderBaseFeePi);
  if (km <= RIDER_TIER_2_MAX_KM) return roundPi(config.riderTier2FeePi);
  return roundPi(config.riderTier3FeePi + config.riderExtraPerKmPi * (km - RIDER_TIER_2_MAX_KM));
}

/**
 * OmniDrop treasury budget (Bloque 3B): the whole commission goes to
 * OmniDrop; these are orientative internal shares set by the Owner. The
 * Owner/founder margin is whatever operations and reserve leave.
 */
export function treasuryBudget(
  config: Pick<PlatformConfig, "treasuryOperationsPercent" | "treasuryReservePercent">,
) {
  const operations = Math.min(100, Math.max(0, config.treasuryOperationsPercent));
  const reserve = Math.min(100 - operations, Math.max(0, config.treasuryReservePercent));
  return { operations, reserve, margin: roundPi(100 - operations - reserve) };
}

export interface OmniTokenRewards {
  customer: number;
  merchant: number;
  rider: number;
  merchantOnTime: boolean;
  riderRecordTime: boolean;
}

export function isOrderDeliveredOnTime(
  order: Order,
  deliveredAt = order.deliveredAt ?? Date.now(),
): boolean {
  if (order.isCourier || !Number.isFinite(order.createdAt)) return false;
  // Same clock the customer sees: the promised time (getOnTimeDeadline in
  // data.ts) instead of the store's fixed "15-25 min" text.
  return (
    order.delayed !== true &&
    deliveredAt >= order.createdAt &&
    deliveredAt <= getOnTimeDeadline(order)
  );
}

export function isRiderRecordTime(order: Order, deliveredAt: number): boolean {
  if (typeof order.claimedAt !== "number" || !Number.isFinite(order.claimedAt)) {
    return false;
  }
  const elapsedMs = deliveredAt - order.claimedAt;
  return elapsedMs >= 0 && elapsedMs <= 45 * 60_000;
}

export function calculateOmniTokenRewards(
  order: Order,
  deliveredAt = order.deliveredAt ?? Date.now(),
): OmniTokenRewards {
  if (order.status !== "delivered") {
    return {
      customer: 0,
      merchant: 0,
      rider: 0,
      merchantOnTime: false,
      riderRecordTime: false,
    };
  }

  const merchantOnTime = isOrderDeliveredOnTime(order, deliveredAt);
  const riderRecordTime = isRiderRecordTime(order, deliveredAt);
  // Founder decision (01/12/2026): Mandados Express is the top customer reward
  // (+10 $OMNI); every store order gives a flat +5 $OMNI.
  return {
    customer: order.mine ? (order.isCourier === true ? 10 : 5) : 0,
    merchant: merchantOnTime ? 8 : 0,
    rider: order.riderId ? 10 + (riderRecordTime ? 5 : 0) : 0,
    merchantOnTime,
    riderRecordTime,
  };
}

export function calculateOrderFinancials(
  order: Order,
  config: Pick<
    PlatformConfig,
    | "platformCommissionPercent"
    | keyof RiderFeeConfig
    | "piExchangeRate"
  >,
  products: readonly Product[] = PRODUCTS,
) {
  const productSubtotal = roundPi(
    decodeItems(order.items, products).reduce(
      (sum, line) => sum + line.price * line.qty,
      0,
    ),
  );
  const distanceKm = order.distanceKm ?? DEMO_DISTANCE_KM;
  const promoDiscountPi = Math.min(
    productSubtotal,
    Math.max(0, order.promoDiscountPi ?? 0),
  );
  const discountedSubtotal = roundPi(productSubtotal - promoDiscountPi);
  const commissionPercent =
    order.platformCommissionPercent ?? config.platformCommissionPercent;
  const splitAdminPi =
    order.split_admin_pi ??
    order.platformCommissionPi ??
    roundPi((discountedSubtotal * commissionPercent) / 100);
  const splitRiderPi =
    order.split_rider_pi ??
    order.riderFeePi ?? calculateRiderFee(distanceKm, config);
  const splitMerchantPi =
    order.split_merchant_pi ?? roundPi(discountedSubtotal - splitAdminPi);
  const totalPi = roundPi(
    Math.max(
      0,
      discountedSubtotal + (order.freeDelivery ? 0 : splitRiderPi),
    ),
  );
  const piExchangeRate =
    order.pi_rate_locked ?? order.piExchangeRate ?? config.piExchangeRate;
  // Bloque 5: free delivery is a platform subsidy, never a "negative
  // commission". splitAdminPi keeps OmniDrop's net (commission − subsidy);
  // commissionGrossPi is the commission on products (always >= 0). Same rule
  // as orderObligations() in pricing.ts (server ledger).
  const deliverySubsidyPi = order.freeDelivery ? splitRiderPi : 0;
  const commissionGrossPi = order.isCourier
    ? 0
    : Math.max(
        0,
        roundPi(
          order.platformCommissionPi ??
            (order.split_admin_pi !== undefined
              ? order.split_admin_pi + deliverySubsidyPi
              : (discountedSubtotal * commissionPercent) / 100),
        ),
      );
  const platformNetPi = roundPi(commissionGrossPi - deliverySubsidyPi);

  return {
    productSubtotal,
    promoDiscountPi,
    distanceKm,
    commissionPercent,
    splitMerchantPi,
    splitRiderPi,
    splitAdminPi,
    platformCommissionPi: splitAdminPi,
    /** OmniDrop commission on products (>= 0). */
    commissionGrossPi,
    /** Rider fee the platform covers on a free-delivery order. */
    deliverySubsidyPi,
    /** OmniDrop net: commission − subsidy (may be negative). */
    platformNetPi,
    /** Gross charge to the customer. */
    customerChargePi: totalPi,
    merchantNetPi: splitMerchantPi,
    riderFeePi: splitRiderPi,
    totalPi,
    piExchangeRate,
    referenceTotal: roundPi(totalPi * piExchangeRate),
  };
}

/**
 * What /admin checks on one order. The charge is the one recorded with the
 * order (priced by the server), never recalculated; differencePi is what its
 * parts do not explain (0 when the accounts close). One Pi payment covers a
 * whole cart, so its amount is compared with every order it paid.
 * Informative: nothing here is settled.
 */
export function reconcileOrder(
  order: Order,
  financials: Pick<
    ReturnType<typeof calculateOrderFinancials>,
    "splitMerchantPi" | "splitRiderPi" | "platformNetPi"
  >,
  orders: readonly Order[],
) {
  const { payment } = order;
  const paid = payment ? orders.filter((item) => item.payment?.paymentId === payment.paymentId) : [];
  return {
    chargePi: order.total,
    differencePi: roundPi(
      order.total - financials.splitMerchantPi - financials.splitRiderPi - financials.platformNetPi,
    ),
    /** Orders of the same cart paid with this Pi payment (this one included). */
    paidOrders: paid.length,
    paymentDifferencePi: payment
      ? roundPi(payment.amountPi - paid.reduce((sum, item) => sum + item.total, 0))
      : 0,
  };
}
