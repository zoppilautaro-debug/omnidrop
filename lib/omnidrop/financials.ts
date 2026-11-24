import type { PlatformConfig } from "@/contexts/platform-config-context";
import { decodeItems, DEMO_DISTANCE_KM, type Order } from "@/lib/omnidrop/data";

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
) {
  const productSubtotal = roundPi(
    decodeItems(order.items).reduce((sum, line) => sum + line.price * line.qty, 0),
  );
  const distanceKm = order.distanceKm ?? DEMO_DISTANCE_KM;
  const commissionPercent =
    order.platformCommissionPercent ?? config.platformCommissionPercent;
  const platformCommissionPi =
    order.platformCommissionPi ??
    roundPi((productSubtotal * commissionPercent) / 100);
  const riderFeePi =
    order.riderFeePi ?? calculateRiderFee(distanceKm, config);
  const merchantNetPi = roundPi(productSubtotal - platformCommissionPi);
  const totalPi = roundPi(productSubtotal + riderFeePi);
  const piExchangeRate = order.piExchangeRate ?? config.piExchangeRate;

  return {
    productSubtotal,
    distanceKm,
    commissionPercent,
    platformCommissionPi,
    merchantNetPi,
    riderFeePi,
    totalPi,
    piExchangeRate,
    referenceTotal: roundPi(totalPi * piExchangeRate),
  };
}
