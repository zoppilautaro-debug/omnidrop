import { cn } from "@/lib/utils";
import type { StoreIcon as StoreIconName } from "@/lib/omnidrop/data";
import { getStoreTheme } from "@/lib/omnidrop/category-theme";

/**
 * Store badge with its category identity (tint + ink + icon). `accent` is
 * kept for existing callers; every store now uses its own category colors.
 */
export function StoreIcon({
  icon,
  className,
}: {
  icon: StoreIconName;
  className?: string;
  accent?: "pi";
}) {
  const theme = getStoreTheme(icon);
  const Icon = theme.Icon;
  return (
    <span
      className={cn(
        "flex size-12 shrink-0 items-center justify-center rounded-xl border",
        theme.tint,
        theme.ink,
        theme.border,
        className,
      )}
    >
      <Icon className="size-6" aria-hidden="true" />
    </span>
  );
}
