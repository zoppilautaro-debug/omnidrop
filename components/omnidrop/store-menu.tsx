"use client";

import { ChevronLeft, Clock, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PRODUCTS, type Store } from "@/lib/omnidrop/data";
import { useOmnidrop } from "@/lib/omnidrop/store";
import { Price } from "@/components/omnidrop/price";
import { StoreIcon } from "@/components/omnidrop/store-icon";
import { usePlatformConfig } from "@/contexts/platform-config-context";

export function StoreMenu({ store, onBack }: { store: Store; onBack: () => void }) {
  const { cart, setQty } = useOmnidrop();
  const { isActorActive } = usePlatformConfig();
  const merchantActive = isActorActive(store.id);
  const products = PRODUCTS.filter((p) => p.storeId === store.id);

  return (
    <section aria-labelledby="store-title" className="flex flex-col gap-4">
      <Button variant="ghost" size="sm" onClick={onBack} className="-ml-2 w-fit gap-1">
        <ChevronLeft className="size-4" aria-hidden="true" />
        All stores
      </Button>

      <div className="flex items-center gap-3">
        <StoreIcon icon={store.icon} className="size-14" />
        <div className="min-w-0">
          <h2 id="store-title" className="text-xl font-bold text-balance">
            {store.name}
          </h2>
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <Clock className="size-4" aria-hidden="true" />
            {store.eta} - {store.tagline}
          </p>
        </div>
      </div>

      {!merchantActive && (
        <p role="status" className="rounded-xl bg-secondary px-4 py-3 text-sm">
          This store is paused and cannot receive new orders.
        </p>
      )}

      <ul className="flex flex-col gap-3">
        {products.map((product) => {
          const qty = cart[product.id] ?? 0;
          return (
            <li
              key={product.id}
              className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm"
            >
              <div className="min-w-0">
                <p className="truncate font-semibold">{product.name}</p>
                <p className="text-sm text-muted-foreground">{product.unit}</p>
                <Price amount={product.price} className="text-sm text-primary" />
              </div>

              {qty === 0 ? (
                <Button
                  size="sm"
                  onClick={() => setQty(product.id, 1)}
                  disabled={!merchantActive}
                  aria-label={`Add ${product.name} to cart`}
                >
                  <Plus className="size-4" aria-hidden="true" />
                  Add
                </Button>
              ) : (
                <div className="flex items-center gap-1 rounded-full bg-secondary p-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-9 rounded-full"
                    onClick={() => setQty(product.id, qty - 1)}
                    aria-label={`Remove one ${product.name}`}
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
                    disabled={!merchantActive}
                    aria-label={`Add one more ${product.name}`}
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
