"use client";

import { useState } from "react";
import { Clock, MapPin, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { storeTagline } from "@/lib/omnidrop/saved-notes";
import { getDeliveryEstimate, type Coordinates, type Store } from "@/lib/omnidrop/data";
import { useOmnidrop } from "@/lib/omnidrop/store";
import { OmniBackButton } from "@/components/omnidrop/omni-back-button";
import { Price } from "@/components/omnidrop/price";
import { formatKm } from "@/lib/currency-context";
import { StoreIcon } from "@/components/omnidrop/store-icon";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import { StoreStatus } from "./store-hours";
import { useTranslation } from "@/lib/i18n";
import { useMerchantOperations } from "@/contexts/merchant-operations-context";
import {
  getPhotoUrl,
  getProductPhoto,
  getStoreCoverPhoto,
  getStoreTheme,
  type CategoryTheme,
} from "@/lib/omnidrop/category-theme";

/**
 * Real photo with a safe fallback: while loading, or if it fails (offline in
 * Pi Browser, blocked network), the brand gradient and the category icon show
 * instead, never a broken-image icon. No referrer is sent to the photo CDN.
 */
export function FoodPhoto({
  photo,
  src,
  theme,
  width,
  height,
  className = "",
  iconClassName = "size-8",
  underText = false,
}: {
  /** "": none, the gradient and the icon. */
  photo: string;
  /** Direct image (e.g. the merchant's own product photo); overrides `photo`. */
  src?: string;
  theme: CategoryTheme;
  width: number;
  height?: number;
  className?: string;
  iconClassName?: string;
  /** A name is written over it: `src` goes blurred, because a logo has its own words. */
  underText?: boolean;
}) {
  const url = src ?? (photo && getPhotoUrl(photo, width, height));
  // Of this address: another photo of the same product has to be tried.
  const [failed, setFailed] = useState("");
  const Icon = theme.Icon;
  return (
    <span className={`relative block overflow-hidden ${theme.gradient} ${className}`} aria-hidden="true">
      <span className={`absolute inset-0 flex items-center justify-center ${theme.ink}`}>
        <Icon className={iconClassName} />
      </span>
      {url && failed !== url && (
        // eslint-disable-next-line @next/next/no-img-element -- external CDN photo with fallback
        <img
          src={url}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(url)}
          className={`absolute inset-0 size-full object-cover ${underText && src ? "scale-125 blur-md" : ""}`}
        />
      )}
    </span>
  );
}

