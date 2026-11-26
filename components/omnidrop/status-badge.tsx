import { Check, CircleDot, CircleX, Clock3, PackageCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import type { OrderStatus } from "@/lib/omnidrop/data";
import { useTranslation } from "@/lib/i18n";

const STATUS_STYLES: Record<OrderStatus, { className: string; Icon: typeof Check }> = {
  new: {
    className: "bg-warning text-warning-foreground",
    Icon: CircleDot,
  },
  preparing: {
    className: "bg-secondary text-muted-foreground",
    Icon: Clock3,
  },
  ready: {
    className: "bg-primary text-primary-foreground",
    Icon: PackageCheck,
  },
  delivered: {
    className: "bg-secondary text-muted-foreground",
    Icon: Check,
  },
  cancelled: {
    className: "bg-destructive text-destructive-foreground",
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
        ? "bg-[#FBB44A] text-[#30200A]"
        : status === "ready"
          ? "bg-[#593B8B] text-white"
          : status === "cancelled"
            ? "bg-[#FEE2E2] text-[#991B1B]"
            : "bg-[#F3EFF8] text-[#593B8B]"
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
