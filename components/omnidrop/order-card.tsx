import type { ReactNode } from "react";
import { Clock, MapPin, User } from "lucide-react";
import { decodeItems, formatPi, type Order } from "@/lib/omnidrop/data";
import { Price } from "@/components/omnidrop/price";
import { StatusBadge } from "@/components/omnidrop/status-badge";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import { useMerchantOperations } from "@/contexts/merchant-operations-context";
import { calculateOrderFinancials } from "@/lib/omnidrop/financials";
import { useTranslation } from "@/lib/i18n";

function timeAgo(timestamp: number, t: (key: string) => string): string {
  const minutes = Math.max(0, Math.round((Date.now() - timestamp) / 60_000));
  if (minutes < 1) return t("orders.justNow");
  if (minutes < 60) return t("orders.minutesAgo").replace("{count}", String(minutes));
  const hours = Math.round(minutes / 60);
  return t("orders.hoursAgo").replace("{count}", String(hours));
}

export function OrderCard({
  order,
  showCustomer = true,
  footer,
  accent,
}: {
  order: Order;
  showCustomer?: boolean;
  footer?: ReactNode;
  accent?: "pi";
}) {
  const { config } = usePlatformConfig();
  const { products, getStoreDetails } = useMerchantOperations();
  const { t } = useTranslation();
  const store = getStoreDetails(order.storeId);
  const lines = decodeItems(order.items, products);
  const financials = calculateOrderFinancials(order, config, products);

  return (
    <article className="rounded-2xl border border-border bg-card p-4 shadow-sm">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-base font-semibold text-balance">
            {store?.name ?? t("orders.storeFallback")}
          </h3>
          <p className="text-sm text-muted-foreground">
            {t("orders.orderLabel").replace("{id}", order.id)}
          </p>
        </div>
        <StatusBadge status={order.status} accent={accent} />
      </header>

      <ul className="mt-3 flex flex-col gap-1.5 border-t border-border pt-3 text-sm">
        {lines.map((line) => (
          <li key={line.productId} className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate">
              <span className="font-semibold tabular-nums">{line.qty}x</span>{" "}
              {accent === "pi" && !line.productId.startsWith("custom-")
                ? t(`customer.catalog.products.${line.productId}.name`)
                : line.name}
              <span className="text-muted-foreground">
                {" ("}
                {accent === "pi" && !line.productId.startsWith("custom-")
                  ? t(`customer.catalog.products.${line.productId}.unit`)
                  : line.unit}
                {")"}
              </span>
            </span>
            <Price amount={line.price * line.qty} className="text-muted-foreground" />
          </li>
        ))}
      </ul>

      <dl className="mt-3 flex flex-col gap-1.5 text-sm text-muted-foreground">
        {showCustomer && (
          <div className="flex items-center gap-2">
            <User className="size-4 shrink-0" aria-hidden="true" />
            <dt className="sr-only">{t("orders.customerLabel")}</dt>
            <dd className="truncate">{order.customer}</dd>
          </div>
        )}
        <div className="flex items-center gap-2">
          <MapPin className="size-4 shrink-0" aria-hidden="true" />
          <dt className="sr-only">{t("orders.addressLabel")}</dt>
          <dd className="truncate">{order.address}</dd>
        </div>
        <div className="flex items-center gap-2">
          <Clock className="size-4 shrink-0" aria-hidden="true" />
          <dt className="sr-only">{t("orders.placedLabel")}</dt>
          <dd>{timeAgo(order.createdAt, t)}</dd>
        </div>
      </dl>

      <div className="mt-3 flex items-center justify-between gap-3 border-t border-border pt-3">
        <span className="text-sm text-muted-foreground">
          {t("orders.totalInclDelivery")}
        </span>
        <Price amount={financials.totalPi} className="text-base" />
      </div>
      <p className="mt-1 text-right text-xs text-muted-foreground">
        {t("orders.referenceValue")}: {formatPi(financials.referenceTotal)}
      </p>

      {footer && <div className="mt-3">{footer}</div>}
    </article>
  );
}
