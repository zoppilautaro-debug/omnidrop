import type { ReactNode } from "react";
import { Clock, MapPin, User } from "lucide-react";
import { decodeItems, formatPi, getStore, type Order } from "@/lib/omnidrop/data";
import { Price } from "@/components/omnidrop/price";
import { StatusBadge } from "@/components/omnidrop/status-badge";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import { calculateOrderFinancials } from "@/lib/omnidrop/financials";

function timeAgo(timestamp: number): string {
  const minutes = Math.max(0, Math.round((Date.now() - timestamp) / 60_000));
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return `${hours} hr ago`;
}

export function OrderCard({
  order,
  showCustomer = true,
  footer,
}: {
  order: Order;
  showCustomer?: boolean;
  footer?: ReactNode;
}) {
  const { config } = usePlatformConfig();
  const store = getStore(order.storeId);
  const lines = decodeItems(order.items);
  const financials = calculateOrderFinancials(order, config);

  return (
    <article className="rounded-2xl border border-border bg-card p-4 shadow-sm">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-base font-semibold text-balance">{store?.name ?? "Store"}</h3>
          <p className="text-sm text-muted-foreground">Order {order.id}</p>
        </div>
        <StatusBadge status={order.status} />
      </header>

      <ul className="mt-3 flex flex-col gap-1.5 border-t border-border pt-3 text-sm">
        {lines.map((line) => (
          <li key={line.productId} className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate">
              <span className="font-semibold tabular-nums">{line.qty}x</span> {line.name}
              <span className="text-muted-foreground"> ({line.unit})</span>
            </span>
            <Price amount={line.price * line.qty} className="text-muted-foreground" />
          </li>
        ))}
      </ul>

      <dl className="mt-3 flex flex-col gap-1.5 text-sm text-muted-foreground">
        {showCustomer && (
          <div className="flex items-center gap-2">
            <User className="size-4 shrink-0" aria-hidden="true" />
            <dt className="sr-only">Customer</dt>
            <dd className="truncate">{order.customer}</dd>
          </div>
        )}
        <div className="flex items-center gap-2">
          <MapPin className="size-4 shrink-0" aria-hidden="true" />
          <dt className="sr-only">Address</dt>
          <dd className="truncate">{order.address}</dd>
        </div>
        <div className="flex items-center gap-2">
          <Clock className="size-4 shrink-0" aria-hidden="true" />
          <dt className="sr-only">Placed</dt>
          <dd>{timeAgo(order.createdAt)}</dd>
        </div>
      </dl>

      <div className="mt-3 flex items-center justify-between gap-3 border-t border-border pt-3">
        <span className="text-sm text-muted-foreground">Total incl. delivery</span>
        <Price amount={financials.totalPi} className="text-base" />
      </div>
      <p className="mt-1 text-right text-xs text-muted-foreground">
        Reference value: {formatPi(financials.referenceTotal)}
      </p>

      {footer && <div className="mt-3">{footer}</div>}
    </article>
  );
}
