"use client";

import type { Order } from "@/lib/omnidrop/data";
import { Price } from "@/components/omnidrop/price";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import { calculateOrderFinancials } from "@/lib/omnidrop/financials";

export function OrderSettlement({
  order,
  role,
}: {
  order: Order;
  role: "merchant" | "rider" | "admin";
}) {
  const { config } = usePlatformConfig();
  const financials = calculateOrderFinancials(order, config);

  return (
    <dl className="grid gap-1 rounded-xl bg-secondary/60 p-3 text-sm">
      {role !== "rider" && (
        <>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted-foreground">
              Platform commission ({financials.commissionPercent}%)
            </dt>
            <dd><Price amount={financials.platformCommissionPi} /></dd>
          </div>
          <div className="flex items-center justify-between gap-3 font-semibold">
            <dt>Merchant net</dt>
            <dd><Price amount={financials.merchantNetPi} /></dd>
          </div>
        </>
      )}
      {role !== "merchant" && (
        <>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted-foreground">
              Delivery ({financials.distanceKm} km)
            </dt>
            <dd><Price amount={financials.riderFeePi} /></dd>
          </div>
          <div className="flex items-center justify-between gap-3 font-semibold">
            <dt>Rider payout</dt>
            <dd><Price amount={financials.riderFeePi} /></dd>
          </div>
        </>
      )}
      {role === "admin" && (
        <div className="flex items-center justify-between gap-3 border-t border-border pt-1">
          <dt className="text-muted-foreground">GMV (products)</dt>
          <dd><Price amount={financials.productSubtotal} /></dd>
        </div>
      )}
    </dl>
  );
}
