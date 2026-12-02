"use client";

import type { Order } from "@/lib/omnidrop/data";
import { Price } from "@/components/omnidrop/price";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import { calculateOrderFinancials } from "@/lib/omnidrop/financials";
import { formatPi } from "@/lib/omnidrop/data";
import { useTranslation } from "@/lib/i18n";
import { useMerchantOperations } from "@/contexts/merchant-operations-context";

export function OrderSettlement({
  order,
  role,
}: {
  order: Order;
  role: "customer" | "merchant" | "rider" | "admin";
}) {
  const { config } = usePlatformConfig();
  const { products } = useMerchantOperations();
  const { t, language } = useTranslation();
  const es = language === "es";
  const financials = calculateOrderFinancials(order, config, products);
  // Bloque 5: free delivery shows as a platform subsidy, never as a negative commission.
  const subsidized = financials.deliverySubsidyPi > 0;
  // The 3-way split is internal: only /admin shows it. The customer keeps the locked rate.
  const showFullSplit = role === "admin";
  const lockedRate = order.pi_rate_locked ?? order.piExchangeRate;
  if (role === "customer" && lockedRate === undefined) return null;

  return (
    <dl className="grid gap-1 rounded-xl bg-secondary/60 p-3 text-sm">
      {showFullSplit && (
        <>
          <div className="pb-1 font-semibold">{t("orders.splitTitle")}</div>
          <div className="flex items-center justify-between gap-3">
            <dt>{t("orders.splitMerchant")}</dt>
            <dd><Price amount={financials.splitMerchantPi} /></dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt>{t("orders.splitRider")}</dt>
            <dd><Price amount={financials.splitRiderPi} /></dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt>
              {es ? "Comisión OmniDrop" : "OmniDrop commission"} ({financials.commissionPercent}%)
            </dt>
            <dd><Price amount={financials.commissionGrossPi} /></dd>
          </div>
          {subsidized && (
            <>
              <div className="flex items-center justify-between gap-3">
                <dt>{es ? "Subsidio plataforma (envío gratis)" : "Platform subsidy (free delivery)"}</dt>
                <dd>-<Price amount={financials.deliverySubsidyPi} /></dd>
              </div>
              <div className="flex items-center justify-between gap-3 font-semibold">
                <dt>{es ? "Neto OmniDrop" : "OmniDrop net"}</dt>
                <dd><Price amount={financials.platformNetPi} /></dd>
              </div>
            </>
          )}
          <div className="flex items-center justify-between gap-3 border-t border-border pt-1 text-xs text-muted-foreground">
            <dt>{es ? "Cobro bruto al cliente" : "Gross charge to the customer"}</dt>
            <dd><Price amount={financials.customerChargePi} /></dd>
          </div>
        </>
      )}
      {role === "merchant" && (
        <>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted-foreground">
              {es ? "Comisión OmniDrop" : "OmniDrop commission"} ({financials.commissionPercent}%)
            </dt>
            <dd><Price amount={financials.commissionGrossPi} /></dd>
          </div>
          {subsidized && (
            <p className="text-xs text-muted-foreground">
              {es
                ? "Envío gratis: la tarifa del rider la cubre la plataforma; no se descuenta al comercio."
                : "Free delivery: the platform covers the rider fee; nothing is deducted from the store."}
            </p>
          )}
          <div className="flex items-center justify-between gap-3 font-semibold">
            <dt>{t("orders.splitMerchant")}</dt>
            <dd><Price amount={financials.splitMerchantPi} /></dd>
          </div>
        </>
      )}
      {role === "rider" && (
        <div className="flex items-center justify-between gap-3 font-semibold">
          <dt>{t("orders.splitRider")} ({financials.distanceKm} km)</dt>
          <dd><Price amount={financials.splitRiderPi} /></dd>
        </div>
      )}
      {(role === "rider" || role === "admin") &&
        (order.riderPerformanceBonusPi ?? 0) > 0 && (
          <div className="flex items-center justify-between gap-3 font-semibold text-primary">
            <dt>{t("orders.riderPerformanceBonus")}</dt>
            <dd><Price amount={order.riderPerformanceBonusPi ?? 0} /></dd>
          </div>
        )}
      {role === "admin" && (
        <div className="flex items-center justify-between gap-3 border-t border-border pt-1">
          <dt className="text-muted-foreground">GMV (products)</dt>
          <dd><Price amount={financials.productSubtotal} /></dd>
        </div>
      )}
      {(showFullSplit || role === "customer") && lockedRate !== undefined && (
        <div
          className={`flex items-center justify-between gap-3 text-xs text-muted-foreground ${
            showFullSplit ? "border-t border-border pt-1" : ""
          }`}
        >
          <dt>{t("orders.rateLocked")}</dt>
          <dd>1 π = {formatPi(lockedRate)}</dd>
        </div>
      )}
    </dl>
  );
}
