import { Coffee, PawPrint, Pill, Plug, ShoppingBasket } from "lucide-react";
import { cn } from "@/lib/utils";
import type { StoreIcon as StoreIconName } from "@/lib/omnidrop/data";

const ICONS = {
  grocery: ShoppingBasket,
  pharmacy: Pill,
  bakery: Coffee,
  pet: PawPrint,
  gadget: Plug,
} as const;

export function StoreIcon({ icon, className }: { icon: StoreIconName; className?: string }) {
  const Icon = ICONS[icon];
  return (
    <span
      className={cn(
        "flex size-12 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary",
        className,
      )}
    >
      <Icon className="size-6" aria-hidden="true" />
    </span>
  );
}