export function StoreMenu({
  store,
  deliveryPoint,
}: {
  store: Store;
  /** Confirmed delivery point; without it there is no time or distance to show. */
  deliveryPoint: Coordinates | null;
}) {
  const estimate = deliveryPoint && getDeliveryEstimate(store, "bike", deliveryPoint);
  const { cart, setQty } = useOmnidrop();
  const { isActorActive } = usePlatformConfig();
  const { products: catalogProducts, isProductInStock, isStorePaused, isProductRemoved, getProductImage, getStorePhoto } =
    useMerchantOperations();
  const { t } = useTranslation();
  // Admin suspension or the store's own saturation pause: no new items.
  const temporarilyPaused = isStorePaused(store.id);
  const merchantActive = isActorActive(store.id) && !temporarilyPaused;
  // Products taken off the menu by the merchant are not listed.
  const products = catalogProducts.filter(
    (product) => product.storeId === store.id && !isProductRemoved(product.id),
  );
  const look = getStoreTheme(store.icon);

  return (
    <section aria-labelledby="store-title" className="flex flex-col gap-4">
      <OmniBackButton />

      {/* Photo banner with a violet overlay, store identity and chips. */}
      <header className={`relative overflow-hidden rounded-3xl border shadow-sm ${look.border}`}>
        <FoodPhoto
          photo={getStoreCoverPhoto(store.id, store.icon)}
          src={getStorePhoto(store.id)}
          theme={look}
          width={800}
          height={360}
          className="h-40 w-full"
          iconClassName="size-12"
          underText
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-linear-to-t from-pi-violet-900/90 via-pi-violet-900/30 to-transparent"
        />
        <div className="absolute inset-x-0 bottom-0 flex items-end gap-3 p-4">
          <StoreIcon icon={store.icon} src={getStorePhoto(store.id)} className="size-14 rounded-2xl border-2 border-pi-gold-400 shadow-md" />
          <div className="min-w-0">
            <h2 id="store-title" className="text-xl font-extrabold text-balance text-white drop-shadow">
              {store.name}
            </h2>
            <p className="text-sm font-medium leading-tight text-white/90">{storeTagline(store, t)}</p>
          </div>
        </div>
      </header>
      {estimate && (
        <div className="-mt-2 flex flex-wrap gap-1.5 text-xs font-semibold">
          <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-secondary-foreground">
            <Clock className="size-3.5" aria-hidden="true" />~{estimate.totalMinutes} {t("rider.minuteUnit")}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-secondary-foreground">
            <MapPin className="size-3.5" aria-hidden="true" />
            {formatKm(estimate.distanceKm)} km
          </span>
        </div>
      )}

      <div role="status" className="rounded-xl bg-secondary px-4 py-2">
        <StoreStatus storeId={store.id} />
      </div>

      <ul className="flex flex-col gap-3">
        {products.map((product) => {
          const qty = cart[product.id] ?? 0;
          const inStock = isProductInStock(product.id);
          const productName = product.id.startsWith("custom-")
            ? product.name
            : t(`customer.catalog.products.${product.id}.name`);
          const productUnit = product.id.startsWith("custom-")
            ? product.unit
            : t(`customer.catalog.products.${product.id}.unit`);
          return (
            <li
              key={product.id}
              className={`flex items-center gap-3 rounded-2xl border bg-card p-3 shadow-sm transition-colors ${
                qty > 0 ? "border-pi-violet-700/40 bg-pi-violet-50" : "border-border"
              } ${inStock ? "" : "opacity-70"}`}
            >
              {/* Square photo thumbnail with rounded corners. */}
              <FoodPhoto
                photo={getProductPhoto(product.id, store.id, store.icon)}
                src={getProductImage(product.id)}
                theme={look}
                width={200}
                height={200}
                className="size-20 shrink-0 rounded-2xl"
                iconClassName="size-7"
              />

              <div className="min-w-0 flex-1">
                <p className="font-bold leading-snug text-pi-violet-900 [overflow-wrap:anywhere]">{productName}</p>
                <p className="text-xs text-muted-foreground">{productUnit}</p>
                {!inStock && (
                  <span className="mt-1 inline-block rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] font-bold text-destructive">
                    {t("ui.storeMenu.soldOut")}
                  </span>
                )}
                <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <Price stacked amount={product.price} className="text-base leading-tight text-pi-violet-700" />
                  {qty === 0 ? (
                    <Button
                      size="sm"
                      onClick={() => setQty(product.id, 1)}
                      disabled={!merchantActive || !inStock}
                      className="ms-auto h-10 shrink-0 rounded-full border border-pi-gold-400 bg-pi-violet-700 px-4 text-white hover:bg-pi-violet-600"
                      aria-label={t("customer.browse.addItem").replace("{name}", productName)}
                    >
                      <Plus className="size-4" aria-hidden="true" />
                      {t("customer.browse.add")}
                    </Button>
                  ) : (
                    <div className="ms-auto flex shrink-0 items-center gap-1 rounded-full border border-pi-gold-400 bg-white p-1 shadow-xs">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-9 rounded-full text-pi-violet-700"
                        onClick={() => setQty(product.id, qty - 1)}
                        aria-label={t("customer.browse.removeOne").replace("{name}", productName)}
                      >
                        <Minus className="size-4" aria-hidden="true" />
                      </Button>
                      <span
                        className="w-6 text-center font-bold tabular-nums text-pi-violet-900"
                        aria-live="polite"
                      >
                        {qty}
                      </span>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-9 rounded-full bg-pi-violet-700 text-white hover:bg-pi-violet-600 hover:text-white"
                        onClick={() => setQty(product.id, qty + 1)}
                        disabled={!merchantActive || !inStock}
                        aria-label={t("customer.browse.addOne").replace("{name}", productName)}
                      >
                        <Plus className="size-4" aria-hidden="true" />
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
