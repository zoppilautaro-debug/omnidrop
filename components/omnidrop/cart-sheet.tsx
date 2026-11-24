"use client";

import { useEffect, useRef, useState } from "react";
import { Minus, Plus, Trash2, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  DEMO_DISTANCE_KM,
  TOP_UP_AMOUNT,
  formatPi,
  getProduct,
} from "@/lib/omnidrop/data";
import { useOmnidrop } from "@/lib/omnidrop/store";
import { Price } from "@/components/omnidrop/price";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import { calculateRiderFee } from "@/lib/omnidrop/financials";
import { useTranslation } from "@/lib/i18n";
import { useMerchantOperations } from "@/contexts/merchant-operations-context";

const RATE_LOCK_DURATION_MS = 15 * 60 * 1000;

interface RateLock {
  rate: number;
  expiresAt: number;
}

function formatCountdown(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainingSeconds).padStart(2, "0")}`;
}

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
  const { config, ready: configReady } = usePlatformConfig();
  const { products, getStoreDetails, isProductInStock } = useMerchantOperations();
  const { t } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  const [rateLock, setRateLock] = useState<RateLock | null>(null);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const configRef = useRef(config);
  configRef.current = config;

  useEffect(() => {
    if (!open) {
      setRateLock(null);
      return;
    }
    if (!configReady) return;

    const openedAt = Date.now();
    setClockNow(openedAt);
    setRateLock({
      rate: config.piExchangeRate,
      expiresAt: openedAt + RATE_LOCK_DURATION_MS,
    });
  }, [open, configReady]);

  useEffect(() => {
    if (!open || !configReady) return;

    const intervalId = window.setInterval(() => {
      const currentTime = Date.now();
      setClockNow(currentTime);
      setRateLock((currentLock) => {
        if (!currentLock || currentTime < currentLock.expiresAt) {
          return currentLock;
        }
        return {
          rate: configRef.current.piExchangeRate,
          expiresAt: currentTime + RATE_LOCK_DURATION_MS,
        };
      });
    }, 1000);

    return () => window.clearInterval(intervalId);
  }, [open, configReady]);

  const lines = Object.entries(cart).flatMap(([productId, qty]) => {
    const product = getProduct(productId, products);
    return product ? [{ product, qty }] : [];
  });

  const storeIds = Array.from(new Set(lines.map((l) => l.product.storeId)));
  const subtotal = lines.reduce((sum, l) => sum + l.product.price * l.qty, 0);
  const deliveryFee =
    storeIds.length * calculateRiderFee(DEMO_DISTANCE_KM, config);
  const total = subtotal + deliveryFee;
  const shortfall = total > balance;
  const displayRate = rateLock?.rate ?? config.piExchangeRate;
  const secondsRemaining = rateLock
    ? Math.max(0, Math.ceil((rateLock.expiresAt - clockNow) / 1000))
    : RATE_LOCK_DURATION_MS / 1000;
  const rateLockMessage = t("cart.rateLock").split("{time}");

  function handleCheckout() {
    if (!configReady) {
      setError(t("cart.rateLoading"));
      return;
    }

    const currentTime = Date.now();
    const activeRateLock =
      !rateLock || currentTime >= rateLock.expiresAt
        ? {
            rate: configRef.current.piExchangeRate,
            expiresAt: currentTime + RATE_LOCK_DURATION_MS,
          }
        : rateLock;

    if (activeRateLock !== rateLock) {
      setRateLock(activeRateLock);
      setClockNow(currentTime);
    }

    const result = checkout(activeRateLock.rate);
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
          <SheetTitle>{t("cart.title")}</SheetTitle>
          <SheetDescription>
            {storeIds.length > 1
              ? t("cart.separateOrders").replace("{count}", String(storeIds.length))
              : t("cart.review")}
          </SheetDescription>
        </SheetHeader>

        <div
          role="status"
          aria-live="off"
          className="mx-4 mt-3 rounded-xl border border-[#E4D9F0] bg-[#F7F4FA] px-3 py-2.5 text-xs leading-relaxed text-[#593B8B] dark:border-[#593B8B]/50 dark:bg-[#593B8B]/20 dark:text-[#E9DDF7]"
        >
          {rateLock ? (
            <p>
              {rateLockMessage[0]}
              <time
                className="font-semibold tabular-nums"
                dateTime={new Date(rateLock.expiresAt).toISOString()}
              >
                {formatCountdown(secondsRemaining)}
              </time>
              {rateLockMessage[1]}
            </p>
          ) : (
            <p>{t("cart.rateLoading")}</p>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3">
          {lines.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground">{t("cart.empty")}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {lines.map(({ product, qty }) => {
                const productName = product.id.startsWith("custom-")
                  ? product.name
                  : t(`customer.catalog.products.${product.id}.name`);
                return (
                  <li key={product.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{productName}</p>
                      <p className="truncate text-sm text-muted-foreground">
                        {getStoreDetails(product.storeId)?.name}
                      </p>
                      <Price amount={product.price * qty} className="text-sm" />
                      {!isProductInStock(product.id) && (
                        <p className="text-xs text-destructive">{t("product.outOfStock")}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="outline"
                        size="icon"
                        className="size-9 rounded-full"
                        onClick={() => setQty(product.id, qty - 1)}
                        aria-label={t("customer.browse.removeOne").replace("{name}", productName)}
                      >
                        <Minus className="size-4" aria-hidden="true" />
                      </Button>
                      <span className="w-6 text-center font-semibold tabular-nums">{qty}</span>
                      <Button
                        variant="outline"
                        size="icon"
                        className="size-9 rounded-full"
                        onClick={() => setQty(product.id, qty + 1)}
                        disabled={!isProductInStock(product.id)}
                        aria-label={t("customer.browse.addOne").replace("{name}", productName)}
                      >
                        <Plus className="size-4" aria-hidden="true" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-9 text-muted-foreground"
                        onClick={() => setQty(product.id, 0)}
                        aria-label={t("customer.browse.deleteItem").replace("{name}", productName)}
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {lines.length > 0 && (
          <div className="flex flex-col gap-3 border-t border-border p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <dl className="flex flex-col gap-1 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">{t("cart.subtotal")}</dt>
                <dd>
                  <Price amount={subtotal} />
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">
                  {t("cart.delivery")} ({storeIds.length}{" "}
                  {t(storeIds.length === 1 ? "cart.store" : "cart.stores")},{" "}
                  {DEMO_DISTANCE_KM} km {t("cart.estimatedEach")})
                </dt>
                <dd>
                  <Price amount={deliveryFee} />
                </dd>
              </div>
              <div className="flex justify-between border-t border-border pt-2 text-base">
                <dt className="font-semibold">{t("cart.total")}</dt>
                <dd>
                  <Price amount={total} className="text-base" />
                </dd>
              </div>
            </dl>
            <p className="text-right text-xs text-muted-foreground">
              {t("orders.referenceValue")}: {formatPi(total * displayRate)}
            </p>

            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Wallet className="size-4" aria-hidden="true" />
              {t("cart.balance")}: <Price amount={balance} />
            </p>

            {(error || shortfall) && (
              <p role="alert" className="rounded-lg bg-warning px-3 py-2 text-sm text-warning-foreground">
                {error ?? t("customer.lowBalance")}
              </p>
            )}

            <div className="flex gap-2">
              <Button variant="outline" onClick={clearCart} className="flex-1">
                {t("customer.clear")}
              </Button>
              {shortfall ? (
                <Button onClick={topUp} className="flex-[2] bg-[#593B8B] text-white hover:bg-[#4b3075]">
                  {t("cart.addPi").replace("{amount}", String(TOP_UP_AMOUNT))}
                </Button>
              ) : (
                <Button
                  onClick={handleCheckout}
                  disabled={!configReady || !rateLock}
                  className="flex-[2] bg-[#593B8B] text-white hover:bg-[#4b3075]"
                >
                  {t("cart.pay")} <Price amount={total} /> Test-Pi
                </Button>
              )}
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
