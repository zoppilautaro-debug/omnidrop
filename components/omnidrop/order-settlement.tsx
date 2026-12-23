"use client";

import type { Order } from "@/lib/omnidrop/data";
import { Price } from "@/components/omnidrop/price";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import { formatAmount } from "@/lib/currency-context";
import { calculateOrderFinancials, reconcileOrder } from "@/lib/omnidrop/financials";
import { formatPi } from "@/lib/omnidrop/data";
import { useOmnidrop } from "@/lib/omnidrop/store";
import { useTranslation } from "@/lib/i18n";
import { useMerchantOperations } from "@/contexts/merchant-operations-context";

/**
 * /admin: where every part of the customer's charge goes, whether the accounts
 * close, and the Pi payment behind the order. A calculation over the amounts
 * recorded with the order: nothing is settled or held in escrow here.
 */
function AdminBreakdown({
  order,
  financials,
}: {
  order: Order;
  financials: ReturnType<typeof calculateOrderFinancials>;
}) {
  const { orders } = useOmnidrop();
  const { t, language } = useTranslation();
  const es = language === "es";
  const check = reconcileOrder(order, financials, orders);
  const { payment } = order;
  const paymentState = !payment
    ? null
    : order.paymentRefund === "pending_manual"
      ? es ? "Completado · devolución manual pendiente" : "Completed · manual refund pending"
      : es ? "Completado" : "Completed";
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
        <p className={good}>
          {es
            ? "✓ Cierra: comercio + repartidor + OmniDrop = total del cliente"
            : "✓ It adds up: merchant + rider + OmniDrop = customer total"}
        </p>
      ) : (
        <p role="alert" className={warning}>
          {es ? "No cierra: diferencia de" : "It does not add up: difference of"} π {formatAmount(check.differencePi, language)}
          {order.split_merchant_pi === undefined &&
            (es
              ? ". El pedido no guardó su reparto: es una estimación con la configuración actual."
              : ". The order did not save its split: this is an estimate with the current settings.")}
        </p>
      )}
      {financials.promoDiscountPi > 0 && (
        <div className={`${row} text-xs text-muted-foreground`}>
          <dt>{es ? "Descuento de promoción, ya restado al comercio" : "Promotion discount, already taken from the merchant"}</dt>
          <dd><Price amount={financials.promoDiscountPi} /></dd>
        </div>
      )}
      <div className={`${row} text-xs text-muted-foreground`}>
        <dt>
          {t("orders.riderPerformanceBonus")} ({es ? "aparte del pago del cliente" : "not part of the customer's payment"})
        </dt>
        <dd><Price amount={order.riderPerformanceBonusPi ?? 0} /></dd>
      </div>

      <div className="mt-1 border-t border-border pt-2 font-semibold">
        {es ? "Conciliación con Pi" : "Pi reconciliation"}
      </div>
      {payment ? (
        <>
          <div className={row}>
            <dt>{es ? "Estado del pago" : "Payment status"}</dt>
            <dd>
              {paymentState}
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
              {es ? "Importe del pago" : "Payment amount"}
              {check.paidOrders > 1 &&
                (es ? ` (carrito de ${check.paidOrders} pedidos)` : ` (cart of ${check.paidOrders} orders)`)}
            </dt>
            <dd><Price amount={payment.amountPi} /></dd>
          </div>
          {check.paymentDifferencePi === 0 ? (
            <p className={good}>
              {es ? "✓ El pago coincide con lo cobrado" : "✓ The payment matches the charge"}
            </p>
          ) : (
            <p role="alert" className={warning}>
              {es
                ? `El pago y sus pedidos difieren en π ${formatAmount(check.paymentDifferencePi, language)}: puede faltar un pedido del carrito.`
                : `The payment and its orders differ by π ${formatAmount(check.paymentDifferencePi, language)}: an order of the cart may be missing.`}
            </p>
          )}
        </>
      ) : (
        <p className="text-xs text-muted-foreground">
          {es
            ? "Sin pago Pi: pedido con saldo simulado. No tiene paymentId ni txid."
            : "No Pi payment: order with simulated balance. It has no paymentId or txid."}
        </p>
      )}
    </>
  );
}

export function OrderSettlement({
  order,
  role,
}: {
  order: Order;
  role: "customer" | "merchant" | "rider" | "admin";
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
      {showFullSplit && <AdminBreakdown order={order} financials={financials} />}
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
