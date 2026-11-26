import type { PlatformConfig } from "@/contexts/platform-config-context";
import {
  decodeItems,
  DEMO_DISTANCE_KM,
  PRODUCTS,
  getStore,
  type Order,
  type Product,
} from "@/lib/omnidrop/data";

function roundPi(value: number): number {
  return Math.round(value * 100) / 100;
}

export function calculateRiderFee(
  distanceKm: number,
  config: Pick<PlatformConfig, "riderBaseFeePi" | "riderBonusPerKmPi">,
): number {
  return roundPi(config.riderBaseFeePi + config.riderBonusPerKmPi * distanceKm);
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
  const eta = getStore(order.storeId)?.eta.match(/\d+/g);
  const etaLimitMinutes = eta?.length ? Number(eta[eta.length - 1]) : NaN;
  const elapsedMs = deliveredAt - order.createdAt;

  return (
    order.delayed !== true &&
    Number.isFinite(etaLimitMinutes) &&
    etaLimitMinutes > 0 &&
    elapsedMs >= 0 &&
    elapsedMs <= etaLimitMinutes * 60_000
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
  const customerUsedPromotion =
    (order.promoDiscountPi ?? 0) > 0 || order.freeDelivery === true;

  return {
    customer: order.mine
      ? 5 + (customerUsedPromotion || order.total > 15 ? 10 : 0)
      : 0,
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
    | "riderBaseFeePi"
    | "riderBonusPerKmPi"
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

  return {
    productSubtotal,
    promoDiscountPi,
    distanceKm,
    commissionPercent,
    splitMerchantPi,
    splitRiderPi,
    splitAdminPi,
    platformCommissionPi: splitAdminPi,
    merchantNetPi: splitMerchantPi,
    riderFeePi: splitRiderPi,
    totalPi,
    piExchangeRate,
    referenceTotal: roundPi(totalPi * piExchangeRate),
  };
}
