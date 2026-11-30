import { Check, CircleDot, CircleX, Clock3, PackageCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import type { OrderStatus } from "@/lib/omnidrop/data";
import { useTranslation } from "@/lib/i18n";

const STATUS_STYLES: Record<OrderStatus, { className: string; Icon: typeof Check }> = {
  new: {
    className: "border border-pi-gold-400/60 bg-pi-gold-400/25 text-pi-violet-900",
    Icon: CircleDot,
  },
  preparing: {
    className: "bg-pi-violet-100 text-pi-violet-700",
    Icon: Clock3,
  },
  ready: {
    className: "bg-cat-greengrocer-ink text-white",
    Icon: PackageCheck,
  },
  delivered: {
    className: "bg-secondary text-secondary-foreground",
    Icon: Check,
  },
  cancelled: {
    className: "bg-[#FEE2E2] text-[#991B1B]",
    Icon: CircleX,
  },
};

export function StatusBadge({
  status,
  accent,
}: {
  status: OrderStatus;
  accent?: "pi";
}) {
  const { className: defaultClassName, Icon } = STATUS_STYLES[status];
  const { t } = useTranslation();
  const className =
    accent === "pi"
      ? status === "new"
        ? "bg-pi-gold-400 text-pi-violet-900"
        : status === "ready"
          ? "bg-cat-greengrocer-ink text-white"
          : status === "cancelled"
            ? "bg-[#FEE2E2] text-[#991B1B]"
            : status === "delivered"
              ? "bg-secondary text-secondary-foreground"
              : "bg-pi-violet-100 text-pi-violet-700"
      : defaultClassName;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold",
        className,
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      {status === "cancelled"
        ? t("customer.orders.filters.cancelled")
        : t(`status.${status}`)}
    </span>
  );
}
