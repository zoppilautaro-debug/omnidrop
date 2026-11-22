import { Check, CircleDot, PackageCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import type { OrderStatus } from "@/lib/omnidrop/data";

const STATUS_STYLES: Record<OrderStatus, { label: string; className: string; Icon: typeof Check }> = {
  new: {
    label: "New",
    className: "bg-warning text-warning-foreground",
    Icon: CircleDot,
  },
  ready: {
    label: "Ready",
    className: "bg-primary text-primary-foreground",
    Icon: PackageCheck,
  },
  delivered: {
    label: "Delivered",
    className: "bg-secondary text-muted-foreground",
    Icon: Check,
  },
};

export function StatusBadge({ status }: { status: OrderStatus }) {
  const { label, className, Icon } = STATUS_STYLES[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold",
        className,
      )}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      {label}
    </span>
  );
}
