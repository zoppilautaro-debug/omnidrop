"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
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
  getDeliveryEstimate,
  getStore,
  TOP_UP_AMOUNT,
  getProduct,
  type Coordinates,
} from "@/lib/omnidrop/data";
import { useOmnidrop, type PiCheckoutResult } from "@/lib/omnidrop/store";
import { isNativeApp } from "@/lib/omnidrop/native-app";
import { cancelPurchase, takeToPay, type PendingPurchase, type PurchaseSelection } from "@/lib/omnidrop/checkout-handoff";
import { MainnetNotice } from "@/components/omnidrop/mainnet-notice";
import { OmniBackButton } from "@/components/omnidrop/omni-back-button";
import { Price } from "@/components/omnidrop/price";
import { formatKm, formatPi } from "@/lib/currency-context";
import { useOmniNavigation } from "@/contexts/omnidrop-navigation-context";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import { calculateRiderFee } from "@/lib/omnidrop/financials";
import { freeDeliveryMinimumPi, roundPi } from "@/lib/omnidrop/pricing";
import { StoreStatus } from "./store-hours";
import { FoodPhoto } from "./store-menu";
import { getProductPhoto, getStoreTheme } from "@/lib/omnidrop/category-theme";
import { useTranslation } from "@/lib/i18n";
import {
  useMerchantOperations,
  type MerchantPromotion,
} from "@/contexts/merchant-operations-context";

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
  deliveryAddress,
  onDeliveryAddressChange,
  deliveryPoint,
  pointField,
  customerPhone = "",
  phoneField,
  handoff,
  purchase,
  onPurchaseChanged,
  onPurchaseEnded,
  selectedPromotion,
  onRemovePromotion,
  availablePromotions = [],
  onSelectPromotion,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPlaced: () => void;
  deliveryAddress: string;
  onDeliveryAddressChange: (address: string) => void;
  /** Point confirmed on the map for that address: without it there is no fee and no payment. */
  deliveryPoint: Coordinates | null;
  /** Button that opens the map, drawn by the customer view (shared with Mandados). */
  pointField?: ReactNode;
  /** F6.3: optional phone for the rider ("" none, null typed but invalid). */
  customerPhone?: string | null;
  /** F6.3: the phone field, drawn by the customer view (shared with Mandados). */
  phoneField?: ReactNode;
  /** Etapa 2B, in the Android app: "Pay" sends the cart to Pi Browser. Without it, the app only explains where to pay. */
  handoff?: { send: (selection: PurchaseSelection) => Promise<boolean>; notice: ReactNode; ready: boolean };
  /** Etapa 2B, in Pi Browser: a purchase put together in the app, alone on the screen. It is read, paid or cancelled, not edited. */
  purchase?: PendingPurchase;
  /** The app changed it after it was opened here: show what it is now. */
  onPurchaseChanged?: () => void;
  /** Cancelled, or paid and still being verified: what to say. Paid with its orders is onPlaced. */
  onPurchaseEnded?: (message: string) => void;
  selectedPromotion: MerchantPromotion | null;
  onRemovePromotion: () => void;
  /** Approved promotions of the stores in the cart (titles already localized). */
  availablePromotions?: MerchantPromotion[];
  /** Applies or switches the promotion in one tap. */
  onSelectPromotion?: (promotionId: string) => void;
}) {
  const {
    cart: ownCart,
    setQty,
    clearCart,
    checkout,
    checkoutWithPi,
    realPiPayments,
    mainnetExploring,
    requestQuote,
    balance,
    omni,
    topUp,
  } = useOmnidrop();
  const cart = purchase
    ? Object.fromEntries(purchase.selection.items.map(({ productId, qty }) => [productId, qty]))
    : ownCart;
  const { config, ready: configReady, isActorActive } = usePlatformConfig();
  const { products, getStoreDetails, getProductImage, isProductInStock, isStorePaused } = useMerchantOperations();
  const { t } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  /** Waiting for the server quote (Bloque 4C). */
  const [submitting, setSubmitting] = useState(false);
  /** OmniDrop for Android has no Pi SDK: Test-Pi is paid in Pi Browser. */
  const payElsewhere = realPiPayments && isNativeApp();
  const noPayment = mainnetExploring || (payElsewhere && !handoff);
  /** Taps on "Pay" where it cannot be paid: Mainnet (R6 allows no order) and the Android app. */
  const [mainnetAttempts, setMainnetAttempts] = useState(0);
  const alertRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (open && error) alertRef.current?.scrollIntoView({ block: "nearest" });
  }, [open, error]);

  /** Bloque 6B: a real Pi payment in progress (one at a time). */
  const payingRef = useRef(false);
  const { setHold, holdPrompt } = useOmniNavigation();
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

  // Sold-out products or a store paused by saturation block paying.
  const unavailable = (id: string) => !isActorActive(id) || isStorePaused(id);
  const blockedLines = lines.filter(
    ({ product }) => !isProductInStock(product.id) || unavailable(product.storeId),
  );
  /** A product of the purchase that this device does not know: what is shown would not be what is paid. */
  const incomplete = purchase !== undefined && lines.length !== purchase.selection.items.length;
  const storeIds = Array.from(new Set(lines.map((l) => l.product.storeId)));
  const subtotal = lines.reduce((sum, l) => sum + l.product.price * l.qty, 0);
  // Same distance and fee per store that checkout saves in the order.
  const storeDeliveries = storeIds.map((storeId) => {
    const store = getStoreDetails(storeId) ?? getStore(storeId);
    const estimate = store && deliveryPoint ? getDeliveryEstimate(store, "bike", deliveryPoint) : null;
    return {
      storeId,
      name: store?.name ?? storeId,
      estimate,
      fee: estimate ? calculateRiderFee(estimate.distanceKm, config) : 0,
    };
  });
  const feeForStore = (storeId: string) =>
    storeDeliveries.find((item) => item.storeId === storeId)?.fee ?? 0;
  const deliveryFee = storeDeliveries.reduce((sum, item) => sum + item.fee, 0);
  // Same rule as checkout: a promotion on one product discounts only that product.
  const promotionStoreSubtotal = selectedPromotion
    ? lines
        .filter(
          (line) =>
            line.product.storeId === selectedPromotion.storeId &&
            (!selectedPromotion.targetProductId || line.product.id === selectedPromotion.targetProductId),
        )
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
  /** Purchase a free-delivery promotion of this store needs, for this address. */
  const freeDeliveryFrom = (storeId: string) =>
    freeDeliveryMinimumPi(feeForStore(storeId) || config.riderBaseFeePi, config.platformCommissionPercent);
  // R3: $OMNI coupons are not applied to real Pi payments (the server cannot verify them).
  let couponsAvailable = realPiPayments ? 0 : (omni.benefits.customer?.freeDeliveryCoupons ?? 0);
  const deliveryDue = storeIds.reduce((due, storeId) => {
    const promotionCoversDelivery =
      selectedPromotion?.kind === "free_delivery" &&
      selectedPromotion.storeId === storeId &&
      roundPi(
        lines
          .filter((line) => line.product.storeId === storeId)
          .reduce((sum, line) => sum + line.product.price * line.qty, 0),
      ) >= freeDeliveryFrom(storeId);
    if (promotionCoversDelivery) return due;
    if (couponsAvailable > 0) {
      couponsAvailable -= 1;
      return due;
    }
    return due + feeForStore(storeId);
  }, 0);
  const total = Math.max(0, subtotal - promoDiscount + deliveryDue);
  // Bloque 6B: a real Pi payment does not use the simulated balance.
  const shortfall = !realPiPayments && !mainnetExploring && total > balance;
  const displayRate = rateLock?.rate ?? config.piExchangeRate;
  const secondsRemaining = rateLock
    ? Math.max(0, Math.ceil((rateLock.expiresAt - clockNow) / 1000))
    : RATE_LOCK_DURATION_MS / 1000;
  const rateLockMessage = t("cart.rateLock").split("{time}");

  /** Why the server refused the quote, in the customer's words. */
  function quoteRefusal(reason: string): string {
    switch (reason) {
      case "promotion_unavailable":
        return t("ui.cartSheet.theSelectedPromotionIsNoLongerActive");
      case "product_unavailable":
        return t("ui.cartSheet.aProductInYourCartIsNo");
      case "availability_unavailable":
        return t("cart.availabilityFailed");
      case "store_paused":
        return t("ui.cartSheet.aStoreInYourCartIsPaused");
      default:
        return t("ui.cartSheet.theOrderCouldNotBeQuoted");
    }
  }

  /** Bloque 6B: what happened with a real Pi payment, in the customer's words. */
  function piPaymentMessage(result: Extract<PiCheckoutResult, { ok: false }>): string {
    const reason = result.reason;
    if (reason === "verification_pending" && result.paymentId) {
      return t("ui.cartSheet.paymentReceivedWeReVerifyingYourOrder", { value1: result.paymentId });
    }
    if (reason === "checkout_invalid") {
      return t("cart.splitCheckoutFailed");
    }
    if (reason === "pi_sdk_unavailable") {
      return t("ui.cartSheet.openOmniDropInPiBrowserToPay");
    }
    if (reason === "pi_api_key_missing" || reason === "payments_disabled") {
      return t("ui.cartSheet.piPaymentsAreNotActiveOnThe");
    }
    if (result.cancelled && (reason === "cancelled" || reason === "payment_cancelled")) {
      return t("ui.cartSheet.paymentCancelledNoOrderWasCreatedAnd");
    }
    if (result.cancelled) {
      return t("ui.cartSheet.paymentWasNotApprovedCheckThePrice");
    }
    if (result.stage === "completion") {
      return t("ui.cartSheet.paymentConfirmationPendingKeepTheOperationID");
    }
    return t("ui.cartSheet.paymentCouldNotBeCompletedCheckYour");
  }

  async function handleCheckout() {
    if (noPayment) return setMainnetAttempts((count) => count + 1);
    if (submitting || payingRef.current) return;
    // R9: locked from the first tap (before the quote), so a double tap starts one payment.
    payingRef.current = true;
    // NAV-3: Back, × and the backdrop wait too. A payment always ends
    // (completed, cancelled, error or timeout), and that frees the cart.
    setHold("cart", "block");
    let placed = false;
    try {
      placed = await runCheckout();
    } finally {
      payingRef.current = false;
      setHold("cart", null);
    }
    if (!placed) return;
    // Orders takes the cart's place in the history: no entry added without a tap.
    onPlaced();
    onOpenChange(false);
  }

  /** True when the orders were placed. */
  async function runCheckout(): Promise<boolean> {
    if (!deliveryAddress.trim()) {
      setError(t("cart.addressRequired"));
      return false;
    }
    if (!deliveryPoint) {
      setError(t("customer.point.required"));
      return false;
    }
    if (customerPhone === null) {
      setError(
        t("ui.cartSheet.checkThePhoneOnlyTheNumber6"),
      );
      return false;
    }
    if (!configReady) {
      setError(t("cart.rateLoading"));
      return false;
    }

    if (purchase?.selection.promotionId && !selectedPromotion) {
      setError(t("ui.cartSheet.theSelectedPromotionIsNoLongerActive"));
      return false;
    }
    const selection = {
      address: deliveryAddress,
      deliveryCoordinates: deliveryPoint,
      ...(selectedPromotion ? { promotionId: selectedPromotion.id } : {}),
    };
    if (handoff) {
      setSubmitting(true);
      const sent = await handoff.send({
        ...selection,
        items: lines.map(({ product, qty }) => ({ productId: product.id, qty })),
        ...(customerPhone ? { customerPhone } : {}),
      });
      setSubmitting(false);
      setError(sent ? null : t("handoff.failed"));
      return false;
    }

    // Bloque 4C: with cloud sync the server prices the cart first (catalog,
    // promotion validity by its clock, delivery fees, 15-minute Rate Lock).
    // Without sync, or if the server cannot price it, checkout stays local.
    setSubmitting(true);
    let quote: Awaited<ReturnType<typeof requestQuote>>;
    try {
      if (purchase) {
        // One quote per purchase, whichever tab or retry asks for it.
        const taken = await takeToPay(purchase, () => requestQuote({ ...selection, cart }));
        if (!("status" in taken)) {
          if (taken.reason === "changed") onPurchaseChanged?.();
          setError(t(taken.reason === "payment_in_progress" || taken.reason === "already_paid" ? "handoff.paying" : "handoff.failed"));
          return false;
        }
        quote = taken;
      } else {
        quote = await requestQuote(selection);
      }
    } finally {
      setSubmitting(false);
    }
    if (quote.status === "rejected") {
      setError(quoteRefusal(quote.reason));
      return false;
    }

    // Bloque 6B: on the Pi Testnet deploy the cart is paid with real Pi,
    // always against the server quote; the simulated balance is not used.
    if (realPiPayments) {
      if (quote.status !== "ok") {
        setError(
          t("ui.cartSheet.theServerCouldNotQuoteTheOrder"),
        );
        return false;
      }
      setRateLock({ rate: quote.piExchangeRate, expiresAt: quote.expiresAt });
      setClockNow(Date.now());
      setError(null);
      setSubmitting(true);
      let paid: PiCheckoutResult;
      try {
        paid = await checkoutWithPi(quote.piExchangeRate, {
          address: deliveryAddress,
          deliveryCoordinates: deliveryPoint,
          ...(customerPhone ? { customerPhone } : {}),
          ...(selectedPromotion ? { promotionId: selectedPromotion.id } : {}),
          quoteId: quote.quoteId,
          ...(purchase ? { cart } : {}),
        });
      } finally {
        setSubmitting(false);
      }
      if (!paid.ok) {
        const message = piPaymentMessage(paid);
        if (paid.reason === "verification_pending" && onPurchaseEnded) onPurchaseEnded(message);
        else setError(message);
        return false;
      }
      return true;
    }

    const currentTime = Date.now();
    const activeRateLock =
      quote.status === "ok"
        ? // The server's rate and Rate Lock win.
          { rate: quote.piExchangeRate, expiresAt: quote.expiresAt }
        : !rateLock || currentTime >= rateLock.expiresAt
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
      deliveryCoordinates: deliveryPoint,
      ...(customerPhone ? { customerPhone } : {}),
      ...(selectedPromotion ? { promotionId: selectedPromotion.id } : {}),
      ...(quote.status === "ok" ? { quoteId: quote.quoteId } : {}),
    });
    if (!result.ok) {
      setError(t("cart.splitCheckoutFailed"));
      return false;
    }
    setError(null);
    return true;
  }

  async function cancelThisPurchase() {
    if (!purchase || payingRef.current) return;
    setSubmitting(true);
    const reason = await cancelPurchase(purchase.id);
    setSubmitting(false);
    if (reason === null) onPurchaseEnded?.(t("handoff.cancelled"));
    else setError(t(reason === "payment_in_progress" || reason === "already_paid" ? "handoff.paying" : "handoff.failed"));
  }

  return (
    <>
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        closeLabel={t("picker.close")}
        // The payment screen highlights no button ("Cancel" is the first one).
        onOpenAutoFocus={purchase ? (event) => event.preventDefault() : undefined}
        className={purchase
          ? // Everything around it is covered too: no store behind.
            "mx-auto flex h-dvh max-w-md flex-col gap-0 border-0 p-0 shadow-[0_0_0_100vmax_var(--background)] data-[state=open]:animate-none [&>button]:hidden"
          : "mx-auto flex max-h-[90dvh] max-w-md flex-col gap-0 overflow-hidden rounded-t-3xl border-0 p-0 [&>button]:text-white rtl:[&>button]:left-4 rtl:[&>button]:right-auto"}
      >
        <SheetHeader className="shrink-0 flex-row items-center gap-3 border-b-2 border-pi-gold-400/50 bg-linear-to-b from-pi-violet-900 to-pi-violet-700 px-4 py-3 pe-12 text-start text-white">
          {purchase
            // eslint-disable-next-line @next/next/no-img-element -- local static logo
            ? <img src="/logo-omnidrop.png" alt="" width={48} height={48} className="size-12 shrink-0 rounded-full border border-pi-gold-400/60" />
            : <OmniBackButton />}
          <div className="min-w-0">
            <SheetTitle className="text-lg font-extrabold text-white">{purchase ? "OmniDrop" : t("cart.title")}</SheetTitle>
            <SheetDescription className="text-white/85">
              {purchase ? t("handoff.ready") : storeIds.length > 1
                ? t("cart.separateOrders").replace("{count}", String(storeIds.length))
                : mainnetExploring ? "" : t("cart.review")}
            </SheetDescription>
            {holdPrompt === "block" && (
              <p role="alert" className="mt-1 text-sm font-semibold text-pi-gold-400">{t("nav.payingHold")}</p>
            )}
          </div>
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
          <div
            role="status"
            aria-live="off"
            className="mb-3 rounded-xl border border-pi-violet-100 bg-pi-violet-50 px-3 py-2 text-xs text-pi-violet-700 dark:border-[#154036]/50 dark:bg-[#154036]/20 dark:text-[#D5E8E1]"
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

          {storeIds.filter(unavailable).map(id => (
            <div key={id} className="mb-3 space-y-2 rounded-xl border p-3 text-sm">
              <strong>{getStoreDetails(id)?.name}</strong>
              <StoreStatus storeId={id} />
              {!purchase && <Button type="button" variant="outline" className="h-auto min-h-11 w-full whitespace-normal" onClick={() => {
                for (const { product } of lines) if (product.storeId === id) setQty(product.id, 0);
                if (selectedPromotion?.storeId === id) onRemovePromotion();
                setError(null);
              }}>
                {t("cart.removeStoreItems")}
              </Button>}
            </div>
          ))}
          {lines.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground">{t("cart.empty")}</p>
          ) : (
            <ul className="mb-4 flex flex-col gap-2">
              {lines.map(({ product, qty }) => {
                const productName = product.id.startsWith("custom-")
                  ? product.name
                  : t(`customer.catalog.products.${product.id}.name`);
                const store = getStoreDetails(product.storeId);
                return (
                  <li key={product.id} className="flex gap-3 rounded-2xl border border-border bg-card p-2.5 shadow-sm">
                    {store && (
                      <FoodPhoto
                        photo={getProductPhoto(product.id, store.id, store.icon)}
                        src={getProductImage(product.id)}
                        theme={getStoreTheme(store.icon)}
                        width={160}
                        height={160}
                        className="size-16 shrink-0 rounded-xl"
                        iconClassName="size-6"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="font-bold leading-snug text-pi-violet-900 [overflow-wrap:anywhere]">{productName}</p>
                      <p className="text-xs text-muted-foreground">{store?.name}</p>
                      {!isProductInStock(product.id) && (
                        <p className="text-xs font-bold text-destructive">
                          {t("ui.cartSheet.soldOut")}
                        </p>
                      )}
                      {unavailable(product.storeId) && <StoreStatus storeId={product.storeId} />}
                      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                        <Price stacked amount={product.price * qty} className="text-base leading-tight text-pi-violet-700" />
                        {purchase ? <span className="shrink-0 font-semibold tabular-nums">× {qty}</span> : <div className="flex items-center gap-1">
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
                            disabled={!isProductInStock(product.id) || unavailable(product.storeId)}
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
                        </div>}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {lines.length > 0 && (
            <div className="mb-3 flex flex-col gap-3">
              <label className="text-sm font-semibold">
                {t("customer.profile.deliveryAddress")}
                {purchase ? <span className="mt-1 block font-normal [overflow-wrap:anywhere]">{deliveryAddress}</span> : <input
                  value={deliveryAddress}
                  onChange={(event) => onDeliveryAddressChange(event.target.value)}
                  maxLength={160}
                  placeholder={t("customer.profile.addressPlaceholder")}
                  className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-3 text-sm font-normal"
                />}
              </label>
              {pointField}
              {phoneField}
              {purchase?.selection.customerPhone && (
                <p dir="ltr" className="text-sm font-semibold rtl:text-right">{purchase.selection.customerPhone}</p>
              )}
              {selectedPromotion && (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-pi-gold-400/60 bg-pi-gold-100 p-3 text-sm">
                  <span className="min-w-0">
                    <span className="block font-semibold text-pi-violet-700">
                      {t(selectedPromotion.title)}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {selectedPromotion.kind === "discount"
                        ? `${t("common.percentOff").replace("{pct}", String(selectedPromotion.discountPercent))} · `
                        : `${t("customer.promotions.freeDelivery")} ≥ π ${formatPi(freeDeliveryFrom(selectedPromotion.storeId))} · `}
                      {selectedPromotion.targetProductName
                        ? `${selectedPromotion.targetProductName} · `
                        : ""}
                      {getStoreDetails(selectedPromotion.storeId)?.name}
                    </span>
                  </span>
                  {!purchase && <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={onRemovePromotion}
                    className="shrink-0"
                  >
                    {t("cart.removePromotion")}
                  </Button>}
                </div>
              )}
              {onSelectPromotion &&
                availablePromotions.some((promotion) => promotion.id !== selectedPromotion?.id) && (
                  <div className="flex flex-col gap-1.5 rounded-xl border border-dashed border-pi-gold-400/70 p-2.5 text-sm">
                    <p className="text-xs font-semibold text-pi-violet-700">
                      {t("ui.cartSheet.promotionsAvailableForYourCart")}
                    </p>
                    {availablePromotions
                      .filter((promotion) => promotion.id !== selectedPromotion?.id)
                      .map((promotion) => (
                        <div key={promotion.id} className="flex items-center justify-between gap-2">
                          <span className="min-w-0">
                            <span className="block font-medium leading-snug">{t(promotion.title)}</span>
                            <span className="block text-xs text-muted-foreground">
                              {promotion.kind === "discount"
                                ? t("common.percentOff").replace("{pct}", String(promotion.discountPercent))
                                : `${t("customer.promotions.freeDelivery")} ≥ π ${formatPi(freeDeliveryFrom(promotion.storeId))}`}
                              {" · "}
                              {getStoreDetails(promotion.storeId)?.name}
                            </span>
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => onSelectPromotion(promotion.id)}
                            className="shrink-0 border-pi-violet-700 text-pi-violet-700"
                          >
                            {selectedPromotion
                              ? t("ui.cartSheet.switch")
                              : t("ui.cartSheet.apply")}
                          </Button>
                        </div>
                      ))}
                  </div>
                )}
              {selectedPromotion && !storeIds.includes(selectedPromotion.storeId) && (
                <p ref={alertRef} role="alert" className="[overflow-wrap:anywhere] rounded-lg bg-warning px-3 py-2 text-xs text-warning-foreground">
                  {t("cart.promotionStoreRequired")}
                </p>
              )}
            </div>
          )}
          {lines.length > 0 && (
            <div className="mt-3 flex flex-col gap-3 border-t border-border pt-3">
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
                    {deliveryPoint ? <Price amount={deliveryDue} /> : "—"}
                  </dd>
                </div>
                {storeDeliveries.map((item) => item.estimate && (
                  <div
                    key={item.storeId}
                    className="flex justify-between gap-3 text-xs text-muted-foreground"
                  >
                    <dt className="min-w-0">
                      {item.name} · {formatKm(item.estimate.distanceKm)} km
                    </dt>
                    <dd className="shrink-0 text-right">
                      {t("ui.cartSheet.estimatedDeliveryValue1Min", { value1: item.estimate.totalMinutes })}
                    </dd>
                  </div>
                ))}
                {/* Multi-store cart: one independent order per store (Bloque 4B). */}
                {storeIds.length > 1 && (
                  <p
                    role="note"
                    className="rounded-lg border border-pi-gold-400/60 bg-pi-gold-100 px-3 py-2 text-xs font-medium text-pi-violet-900"
                  >
                    {t("ui.cartSheet.value1IndependentOrdersWillBeCreatedOne", { value1: storeIds.length })}
                    {realPiPayments && ` ${t("ui.cartSheet.everythingIsPaidTogetherInOnePi")}`}
                  </p>
                )}
                {promoDiscount > 0 && (
                  <div className="flex justify-between gap-3 text-pi-violet-700">
                    <dt>{t("cart.promotionDiscount")}</dt>
                    <dd className="shrink-0 text-right">-<Price amount={promoDiscount} /></dd>
                  </div>
                )}
                {realPiPayments && (omni.benefits.customer?.freeDeliveryCoupons ?? 0) > 0 && (
                  <p className="text-xs font-semibold text-stone-700">
                    {t("ui.cartSheet.youKeepYourOMNICouponsTheyDo")}
                  </p>
                )}
                {!realPiPayments && (omni.benefits.customer?.freeDeliveryCoupons ?? 0) > 0 && (
                  <p className="text-xs text-pi-violet-700">
                    {t("cart.freeDeliveryRewards")
                      .replace(
                        "{count}",
                        String(omni.benefits.customer?.freeDeliveryCoupons ?? 0),
                      )}
                  </p>
                )}
              </dl>
              <p className="text-right text-xs text-muted-foreground">
                {t("orders.referenceValue")}: {formatPi(total * displayRate)}
              </p>

              {handoff ? null : noPayment ? (
                <MainnetNotice attempts={mainnetAttempts} native={payElsewhere} />
              ) : realPiPayments ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Wallet className="size-4 shrink-0" aria-hidden="true" />
                  {t("ui.cartSheet.piTestnetTestWallet")}
                </p>
              ) : (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Wallet className="size-4" aria-hidden="true" />
                  {t("ui.cartSheet.simulatedBalance")}: <Price amount={balance} />
                </p>
              )}

              <p className="text-xs text-muted-foreground">
                {t("ui.cartSheet.omniPromotionalPointsRedeemForPerksNot")}
              </p>

              {(error || shortfall) && (
                <p ref={alertRef} role="alert" className="[overflow-wrap:anywhere] rounded-lg bg-warning px-3 py-2 text-sm text-warning-foreground">
                  {error ?? t("customer.lowBalance")}
                </p>
              )}

              {(blockedLines.length > 0 || incomplete) && (
                <p role="alert" className="rounded-lg border border-pi-gold-400 bg-pi-gold-100 px-3 py-2 text-xs font-semibold text-pi-gold-700">
                  {t("ui.cartSheet.someItemsAreSoldOutOrFrom")}
                </p>
              )}
            </div>
          )}
        </div>

        {lines.length > 0 && (
          <div className="shrink-0 border-t border-stone-200 bg-white px-4 pt-2 pb-[calc(0.5rem+var(--omni-bottom-safe))]">
            {handoff?.notice}
            <dl className="mb-2">
              <div className="flex items-center justify-between gap-3">
                <dt className="font-bold text-stone-900">{t("cart.total")}</dt>
                <dd className="shrink-0 text-right">
                  <Price amount={total} className="text-lg font-extrabold text-pi-violet-700" />
                </dd>
              </div>
            </dl>
            <div className={purchase ? "flex flex-col-reverse gap-2" : "flex gap-2"}>
              <Button
                variant="outline"
                disabled={purchase !== undefined && submitting}
                onClick={() => {
                  if (purchase) return void cancelThisPurchase();
                  clearCart();
                  onRemovePromotion();
                }}
                // Bloque 6C-fix: explicit high-contrast colors (no theme tokens).
                className="h-auto min-h-10 flex-1 whitespace-normal border border-stone-300 bg-white font-semibold text-stone-900 hover:bg-stone-100 hover:text-stone-900 dark:border-stone-300 dark:bg-white dark:text-stone-900 dark:hover:bg-stone-100"
              >
                {t(purchase ? "handoff.cancelBack" : "customer.clear")}
              </Button>
              {shortfall ? (
                <Button onClick={topUp} className="flex-[2] border border-pi-gold-400 bg-pi-violet-700 text-white hover:bg-pi-violet-600">
                  {t("cart.addPi").replace("{amount}", String(TOP_UP_AMOUNT))}
                </Button>
              ) : (
                <Button
                  onClick={() => void handleCheckout()}
                  disabled={!noPayment && (!configReady || !rateLock || !deliveryPoint || blockedLines.length > 0 || incomplete || submitting || handoff?.ready === false)}
                  aria-busy={submitting}
                  // Bloque 6C-fix: white text on solid dark forest green, explicit colors
                  // (no theme tokens), also while processing or disabled.
                  className={`h-auto ${purchase ? "min-h-14 py-3 text-lg" : "min-h-10"} flex-[2] flex-wrap whitespace-normal bg-[#143d2b] font-semibold text-white shadow-md hover:bg-[#1b5139] disabled:bg-[#1b5139] disabled:text-white/90 disabled:opacity-100 dark:bg-[#143d2b] dark:text-white dark:hover:bg-[#1b5139]`}
                >
                  {submitting && realPiPayments && !handoff ? (
                    t("ui.cartSheet.processingPiPayment")
                  ) : (
                    t(purchase ? "handoff.payWithPi" : "cart.pay")
                  )}
                </Button>
              )}
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
    </>
  );
}
