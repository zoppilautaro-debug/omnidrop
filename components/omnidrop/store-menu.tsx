"use client";

import { ChevronLeft, Clock, MapPin, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getDeliveryEstimate, type Store } from "@/lib/omnidrop/data";
import { useOmnidrop } from "@/lib/omnidrop/store";
import { Price } from "@/components/omnidrop/price";
import { StoreIcon } from "@/components/omnidrop/store-icon";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import { useTranslation } from "@/lib/i18n";
import { useMerchantOperations } from "@/contexts/merchant-operations-context";
import { getProductEmoji, getStoreTheme } from "@/lib/omnidrop/category-theme";

export function StoreMenu({
  store,
  deliveryAddress = "",
  onBack,
}: {
  store: Store;
  /** Saved delivery address, for the distance-based delivery estimate. */
  deliveryAddress?: string;
  onBack: () => void;
}) {
  const estimate = getDeliveryEstimate(store, "bike", deliveryAddress);
  const { cart, setQty } = useOmnidrop();
  const { isActorActive } = usePlatformConfig();
  const { products: catalogProducts, isProductInStock, isStorePaused } = useMerchantOperations();
  const { t, language } = useTranslation();
  // Admin suspension or the store's own saturation pause: no new items.
  const temporarilyPaused = isStorePaused(store.id);
  const merchantActive = isActorActive(store.id) && !temporarilyPaused;
  const products = catalogProducts.filter((product) => product.storeId === store.id);
  const look = getStoreTheme(store.icon);

  return (
    <section aria-labelledby="store-title" className="flex flex-col gap-4">
      <Button variant="ghost" size="sm" onClick={onBack} className="-ml-2 w-fit gap-1">
        <ChevronLeft className="size-4" aria-hidden="true" />
        {t("customer.browse.back")}
      </Button>

      {/* Themed header: category gradient, large emoji, store identity and chips. */}
      <header className={`relative overflow-hidden rounded-3xl border p-4 shadow-sm ${look.gradient} ${look.border}`}>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-2 -top-2 text-8xl opacity-90 drop-shadow-sm"
        >
          {look.emoji}
        </span>
        <div className="relative flex items-center gap-3">
          <StoreIcon icon={store.icon} className="size-16 rounded-2xl border-2 border-white shadow-sm" />
          <div className="min-w-0 pr-16">
            <h2 id="store-title" className="text-xl font-extrabold text-balance text-pi-violet-900">
              {store.name}
            </h2>
            <p className={`text-sm font-medium ${look.ink}`}>{store.tagline}</p>
          </div>
        </div>
        <div className="relative mt-3 flex flex-wrap gap-1.5 text-xs font-semibold">
          <span className="inline-flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-pi-violet-900">
            <Clock className="size-3.5" aria-hidden="true" />~{estimate.totalMinutes} min
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-pi-violet-900">
            <MapPin className="size-3.5" aria-hidden="true" />
            {estimate.distanceKm} km
          </span>
        </div>
      </header>

      {temporarilyPaused ? (
        <p
          role="status"
          className="rounded-xl border border-pi-gold-400 bg-pi-gold-100 px-4 py-3 text-sm font-semibold text-pi-gold-700"
        >
          {language === "es"
            ? "⏸ Pausado temporalmente (no recibe pedidos)"
            : "⏸ Temporarily paused (not taking orders)"}
        </p>
      ) : (
        !merchantActive && (
          <p role="status" className="rounded-xl bg-secondary px-4 py-3 text-sm">
            {t("customer.browse.paused")}
          </p>
        )
      )}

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
              {/* Illustrated thumbnail: emoji on the category tint. */}
              <span
                aria-hidden="true"
                className={`flex size-16 shrink-0 items-center justify-center rounded-2xl text-4xl ${look.tint}`}
              >
                {getProductEmoji(product.id, store.icon)}
              </span>

              <div className="min-w-0 flex-1">
                <p className="truncate font-bold text-pi-violet-900">{productName}</p>
                <p className="text-xs text-muted-foreground">{productUnit}</p>
                <Price amount={product.price} className="mt-1 block text-base text-pi-violet-700" />
                {!inStock && (
                  <span className="mt-1 inline-block rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] font-bold text-destructive">
                    {language === "es" ? "Agotado" : "Sold out"}
                  </span>
                )}
              </div>

              {qty === 0 ? (
                <Button
                  size="sm"
                  onClick={() => setQty(product.id, 1)}
                  disabled={!merchantActive || !inStock}
                  className="h-10 shrink-0 rounded-full border border-pi-gold-400 bg-pi-violet-700 px-4 text-white hover:bg-pi-violet-600"
                  aria-label={t("customer.browse.addItem").replace("{name}", productName)}
                >
                  <Plus className="size-4" aria-hidden="true" />
                  {t("customer.browse.add")}
                </Button>
              ) : (
                <div className="flex shrink-0 items-center gap-1 rounded-full border border-pi-gold-400 bg-white p-1 shadow-xs">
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
            </li>
          );
        })}
      </ul>
    </section>
  );
}
