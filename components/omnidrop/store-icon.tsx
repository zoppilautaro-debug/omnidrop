import { cn } from "@/lib/utils";
import type { StoreIcon as StoreIconName } from "@/lib/omnidrop/data";
import { getStoreTheme } from "@/lib/omnidrop/category-theme";

/**
 * Store badge with its category identity (tint + ink + icon). `accent` is
 * kept for existing callers; every store now uses its own category colors.
 * `src`: the photo or logo of the store; the icon stays behind it, for when it does not load.
 */
export function StoreIcon({
  icon,
  src,
  className,
}: {
  icon: StoreIconName;
  src?: string;
  className?: string;
  accent?: "pi";
}) {
  const theme = getStoreTheme(icon);
  const Icon = theme.Icon;
  return (
    <span
      className={cn(
        "relative flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border",
        theme.tint,
        theme.ink,
        theme.border,
        className,
      )}
    >
      <Icon className="size-6" aria-hidden="true" />
      {src && (
        // eslint-disable-next-line @next/next/no-img-element -- already small, from /api/stores/photo
        <img
          key={src}
          src={src}
          alt=""
          onError={(event) => {
            event.currentTarget.style.display = "none";
          }}
          className="absolute inset-0 size-full object-cover"
        />
      )}
    </span>
  );
}
