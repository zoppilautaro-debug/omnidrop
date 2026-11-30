"use client";

import { useEffect, useRef, useState } from "react";
import { Copy, Minus, Plus, Trash2, Users, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  DEMO_DISTANCE_KM,
  getDeliveryEstimate,
  getStore,
  TOP_UP_AMOUNT,
  formatPi,
  getProduct,
} from "@/lib/omnidrop/data";
import { useOmnidrop } from "@/lib/omnidrop/store";
import { Price } from "@/components/omnidrop/price";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import { calculateRiderFee } from "@/lib/omnidrop/financials";
import { useTranslation } from "@/lib/i18n";
import {
  useMerchantOperations,
  type MerchantPromotion,
} from "@/contexts/merchant-operations-context";
import { QRCodeSVG } from "qrcode.react";

const RATE_LOCK_DURATION_MS = 15 * 60 * 1000;
const SPLIT_BILL_STORAGE_KEY = "omnidrop_split_bill_v1";

interface SplitBillPlan {
  id: string;
  total: number;
  participants: number;
  paidParticipants: number[];
  createdAt: number;
  confirmedAt?: number;
}

function splitAmounts(total: number, participants: number): number[] {
  const totalCents = Math.round(total * 100);
  const baseCents = Math.floor(totalCents / participants);
  const extraCents = totalCents % participants;
  return Array.from(
    { length: participants },
    (_, index) => (baseCents + (index < extraCents ? 1 : 0)) / 100,
  );
}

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
  deliveryAddress,
  onDeliveryAddressChange,
  selectedPromotion,
  onRemovePromotion,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPlaced: () => void;
  deliveryAddress: string;
  onDeliveryAddressChange: (address: string) => void;
  selectedPromotion: MerchantPromotion | null;
  onRemovePromotion: () => void;
}) {
  const {
    cart,
    setQty,
    clearCart,
    checkout,
    balance,
    omni,
    topUp,
  } = useOmnidrop();
  const { config, ready: configReady } = usePlatformConfig();
  const { products, getStoreDetails, isProductInStock, isStorePaused } = useMerchantOperations();
  const { t, language } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  const [rateLock, setRateLock] = useState<RateLock | null>(null);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [splitOpen, setSplitOpen] = useState(false);
  const [splitParticipantCount, setSplitParticipantCount] = useState(2);
  const [splitPlan, setSplitPlan] = useState<SplitBillPlan | null>(null);
  const [splitMessage, setSplitMessage] = useState<string | null>(null);
  const [splitStorageError, setSplitStorageError] = useState(false);
  const [shareLink, setShareLink] = useState("");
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

  // Sold-out products or a store paused by saturation block paying.
  const blockedLines = lines.filter(
    ({ product }) => !isProductInStock(product.id) || isStorePaused(product.storeId),
  );
  const storeIds = Array.from(new Set(lines.map((l) => l.product.storeId)));
  const subtotal = lines.reduce((sum, l) => sum + l.product.price * l.qty, 0);
  // Same distance and fee per store that checkout saves in the order.
  const storeDeliveries = storeIds.map((storeId) => {
    const store = getStoreDetails(storeId) ?? getStore(storeId);
    const estimate = store ? getDeliveryEstimate(store, "bike", deliveryAddress) : null;
    const distanceKm = estimate?.distanceKm ?? DEMO_DISTANCE_KM;
    return {
      storeId,
      name: store?.name ?? storeId,
      distanceKm,
      totalMinutes: estimate?.totalMinutes ?? null,
      fee: calculateRiderFee(distanceKm, config),
    };
  });
  const feeForStore = (storeId: string) =>
    storeDeliveries.find((item) => item.storeId === storeId)?.fee ?? 0;
  const deliveryFee = storeDeliveries.reduce((sum, item) => sum + item.fee, 0);
  const promotionStoreSubtotal = selectedPromotion
    ? lines
        .filter((line) => line.product.storeId === selectedPromotion.storeId)
        .reduce((sum, line) => sum + line.product.price * line.qty, 0)
    : 0;
  const promoDiscount =
    selectedPromotion?.kind === "discount"
      ? Math.round(
          (promotionStoreSubtotal * (selectedPromotion.discountPercent ?? 0)) /
            100 *
            100,
        ) / 100
      : 0;
  let couponsAvailable = omni.benefits.customer?.freeDeliveryCoupons ?? 0;
  const deliveryDue = storeIds.reduce((due, storeId) => {
    const promotionCoversDelivery =
      selectedPromotion?.kind === "free_delivery" &&
      selectedPromotion.storeId === storeId;
    if (promotionCoversDelivery) return due;
    if (couponsAvailable > 0) {
      couponsAvailable -= 1;
      return due;
    }
    return due + feeForStore(storeId);
  }, 0);
  const total = Math.max(0, subtotal - promoDiscount + deliveryDue);
  const shortfall = total > balance;
  const displayRate = rateLock?.rate ?? config.piExchangeRate;
  const secondsRemaining = rateLock
    ? Math.max(0, Math.ceil((rateLock.expiresAt - clockNow) / 1000))
    : RATE_LOCK_DURATION_MS / 1000;
  const rateLockMessage = t("cart.rateLock").split("{time}");
  const splitAmountsByParticipant = splitPlan
    ? splitAmounts(splitPlan.total, splitPlan.participants)
    : [];
  const allSplitParticipantsPaid =
    splitPlan !== null &&
    splitPlan.paidParticipants.length === splitPlan.participants;

  useEffect(() => {
    if (!splitPlan) return;
    try {
      window.localStorage.setItem(
        SPLIT_BILL_STORAGE_KEY,
        JSON.stringify(splitPlan),
      );
      setSplitStorageError(false);
    } catch (storageError) {
      console.error("Could not save split-bill demo:", storageError);
      setSplitStorageError(true);
    }
  }, [splitPlan]);

  function beginSplitBill() {
    const id = `SPLIT-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setSplitPlan({
      id,
      total: Math.round(total * 100) / 100,
      participants: splitParticipantCount,
      paidParticipants: [],
      createdAt: Date.now(),
    });
    const url = new URL(window.location.href);
    url.searchParams.set("split", id);
    setShareLink(url.toString());
    setSplitMessage(null);
    setSplitOpen(true);
  }

  function markSplitParticipantPaid(index: number) {
    setSplitPlan((current) => {
      if (!current || current.confirmedAt !== undefined) return current;
      const paidParticipants = current.paidParticipants.includes(index)
        ? current.paidParticipants.filter((participant) => participant !== index)
        : [...current.paidParticipants, index].sort((a, b) => a - b);
      return { ...current, paidParticipants };
    });
  }

  async function copySplitLink() {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard access is unavailable.");
      }
      await navigator.clipboard.writeText(shareLink);
      setSplitMessage(t("cart.splitLinkCopied"));
    } catch (storageError) {
      console.error("Could not copy split-bill link:", storageError);
      setSplitMessage(t("cart.splitLinkCopyFailed"));
    }
  }

  function confirmSplitCheckout() {
    if (!splitPlan || !allSplitParticipantsPaid) {
      setSplitMessage(t("cart.splitAwaitingPayments"));
      return;
    }
    if (shortfall) {
      setSplitMessage(t("cart.splitOrganizerBalanceLow"));
      return;
    }
    if (!deliveryAddress.trim()) {
      setSplitMessage(t("cart.addressRequired"));
      return;
    }
    if (!configReady || !rateLock) {
      setSplitMessage(t("cart.rateLoading"));
      return;
    }
    const result = checkout(rateLock.rate, {
      address: deliveryAddress,
      ...(selectedPromotion ? { promotionId: selectedPromotion.id } : {}),
    });
    if (!result.ok) {
      setSplitMessage(
        language === "es"
          ? t("cart.splitCheckoutFailed")
          : result.message ?? t("cart.splitCheckoutFailed"),
      );
      return;
    }
    setSplitPlan((current) =>
      current ? { ...current, confirmedAt: Date.now() } : current,
    );
    setSplitOpen(false);
    onOpenChange(false);
    onPlaced();
  }

  function handleCheckout() {
    if (!deliveryAddress.trim()) {
      setError(t("cart.addressRequired"));
      return;
    }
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

    const result = checkout(activeRateLock.rate, {
      address: deliveryAddress,
      ...(selectedPromotion ? { promotionId: selectedPromotion.id } : {}),
    });
    if (!result.ok) {
      setError(
        language === "es"
          ? t("cart.splitCheckoutFailed")
          : result.message ?? t("cart.splitCheckoutFailed"),
      );
      return;
    }
    setError(null);
    onOpenChange(false);
    onPlaced();
  }

  return (
    <>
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
          className="mx-4 mt-3 rounded-xl border border-pi-violet-100 bg-pi-violet-50 px-3 py-2.5 text-xs leading-relaxed text-pi-violet-700 dark:border-[#593B8B]/50 dark:bg-[#593B8B]/20 dark:text-[#E9DDF7]"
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
          {lines.length > 0 && (
            <div className="mb-3 flex flex-col gap-3">
              <label className="text-sm font-semibold">
                {t("customer.profile.deliveryAddress")}
                <input
                  value={deliveryAddress}
                  onChange={(event) => onDeliveryAddressChange(event.target.value)}
                  maxLength={160}
                  placeholder={t("customer.profile.addressPlaceholder")}
                  className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-3 text-sm font-normal"
                />
              </label>
              {selectedPromotion && (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-pi-gold-400/60 bg-pi-gold-100 p-3 text-sm">
                  <span className="min-w-0">
                    <span className="block font-semibold text-pi-violet-700">
                      {selectedPromotion.title}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {selectedPromotion.kind === "discount"
                        ? `${selectedPromotion.discountPercent}% OFF · `
                        : `${t("customer.promotions.freeDelivery")} · `}
                      {getStoreDetails(selectedPromotion.storeId)?.name}
                    </span>
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={onRemovePromotion}
                    className="shrink-0"
                  >
                    {t("cart.removePromotion")}
                  </Button>
                </div>
              )}
              {selectedPromotion && !storeIds.includes(selectedPromotion.storeId) && (
                <p role="alert" className="rounded-lg bg-warning px-3 py-2 text-xs text-warning-foreground">
                  {t("cart.promotionStoreRequired")}
                </p>
              )}
            </div>
          )}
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
                        <p className="text-xs font-bold text-destructive">
                          {language === "es" ? "Agotado" : "Sold out"}
                        </p>
                      )}
                      {isStorePaused(product.storeId) && (
                        <p className="text-xs font-semibold text-pi-gold-700">
                          {language === "es"
                            ? "Local pausado temporalmente (no recibe pedidos)"
                            : "Store temporarily paused (not taking orders)"}
                        </p>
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
              <div className="flex justify-between gap-3">
                <dt className="min-w-0 text-muted-foreground">{t("cart.subtotal")}</dt>
                <dd className="shrink-0 text-right">
                  <Price amount={subtotal} />
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="min-w-0 text-muted-foreground">
                  {t("cart.delivery")} ({storeIds.length}{" "}
                  {t(storeIds.length === 1 ? "cart.store" : "cart.stores")})
                </dt>
                <dd className="shrink-0 text-right">
                  {deliveryDue < deliveryFee && (
                    <Price
                      amount={deliveryFee}
                      className="mr-2 text-xs text-muted-foreground line-through"
                    />
                  )}
                  <Price amount={deliveryDue} />
                </dd>
              </div>
              {storeDeliveries.map((item) => (
                <div
                  key={item.storeId}
                  className="flex justify-between gap-3 text-xs text-muted-foreground"
                >
                  <dt className="min-w-0 truncate">
                    {item.name} · {item.distanceKm} km
                  </dt>
                  <dd className="shrink-0 text-right">
                    {item.totalMinutes !== null &&
                      (language === "es"
                        ? `Entrega estimada ~${item.totalMinutes} min`
                        : `Estimated delivery ~${item.totalMinutes} min`)}
                  </dd>
                </div>
              ))}
              {promoDiscount > 0 && (
                <div className="flex justify-between gap-3 text-pi-violet-700">
                  <dt>{t("cart.promotionDiscount")}</dt>
                  <dd className="shrink-0 text-right">-<Price amount={promoDiscount} /></dd>
                </div>
              )}
              {(omni.benefits.customer?.freeDeliveryCoupons ?? 0) > 0 && (
                <p className="text-xs text-pi-violet-700">
                  {t("cart.freeDeliveryRewards")
                    .replace(
                      "{count}",
                      String(omni.benefits.customer?.freeDeliveryCoupons ?? 0),
                    )}
                </p>
              )}
              <div className="mt-1 flex items-center justify-between gap-3 rounded-xl border border-pi-gold-400/60 bg-pi-violet-50 px-3 py-2">
                <dt className="font-bold text-pi-violet-900">{t("cart.total")}</dt>
                <dd className="shrink-0 text-right">
                  <Price amount={total} className="text-lg font-extrabold text-pi-violet-700" />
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

            <div className="rounded-xl border border-border p-3">
              <p className="mb-2 flex items-center gap-2 text-sm font-semibold">
                <Users className="size-4 text-pi-violet-700" aria-hidden="true" />
                {t("cart.splitTitle")}
              </p>
              <div className="flex gap-2">
                <label className="flex flex-1 items-center gap-2 text-sm">
                  <span className="sr-only">{t("cart.splitPeople")}</span>
                  <select
                    value={splitParticipantCount}
                    onChange={(event) =>
                      setSplitParticipantCount(Number(event.target.value))
                    }
                    className="w-full rounded-lg border border-border bg-background px-3 py-2"
                  >
                    {Array.from({ length: 7 }, (_, index) => index + 2).map(
                      (count) => (
                        <option key={count} value={count}>
                          {count} {t("cart.splitPeople")}
                        </option>
                      ),
                    )}
                  </select>
                </label>
                <Button
                  type="button"
                  variant="outline"
                  onClick={beginSplitBill}
                  className="flex-1 border-pi-violet-700 text-pi-violet-700"
                >
                  {t("cart.splitStart")}
                </Button>
              </div>
            </div>

            {blockedLines.length > 0 && (
              <p role="alert" className="rounded-lg border border-pi-gold-400 bg-pi-gold-100 px-3 py-2 text-xs font-semibold text-pi-gold-700">
                {language === "es"
                  ? "Hay productos agotados o de un local pausado. Quitalos para poder pagar."
                  : "Some items are sold out or from a paused store. Remove them to pay."}
              </p>
            )}

            <div className="flex gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  clearCart();
                  onRemovePromotion();
                }}
                className="flex-1"
              >
                {t("customer.clear")}
              </Button>
              {shortfall ? (
                <Button onClick={topUp} className="flex-[2] border border-pi-gold-400 bg-pi-violet-700 text-white hover:bg-pi-violet-600">
                  {t("cart.addPi").replace("{amount}", String(TOP_UP_AMOUNT))}
                </Button>
              ) : (
                <Button
                  onClick={handleCheckout}
                  disabled={!configReady || !rateLock || blockedLines.length > 0}
                  className="flex-[2] border border-pi-gold-400 bg-pi-violet-700 text-white hover:bg-pi-violet-600"
                >
                  {t("cart.pay")} <Price amount={total} /> Test-Pi
                </Button>
              )}
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
    <Dialog open={splitOpen} onOpenChange={setSplitOpen}>
      <DialogContent className="max-h-[90dvh] max-w-sm overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Users className="size-5 text-pi-violet-700" aria-hidden="true" />
            {t("cart.splitTitle")}
          </DialogTitle>
          <DialogDescription>{t("cart.splitDescription")}</DialogDescription>
        </DialogHeader>
        {splitPlan && (
          <div className="flex flex-col gap-3">
            <div className="rounded-xl bg-pi-violet-100 p-3 text-center">
              <p className="text-sm text-muted-foreground">{t("cart.total")}</p>
              <Price amount={splitPlan.total} className="text-2xl font-bold text-pi-violet-700" />
            </div>
            <div className="flex flex-col items-center gap-2 rounded-xl border border-border p-3">
              <QRCodeSVG value={shareLink} size={144} level="M" />
              <p className="break-all text-center text-xs text-muted-foreground">{shareLink}</p>
              <Button type="button" variant="outline" size="sm" onClick={copySplitLink}>
                <Copy className="size-4" aria-hidden="true" />
                {t("cart.splitCopyLink")}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {t("cart.splitDemoNotice")}
            </p>
            <ul className="flex flex-col gap-2">
              {splitAmountsByParticipant.map((amount, index) => {
                const paid = splitPlan.paidParticipants.includes(index);
                return (
                  <li
                    key={index}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border p-2"
                  >
                    <span className="text-sm">
                      {t("cart.splitParticipant").replace(
                        "{number}",
                        String(index + 1),
                      )}
                      {" · "}
                      <Price amount={amount} />
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant={paid ? "default" : "outline"}
                      disabled={splitPlan.confirmedAt !== undefined}
                      onClick={() => markSplitParticipantPaid(index)}
                    >
                      {paid ? t("cart.splitPaid") : t("cart.splitSimulatePay")}
                    </Button>
                  </li>
                );
              })}
            </ul>
            {splitStorageError && (
              <p role="alert" className="text-sm text-destructive">
                {t("cart.splitStorageError")}
              </p>
            )}
            {shortfall && (
              <p role="alert" className="text-sm text-destructive">
                {t("cart.splitOrganizerBalanceLow")}
              </p>
            )}
            {splitMessage && (
              <p role="status" className="rounded-lg bg-pi-violet-100 p-2 text-sm text-pi-violet-700">
                {splitMessage}
              </p>
            )}
            <Button
              type="button"
              disabled={
                !allSplitParticipantsPaid ||
                shortfall ||
                !configReady ||
                !rateLock ||
                blockedLines.length > 0
              }
              onClick={confirmSplitCheckout}
              className="border border-pi-gold-400 bg-pi-violet-700 text-white hover:bg-pi-violet-600"
            >
              {t("cart.splitConfirm")}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
    </>
  );
}
