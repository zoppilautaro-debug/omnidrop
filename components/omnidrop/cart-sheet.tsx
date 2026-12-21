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
  DEMO_DISTANCE_KM,
  getDeliveryEstimate,
  getStore,
  TOP_UP_AMOUNT,
  formatPi,
  getProduct,
} from "@/lib/omnidrop/data";
import { useOmnidrop, type PiCheckoutResult } from "@/lib/omnidrop/store";
import { Price } from "@/components/omnidrop/price";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import { calculateRiderFee } from "@/lib/omnidrop/financials";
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
  customerPhone = "",
  phoneField,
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
  /** F6.3: optional phone for the rider ("" none, null typed but invalid). */
  customerPhone?: string | null;
  /** F6.3: the phone field, drawn by the customer view (shared with Mandados). */
  phoneField?: ReactNode;
  selectedPromotion: MerchantPromotion | null;
  onRemovePromotion: () => void;
  /** Approved promotions of the stores in the cart (titles already localized). */
  availablePromotions?: MerchantPromotion[];
  /** Applies or switches the promotion in one tap. */
  onSelectPromotion?: (promotionId: string) => void;
}) {
  const {
    cart,
    setQty,
    clearCart,
    checkout,
    checkoutWithPi,
    realPiPayments,
    requestQuote,
    balance,
    omni,
    topUp,
  } = useOmnidrop();
  const { config, ready: configReady } = usePlatformConfig();
  const { products, getStoreDetails, isProductInStock, isStorePaused } = useMerchantOperations();
  const { t, language } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  /** Waiting for the server quote (Bloque 4C). */
  const [submitting, setSubmitting] = useState(false);
  /** Bloque 6B: a real Pi payment in progress (one at a time). */
  const payingRef = useRef(false);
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
  // R3: $OMNI coupons are not applied to real Pi payments (the server cannot verify them).
  let couponsAvailable = realPiPayments ? 0 : (omni.benefits.customer?.freeDeliveryCoupons ?? 0);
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
  // Bloque 6B: a real Pi payment does not use the simulated balance.
  const shortfall = !realPiPayments && total > balance;
  const displayRate = rateLock?.rate ?? config.piExchangeRate;
  const secondsRemaining = rateLock
    ? Math.max(0, Math.ceil((rateLock.expiresAt - clockNow) / 1000))
    : RATE_LOCK_DURATION_MS / 1000;
  const rateLockMessage = t("cart.rateLock").split("{time}");

  /** Why the server refused the quote, in the customer's words. */
  function quoteRefusal(reason: string): string {
    const es = language === "es";
    switch (reason) {
      case "promotion_unavailable":
        return es
          ? "La promoción elegida ya no está vigente. Quitala o elegí otra para continuar."
          : "The selected promotion is no longer active. Remove it or pick another one to continue.";
      case "product_unavailable":
        return es
          ? "Un producto del carrito ya no está disponible."
          : "A product in your cart is no longer available.";
      case "store_paused":
        return es
          ? "Un comercio del carrito está en pausa y no toma pedidos ahora."
          : "A store in your cart is paused and not taking orders right now.";
      default:
        return es ? "No se pudo cotizar el pedido." : "The order could not be quoted.";
    }
  }

  /** Bloque 6B: what happened with a real Pi payment, in the customer's words. */
  function piPaymentMessage(result: Extract<PiCheckoutResult, { ok: false }>): string {
    const es = language === "es";
    const reason = result.reason;
    if (reason === "verification_pending" && result.paymentId) {
      return es
        ? `Pago recibido. Estamos verificando tu pedido. Conservá el identificador de operación: ${result.paymentId}. No vuelvas a pagar.`
        : `Payment received. We’re verifying your order. Keep your operation ID: ${result.paymentId}. Do not pay again.`;
    }
    if (reason === "checkout_invalid") {
      return es ? t("cart.splitCheckoutFailed") : result.message ?? t("cart.splitCheckoutFailed");
    }
    if (reason === "pi_sdk_unavailable") {
      return es ? "Abrí OmniDrop en Pi Browser para pagar con Pi." : "Open OmniDrop in Pi Browser to pay with Pi.";
    }
    if (reason === "pi_api_key_missing" || reason === "payments_disabled") {
      return es
        ? "Los pagos con Pi todavía no están activos en el servidor. No se creó ningún pedido."
        : "Pi payments are not active on the server yet. No order was created.";
    }
    if (result.cancelled && (reason === "cancelled" || reason === "payment_cancelled")) {
      return es
        ? "Pago cancelado. No se creó ningún pedido ni se descontó saldo."
        : "Payment cancelled. No order was created and nothing was charged.";
    }
    if (result.cancelled) {
      return es
        ? "No se aprobó el pago. Revisá el precio y la disponibilidad antes de volver a intentar."
        : "Payment was not approved. Check the price and availability before trying again.";
    }
    if (result.stage === "completion") {
      return es
        ? "Pago pendiente de confirmación. Conservá el identificador de operación de tu wallet y consultá a soporte. No vuelvas a pagar."
        : "Payment confirmation pending. Keep the operation ID from your wallet and contact support. Do not pay again.";
    }
    return es ? "No se pudo completar el pago. Revisá tu wallet." : "Payment could not be completed. Check your wallet.";
  }

  async function handleCheckout() {
    if (submitting || payingRef.current) return;
    // R9: locked from the first tap (before the quote), so a double tap starts one payment.
    payingRef.current = true;
    try {
      await runCheckout();
    } finally {
      payingRef.current = false;
    }
  }

  async function runCheckout() {
    if (!deliveryAddress.trim()) {
      setError(t("cart.addressRequired"));
      return;
    }
    if (customerPhone === null) {
      setError(
        language === "es"
          ? "Revisá el teléfono: solo el número (6 a 12 dígitos), sin el prefijo del país. O dejalo vacío."
          : "Check the phone: only the number (6 to 12 digits), without the country prefix. Or leave it empty.",
      );
      return;
    }
    if (!configReady) {
      setError(t("cart.rateLoading"));
      return;
    }

    // Bloque 4C: with cloud sync the server prices the cart first (catalog,
    // promotion validity by its clock, delivery fees, 15-minute Rate Lock).
    // Without sync, or if the server cannot price it, checkout stays local.
    setSubmitting(true);
    let quote: Awaited<ReturnType<typeof requestQuote>>;
    try {
      quote = await requestQuote({
        address: deliveryAddress,
        ...(selectedPromotion ? { promotionId: selectedPromotion.id } : {}),
      });
    } finally {
      setSubmitting(false);
    }
    if (quote.status === "rejected") {
      setError(quoteRefusal(quote.reason));
      return;
    }

    // Bloque 6B: on the Pi Testnet deploy the cart is paid with real Pi,
    // always against the server quote; the simulated balance is not used.
    if (realPiPayments) {
      if (quote.status !== "ok") {
        setError(
          language === "es"
            ? "No se pudo cotizar el pedido con el servidor. Revisá la conexión y volvé a intentar."
            : "The server could not quote the order. Check your connection and try again.",
        );
        return;
      }
      setRateLock({ rate: quote.piExchangeRate, expiresAt: quote.expiresAt });
      setClockNow(Date.now());
      setError(null);
      setSubmitting(true);
      let paid: PiCheckoutResult;
      try {
        paid = await checkoutWithPi(quote.piExchangeRate, {
          address: deliveryAddress,
          ...(customerPhone ? { customerPhone } : {}),
          ...(selectedPromotion ? { promotionId: selectedPromotion.id } : {}),
          quoteId: quote.quoteId,
        });
      } finally {
        setSubmitting(false);
      }
      if (!paid.ok) {
        setError(piPaymentMessage(paid));
        return;
      }
      onOpenChange(false);
      onPlaced();
      return;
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
      ...(customerPhone ? { customerPhone } : {}),
      ...(selectedPromotion ? { promotionId: selectedPromotion.id } : {}),
      ...(quote.status === "ok" ? { quoteId: quote.quoteId } : {}),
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
          className="mx-4 mt-3 rounded-xl border border-pi-violet-100 bg-pi-violet-50 px-3 py-2.5 text-xs leading-relaxed text-pi-violet-700 dark:border-[#154036]/50 dark:bg-[#154036]/20 dark:text-[#D5E8E1]"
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

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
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
              {phoneField}
              {selectedPromotion && (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-pi-gold-400/60 bg-pi-gold-100 p-3 text-sm">
                  <span className="min-w-0">
                    <span className="block font-semibold text-pi-violet-700">
                      {selectedPromotion.title}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {selectedPromotion.kind === "discount"
                        ? `${t("common.percentOff").replace("{pct}", String(selectedPromotion.discountPercent))} · `
                        : `${t("customer.promotions.freeDelivery")} · `}
                      {selectedPromotion.targetProductName
                        ? `${selectedPromotion.targetProductName} · `
                        : ""}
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
              {onSelectPromotion &&
                availablePromotions.some((promotion) => promotion.id !== selectedPromotion?.id) && (
                  <div className="flex flex-col gap-1.5 rounded-xl border border-dashed border-pi-gold-400/70 p-2.5 text-sm">
                    <p className="text-xs font-semibold text-pi-violet-700">
                      {language === "es"
                        ? "Promociones disponibles para tu carrito"
                        : "Promotions available for your cart"}
                    </p>
                    {availablePromotions
                      .filter((promotion) => promotion.id !== selectedPromotion?.id)
                      .map((promotion) => (
                        <div key={promotion.id} className="flex items-center justify-between gap-2">
                          <span className="min-w-0">
                            <span className="block truncate font-medium">{promotion.title}</span>
                            <span className="block text-xs text-muted-foreground">
                              {promotion.kind === "discount"
                                ? t("common.percentOff").replace("{pct}", String(promotion.discountPercent))
                                : t("customer.promotions.freeDelivery")}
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
                              ? language === "es" ? "Cambiar" : "Switch"
                              : language === "es" ? "Aplicar" : "Apply"}
                          </Button>
                        </div>
                      ))}
                  </div>
                )}
              {selectedPromotion && !storeIds.includes(selectedPromotion.storeId) && (
                <p role="alert" className="[overflow-wrap:anywhere] rounded-lg bg-warning px-3 py-2 text-xs text-warning-foreground">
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
          <div className="flex shrink-0 flex-col gap-3 border-t border-border px-4 pt-4">
            {/* Bloque 6C-fix: the summary scrolls on its own; the action bar below has a
                solid white background and bottom room (--omni-bottom-safe) for the phone's system bar
                (Android/iOS), so Clear and Pay are never covered. */}
            <div className="flex max-h-[38dvh] flex-col gap-3 overflow-y-auto overscroll-contain">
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
                {/* Multi-store cart: one independent order per store (Bloque 4B). */}
                {storeIds.length > 1 && (
                  <p
                    role="note"
                    className="rounded-lg border border-pi-gold-400/60 bg-pi-gold-100 px-3 py-2 text-xs font-medium text-pi-violet-900"
                  >
                    {language === "es"
                      ? `Se crearán ${storeIds.length} pedidos independientes, uno por comercio: cada uno con su envío según la distancia, su código de retiro y su propio seguimiento.`
                      : `${storeIds.length} independent orders will be created, one per store: each with its own distance-based delivery fee, pickup code and tracking.`}
                    {realPiPayments &&
                      (language === "es"
                        ? " Se paga todo junto, en un solo pago con Pi."
                        : " Everything is paid together, in one Pi payment.")}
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
                    {language === "es"
                      ? "Los cupones $OMNI no se aplican a pagos Testnet. Conservás tus cupones."
                      : "You keep your $OMNI coupons. They do not apply to Testnet payments."}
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

              {realPiPayments ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Wallet className="size-4 shrink-0" aria-hidden="true" />
                  {language === "es"
                    ? "Pi Testnet · Wallet de prueba"
                    : "Pi Testnet · Test wallet"}
                </p>
              ) : (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Wallet className="size-4" aria-hidden="true" />
                  {language === "es" ? "Saldo simulado" : "Simulated balance"}: <Price amount={balance} />
                </p>
              )}

              <p className="text-xs text-muted-foreground">
                {language === "es"
                  ? "Puntos promocionales $OMNI · Se usan para beneficios, no para pagar el pedido."
                  : "$OMNI promotional points · Redeem for perks, not for order payments."}
              </p>

              {(error || shortfall) && (
                <p role="alert" className="[overflow-wrap:anywhere] rounded-lg bg-warning px-3 py-2 text-sm text-warning-foreground">
                  {error ?? t("customer.lowBalance")}
                </p>
              )}

              {blockedLines.length > 0 && (
                <p role="alert" className="rounded-lg border border-pi-gold-400 bg-pi-gold-100 px-3 py-2 text-xs font-semibold text-pi-gold-700">
                  {language === "es"
                    ? "Hay productos agotados o de un local pausado. Quitalos para poder pagar."
                    : "Some items are sold out or from a paused store. Remove them to pay."}
                </p>
              )}

            </div>
            <div className="-mx-4 flex gap-2 border-t border-stone-200 bg-white px-4 pt-3 pb-[calc(1rem+var(--omni-bottom-safe))]">
              <Button
                variant="outline"
                onClick={() => {
                  clearCart();
                  onRemovePromotion();
                }}
                // Bloque 6C-fix: explicit high-contrast colors (no theme tokens).
                className="flex-1 border border-stone-300 bg-white font-semibold text-stone-900 hover:bg-stone-100 hover:text-stone-900 dark:border-stone-300 dark:bg-white dark:text-stone-900 dark:hover:bg-stone-100"
              >
                {t("customer.clear")}
              </Button>
              {shortfall ? (
                <Button onClick={topUp} className="flex-[2] border border-pi-gold-400 bg-pi-violet-700 text-white hover:bg-pi-violet-600">
                  {t("cart.addPi").replace("{amount}", String(TOP_UP_AMOUNT))}
                </Button>
              ) : (
                <Button
                  onClick={() => void handleCheckout()}
                  disabled={!configReady || !rateLock || blockedLines.length > 0 || submitting}
                  aria-busy={submitting}
                  // Bloque 6C-fix: white text on solid dark forest green, explicit colors
                  // (no theme tokens), also while processing or disabled.
                  className="h-auto min-h-10 flex-[2] flex-wrap whitespace-normal bg-[#143d2b] font-semibold text-white shadow-md hover:bg-[#1b5139] disabled:bg-[#1b5139] disabled:text-white/90 disabled:opacity-100 dark:bg-[#143d2b] dark:text-white dark:hover:bg-[#1b5139]"
                >
                  {submitting && realPiPayments ? (
                    language === "es" ? "Procesando pago con Pi…" : "Processing Pi payment…"
                  ) : (
                    <>
                      {t("cart.pay")} <Price amount={total} /> {realPiPayments ? "Pi Testnet" : language === "es" ? "· Saldo simulado" : "· Simulated balance"}
                    </>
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
