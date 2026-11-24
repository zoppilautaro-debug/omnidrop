"use client";

import { useState } from "react";
import { ChevronRight, Clock, ShoppingCart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { PRODUCTS, STORES, getProduct, type Store } from "@/lib/omnidrop/data";
import { cn } from "@/lib/utils";
import { useOmnidrop } from "@/lib/omnidrop/store";
import { CartSheet } from "@/components/omnidrop/cart-sheet";
import { OrderCard } from "@/components/omnidrop/order-card";
import { Price } from "@/components/omnidrop/price";
import { StoreIcon } from "@/components/omnidrop/store-icon";
import { StoreMenu } from "@/components/omnidrop/store-menu";
import { useTranslation } from "@/lib/i18n";
import { usePlatformConfig } from "@/contexts/platform-config-context";

type Tab = "shop" | "orders";

export function CustomerView() {
  const { cart, cartCount, orders } = useOmnidrop();
  const { t } = useTranslation();
  const { isActorActive } = usePlatformConfig();
  const [tab, setTab] = useState<Tab>("shop");
  const [activeStore, setActiveStore] = useState<Store | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [justPlaced, setJustPlaced] = useState(false);

  const myOrders = orders.filter((o) => o.mine);
  const activeStores = STORES.filter((store) => isActorActive(store.id));
  const cartSubtotal = Object.entries(cart).reduce(
    (sum, [id, qty]) => sum + (getProduct(id)?.price ?? 0) * qty,
    0,
  );

  return (
    <div className="flex flex-col gap-5">
      <div
        role="tablist"
        aria-label={t("customer.tabShop")}
        className="grid grid-cols-2 gap-1 rounded-xl bg-secondary p-1"
      >
        {(["shop", "orders"] as const).map((tabValue) => (
          <button
            key={tabValue}
            type="button"
            role="tab"
            aria-selected={tab === tabValue}
            onClick={() => {
              setTab(tabValue);
              if (tabValue === "orders") setJustPlaced(false);
            }}
            className={cn(
              "rounded-lg py-2 text-sm font-semibold transition-colors",
              tab === tabValue ? "bg-card text-foreground shadow-sm" : "text-muted-foreground",
            )}
          >
            {tabValue === "shop" ? t("customer.tabShop") : `${t("customer.tabOrders")}${myOrders.length ? ` (${myOrders.length})` : ""}`}
          </button>
        ))}
      </div>

      {tab === "shop" && justPlaced && (
        <p role="status" className="rounded-xl bg-secondary px-4 py-3 text-sm">
          Order placed. Switch to Merchant to mark it Ready.
        </p>
      )}

      {tab === "shop" &&
        (activeStore ? (
          <StoreMenu store={activeStore} onBack={() => setActiveStore(null)} />
        ) : (
          <section aria-labelledby="stores-title" className="flex flex-col gap-3">
            <div>
              <h2 id="stores-title" className="text-xl font-bold">
                Local stores near you
              </h2>
              <p className="text-sm text-muted-foreground">Delivered in minutes. Pay with Test-Pi.</p>
            </div>
            {activeStores.length === 0 ? (
              <Empty className="rounded-2xl border border-dashed border-border">
                <EmptyHeader>
                  <EmptyTitle>No stores are available</EmptyTitle>
                  <EmptyDescription>All stores are currently paused.</EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <ul className="flex flex-col gap-3">
              {activeStores.map((store) => {
                const count = PRODUCTS.filter((p) => p.storeId === store.id).length;
                return (
                  <li key={store.id}>
                    <button
                      type="button"
                      onClick={() => setActiveStore(store)}
                      className="flex w-full items-center gap-3 rounded-2xl border border-border bg-card p-4 text-left shadow-sm transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring"
                    >
                      <StoreIcon icon={store.icon} />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate font-semibold">{store.name}</span>
                        <span className="truncate text-sm text-muted-foreground">{store.tagline}</span>
                        <span className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                          <Clock className="size-3.5" aria-hidden="true" />
                          {store.eta} - {count} items
                        </span>
                      </span>
                      <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
              </ul>
            )}
          </section>
        ))}

      {tab === "orders" && (
        <section aria-labelledby="my-orders-title" className="flex flex-col gap-3">
          <h2 id="my-orders-title" className="text-xl font-bold">
            Your orders
          </h2>
          {myOrders.length === 0 ? (
            <Empty className="rounded-2xl border border-dashed border-border">
              <EmptyHeader>
                <EmptyTitle>No orders yet</EmptyTitle>
                <EmptyDescription>Orders you place will show their live status here.</EmptyDescription>
              </EmptyHeader>
              <Button onClick={() => setTab("shop")}>Start shopping</Button>
            </Empty>
          ) : (
            myOrders.map((order) => <OrderCard key={order.id} order={order} showCustomer={false} />)
          )}
        </section>
      )}

      {cartCount > 0 && (
        <div className="fixed inset-x-0 bottom-20 z-30 px-4 pb-[env(safe-area-inset-bottom)]">
          <Button
            onClick={() => setCartOpen(true)}
            className="mx-auto flex h-14 w-full max-w-md items-center justify-between rounded-2xl px-5 shadow-lg"
          >
            <span className="flex items-center gap-2">
              <ShoppingCart className="size-5" aria-hidden="true" />
              View cart ({cartCount})
            </span>
            <Price amount={cartSubtotal} />
          </Button>
        </div>
      )}

      <CartSheet
        open={cartOpen}
        onOpenChange={setCartOpen}
        onPlaced={() => {
          setJustPlaced(true);
          setTab("orders");
        }}
      />
    </div>
  );
}
