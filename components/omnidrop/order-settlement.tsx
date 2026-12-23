"use client";

import type { Order } from "@/lib/omnidrop/data";
import { Price } from "@/components/omnidrop/price";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import { formatAmount } from "@/lib/currency-context";
import { calculateOrderFinancials, reconcileOrder } from "@/lib/omnidrop/financials";
import { formatPi } from "@/lib/omnidrop/data";
import { useTranslation } from "@/lib/i18n";
import { attributes } from "@/lib/i18n/languages";
import { useMerchantOperations } from "@/contexts/merchant-operations-context";

/**
 * /admin: where every part of the customer's charge goes, whether the accounts
 * close, and the Pi payment behind the order. A calculation over the amounts
 * recorded with the order: nothing is settled or held in escrow here.
 */
function AdminBreakdown({
  order,
  orders,
  financials,
}: {
  order: Order;
  orders: readonly Order[];
  financials: ReturnType<typeof calculateOrderFinancials>;
}) {
  const { t, locale } = useTranslation();
  const { lang } = attributes(locale);
  const check = reconcileOrder(order, financials, orders);
  const { payment } = order;
  // The amounts keep one line, in a column of their own; the label gives way.
  const row = "grid grid-cols-[1fr_auto] items-center gap-3 [&>dd]:text-end";
  const warning = "rounded-lg bg-destructive/10 px-2 py-1.5 text-xs font-semibold text-destructive";
  const good = "text-xs font-semibold text-pi-violet-700";
  return (
    <>
      <div className="pb-1 font-semibold">{t("orders.splitTitle")}</div>
      <div className={`${row} border-b border-border pb-1 font-semibold`}>
        <dt>{t("ui.orderSettlement.grossChargeToTheCustomer")}</dt>
        <dd><Price amount={check.chargePi} /></dd>
      </div>
      <div className={row}>
        <dt>{t("orders.splitMerchant")}</dt>
        <dd><Price amount={financials.splitMerchantPi} /></dd>
      </div>
      <div className={row}>
        <dt>{t("orders.splitRider")} ({financials.distanceKm} km)</dt>
        <dd><Price amount={financials.splitRiderPi} /></dd>
      </div>
      <div className={row}>
        <dt>
          {t("ui.orderSettlement.omnidropCommission")} ({financials.commissionPercent}%)
        </dt>
        <dd><Price amount={financials.commissionGrossPi} /></dd>
      </div>
      <div className={row}>
        <dt>{t("ui.orderSettlement.platformSubsidyFreeDelivery")}</dt>
        <dd>
          {financials.deliverySubsidyPi > 0 && "−"}
          <Price amount={financials.deliverySubsidyPi} />
        </dd>
      </div>
      <div className={`${row} font-semibold`}>
        <dt>{t("ui.orderSettlement.omnidropNet")}</dt>
        <dd><Price amount={financials.platformNetPi} /></dd>
      </div>
      {check.differencePi === 0 ? (
        <p className={good}>✓ {t("audit.addsUp")}</p>
      ) : (
        <p role="alert" className={warning}>
          {t("audit.doesNotAddUp", { amount: `π ${formatAmount(check.differencePi, lang)}` })}
          {order.split_merchant_pi === undefined && ` ${t("audit.estimate")}`}
        </p>
      )}
      {financials.promoDiscountPi > 0 && (
        <div className={`${row} text-xs text-muted-foreground`}>
          <dt>{t("audit.promoDiscount")}</dt>
          <dd><Price amount={financials.promoDiscountPi} /></dd>
        </div>
      )}
      <div className={`${row} text-xs text-muted-foreground`}>
        <dt>
          {t("orders.riderPerformanceBonus")} ({t("audit.bonusApart")})
        </dt>
        <dd><Price amount={order.riderPerformanceBonusPi ?? 0} /></dd>
      </div>

      <div className="mt-1 border-t border-border pt-2 font-semibold">
        {t("audit.reconciliation")}
      </div>
      {payment ? (
        <>
          <div className={row}>
            <dt>{t("audit.paymentStatus")}</dt>
            <dd>
              {t(order.paymentRefund === "pending_manual" ? "audit.refundPending" : "audit.completed")}
              {payment.network ? ` · ${payment.network}` : ""}
            </dd>
          </div>
          {([["paymentId", payment.paymentId], ["txid", payment.txid]] as const).map(([label, value]) => (
            <div key={label} className="flex flex-col">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              {/* Whole and selectable, to compare it with the Pi Developer Portal or the blockchain. */}
              <dd dir="ltr" className="select-all break-all font-mono text-xs">{value}</dd>
            </div>
          ))}
          <div className={row}>
            <dt>
              {t("audit.paymentAmount")}
              {check.paidOrders > 1 && ` (${t("audit.cartOf", { count: check.paidOrders })})`}
            </dt>
            <dd><Price amount={payment.amountPi} /></dd>
          </div>
          {check.paymentDifferencePi === 0 ? (
            <p className={good}>✓ {t("audit.paymentMatches")}</p>
          ) : (
            <p role="alert" className={warning}>
              {t("audit.paymentDiffers", { amount: `π ${formatAmount(check.paymentDifferencePi, lang)}` })}
            </p>
          )}
        </>
      ) : (
        <p className="text-xs text-muted-foreground">{t("audit.noPayment")}</p>
      )}
    </>
  );
}

export function OrderSettlement({
  order,
  role,
  orders = [],
}: {
  order: Order;
  role: "customer" | "merchant" | "rider" | "admin";
  /** /admin: the orders among which to look for the rest of the cart of a Pi payment. */
  orders?: readonly Order[];
}) {
  const { config } = usePlatformConfig();
  const { products } = useMerchantOperations();
  const { t } = useTranslation();
  const financials = calculateOrderFinancials(order, config, products);
  // Bloque 5: free delivery shows as a platform subsidy, never as a negative commission.
  const subsidized = financials.deliverySubsidyPi > 0;
  // The 3-way split is internal: only /admin shows it. The customer keeps the locked rate.
  const showFullSplit = role === "admin";
  const lockedRate = order.pi_rate_locked ?? order.piExchangeRate;
  if (role === "customer" && lockedRate === undefined) return null;

  return (
    <dl className="grid gap-1 rounded-xl bg-secondary/60 p-3 text-sm">
      {showFullSplit && <AdminBreakdown order={order} orders={orders} financials={financials} />}
      {role === "merchant" && (
        <>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-muted-foreground">
              {t("ui.orderSettlement.omnidropCommission")} ({financials.commissionPercent}%)
            </dt>
            <dd><Price amount={financials.commissionGrossPi} /></dd>
          </div>
          {subsidized && (
            <p className="text-xs text-muted-foreground">
              {t("ui.orderSettlement.freeDeliveryThePlatformCoversTheRider")}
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
      {role === "rider" &&
        (order.riderPerformanceBonusPi ?? 0) > 0 && (
          <div className="flex items-center justify-between gap-3 font-semibold text-primary">
            <dt>{t("orders.riderPerformanceBonus")}</dt>
            <dd><Price amount={order.riderPerformanceBonusPi ?? 0} /></dd>
          </div>
        )}
      {role === "admin" && (
        <div className="flex items-center justify-between gap-3 border-t border-border pt-1">
          <dt className="text-muted-foreground">{t("audit.gmv")}</dt>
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
          <dd dir="ltr">1 π = {formatPi(lockedRate)}</dd>
        </div>
      )}
    </dl>
  );
}
