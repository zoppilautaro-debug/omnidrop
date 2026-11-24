import type { PlatformConfig } from "@/contexts/platform-config-context";
import {
  decodeItems,
  DEMO_DISTANCE_KM,
  PRODUCTS,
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
  const commissionPercent =
    order.platformCommissionPercent ?? config.platformCommissionPercent;
  const splitAdminPi =
    order.split_admin_pi ??
    order.platformCommissionPi ??
    roundPi((productSubtotal * commissionPercent) / 100);
  const splitRiderPi =
    order.split_rider_pi ??
    order.riderFeePi ?? calculateRiderFee(distanceKm, config);
  const splitMerchantPi =
    order.split_merchant_pi ?? roundPi(productSubtotal - splitAdminPi);
  const totalPi = roundPi(productSubtotal + splitRiderPi);
  const piExchangeRate =
    order.pi_rate_locked ?? order.piExchangeRate ?? config.piExchangeRate;

  return {
    productSubtotal,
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
