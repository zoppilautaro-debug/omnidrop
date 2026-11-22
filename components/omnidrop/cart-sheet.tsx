"use client";

import { useState } from "react";
import { Minus, Plus, Trash2, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { DELIVERY_FEE, TOP_UP_AMOUNT, getProduct, getStore } from "@/lib/omnidrop/data";
import { useOmnidrop } from "@/lib/omnidrop/store";
import { Price } from "@/components/omnidrop/price";

export function CartSheet({
  open,
  onOpenChange,
  onPlaced,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPlaced: () => void;
}) {
  const { cart, setQty, clearCart, checkout, balance, topUp } = useOmnidrop();
  const [error, setError] = useState<string | null>(null);

  const lines = Object.entries(cart).flatMap(([productId, qty]) => {
    const product = getProduct(productId);
    return product ? [{ product, qty }] : [];
  });

  const storeIds = Array.from(new Set(lines.map((l) => l.product.storeId)));
  const subtotal = lines.reduce((sum, l) => sum + l.product.price * l.qty, 0);
  const deliveryFee = storeIds.length * DELIVERY_FEE;
  const total = subtotal + deliveryFee;
  const shortfall = total > balance;

  function handleCheckout() {
    const result = checkout();
    if (!result.ok) {
      setError(result.message ?? "Checkout failed.");
      return;
    }
    setError(null);
    onOpenChange(false);
    onPlaced();
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="mx-auto flex max-h-[85dvh] max-w-md flex-col gap-0 rounded-t-3xl p-0"
      >
        <SheetHeader className="border-b border-border p-4 text-left">
          <SheetTitle>Your cart</SheetTitle>
          <SheetDescription>
            {storeIds.length > 1
              ? `Items from ${storeIds.length} stores ship as separate orders.`
              : "Review your items and pay with Test-Pi."}
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-4 py-3">
          {lines.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground">Your cart is empty.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {lines.map(({ product, qty }) => (
                <li key={product.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{product.name}</p>
                    <p className="truncate text-sm text-muted-foreground">
                      {getStore(product.storeId)?.name}
                    </p>
                    <Price amount={product.price * qty} className="text-sm" />
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="outline"
                      size="icon"
                      className="size-9 rounded-full"
                      onClick={() => setQty(product.id, qty - 1)}
                      aria-label={`Remove one ${product.name}`}
                    >
                      <Minus className="size-4" aria-hidden="true" />
                    </Button>
                    <span className="w-6 text-center font-semibold tabular-nums">{qty}</span>
                    <Button
                      variant="outline"
                      size="icon"
                      className="size-9 rounded-full"
                      onClick={() => setQty(product.id, qty + 1)}
                      aria-label={`Add one more ${product.name}`}
                    >
                      <Plus className="size-4" aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-9 text-muted-foreground"
                      onClick={() => setQty(product.id, 0)}
                      aria-label={`Delete ${product.name} from cart`}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {lines.length > 0 && (
          <div className="flex flex-col gap-3 border-t border-border p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <dl className="flex flex-col gap-1 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Subtotal</dt>
                <dd>
                  <Price amount={subtotal} />
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">
                  Delivery ({storeIds.length} {storeIds.length === 1 ? "store" : "stores"})
                </dt>
                <dd>
                  <Price amount={deliveryFee} />
                </dd>
              </div>
              <div className="flex justify-between border-t border-border pt-2 text-base">
                <dt className="font-semibold">Total</dt>
                <dd>
                  <Price amount={total} className="text-base" />
                </dd>
              </div>
            </dl>

            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Wallet className="size-4" aria-hidden="true" />
              Test-Pi balance: <Price amount={balance} />
            </p>

            {(error || shortfall) && (
              <p role="alert" className="rounded-lg bg-warning px-3 py-2 text-sm text-warning-foreground">
                {error ?? "Your Test-Pi balance is too low for this order."}
              </p>
            )}

            <div className="flex gap-2">
              <Button variant="outline" onClick={clearCart} className="flex-1">
                Clear
              </Button>
              {shortfall ? (
                <Button onClick={topUp} className="flex-[2]">
                  Add {TOP_UP_AMOUNT} Test-Pi
                </Button>
              ) : (
                <Button onClick={handleCheckout} className="flex-[2]">
                  Pay <Price amount={total} /> Test-Pi
                </Button>
              )}
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
