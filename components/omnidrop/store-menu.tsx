"use client";

import { ChevronLeft, Clock, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getDeliveryEstimate, type Store } from "@/lib/omnidrop/data";
import { useOmnidrop } from "@/lib/omnidrop/store";
import { Price } from "@/components/omnidrop/price";
import { StoreIcon } from "@/components/omnidrop/store-icon";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import { useTranslation } from "@/lib/i18n";
import { useMerchantOperations } from "@/contexts/merchant-operations-context";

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

  return (
    <section aria-labelledby="store-title" className="flex flex-col gap-4">
      <Button variant="ghost" size="sm" onClick={onBack} className="-ml-2 w-fit gap-1">
        <ChevronLeft className="size-4" aria-hidden="true" />
        {t("customer.browse.back")}
      </Button>

      <div className="flex items-center gap-3">
        <StoreIcon icon={store.icon} accent="pi" className="size-14" />
        <div className="min-w-0">
          <h2 id="store-title" className="text-xl font-bold text-balance">
            {store.name}
          </h2>
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <Clock className="size-4" aria-hidden="true" />
            ~{estimate.totalMinutes} min · {estimate.distanceKm} km - {store.tagline}
          </p>
        </div>
      </div>

      {temporarilyPaused ? (
        <p
          role="status"
          className="rounded-xl border border-[#E5A000] bg-[#FFF3D9] px-4 py-3 text-sm font-semibold text-[#704A00]"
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
              className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm"
            >
              <div className="min-w-0">
                <p className="truncate font-semibold">{productName}</p>
                <p className="text-sm text-muted-foreground">{productUnit}</p>
                <Price amount={product.price} className="text-sm text-[#593B8B]" />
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
                  className="bg-[#593B8B] text-white hover:bg-[#4b3075]"
                  aria-label={t("customer.browse.addItem").replace("{name}", productName)}
                >
                  <Plus className="size-4" aria-hidden="true" />
                  {t("customer.browse.add")}
                </Button>
              ) : (
                <div className="flex items-center gap-1 rounded-full bg-secondary p-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-9 rounded-full"
                    onClick={() => setQty(product.id, qty - 1)}
                    aria-label={t("customer.browse.removeOne").replace("{name}", productName)}
                  >
                    <Minus className="size-4" aria-hidden="true" />
                  </Button>
                  <span className="w-6 text-center font-semibold tabular-nums" aria-live="polite">
                    {qty}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-9 rounded-full"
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
