import { resolveStoreAvailability, type Schedule, type Opening } from "@/lib/omnidrop/store-availability";
/**
 * Pure pricing rules (Bloque 4C): one source for the server quote
 * (/api/quotes and /api/orders), the shared defaults of the platform config
 * and the critical-rules test (scripts/test-critical-rules.mjs).
 * No React, no browser, no server APIs: plain functions over plain data.
 */
import type { PlatformConfig } from "@/contexts/platform-config-context";
import type {
  MerchantPromotion,
  PlacementRequest,
  StorePause,
} from "@/contexts/merchant-operations-context";
import {
  DEMO_PROMOTIONS,
  distanceBetweenKm,
  type Coordinates,
  type Product,
} from "@/lib/omnidrop/data";
import { calculateRiderFee } from "@/lib/omnidrop/financials";

/** Rate Lock: the quoted Pi rate holds 15 minutes (server clock). */
export const RATE_LOCK_MS = 15 * 60_000;

/** Merchant $OMNI benefit: up to 1 point less commission (kept on the device, C3). */
export const MAX_MERCHANT_COMMISSION_DISCOUNT_PERCENT = 1;

/** Promotions created for a paid placement live only while that campaign is live. */
export const PLACEMENT_OFFER_PROMOTION_PREFIX = "placement-offer-";

/** Fixed creation date of the preloaded demo promotions. */
export const DEMO_PROMOTIONS_CREATED_AT = Date.UTC(2026, 10, 1);

/** Pricing part of the platform config and its defaults (shared with the context). */
export type PricingConfig = Pick<
  PlatformConfig,
  | "platformCommissionPercent"
  | "riderBaseFeePi"
  | "riderTier2FeePi"
  | "riderTier3FeePi"
  | "riderExtraPerKmPi"
  | "piExchangeRate"
>;

export const DEFAULT_PRICING_CONFIG: PricingConfig = {
  platformCommissionPercent: 5,
  riderBaseFeePi: 0.5,
  riderTier2FeePi: 0.75,
  riderTier3FeePi: 1,
  riderExtraPerKmPi: 0.15,
  piExchangeRate: 1,
};

/** One change of OmniDrop's commission (%): when, who made it, and from what to what. */
export interface CommissionChange {
  at: number;
  by: string;
  from: number;
  to: number;
}
/** The last changes, newest first. */
const COMMISSION_HISTORY_MAX = 50;

/** As stored: an entry with another shape is left out, never an error. */
export function readCommissionHistory(stored: unknown): CommissionChange[] {
  return (Array.isArray(stored) ? stored : []).filter((item): item is CommissionChange =>
    typeof item?.by === "string" && [item.at, item.from, item.to].every(Number.isFinite));
}

export function addCommissionChange(stored: unknown, change: CommissionChange): CommissionChange[] {
  return [change, ...readCommissionHistory(stored)].slice(0, COMMISSION_HISTORY_MAX);
}

/** What the user reads in the Pi wallet: it names the orders being paid. */
export function paymentMemo(orderIds: readonly string[]): string {
  return orderIds.length > 1
    ? `OmniDrop: ${orderIds.length} pedidos (${orderIds.join(", ")})`
    : `OmniDrop: pedido ${orderIds[0]}`;
}

/** The memo of a payment names these orders (a long one may come cut from the wallet). */
export function matchesPaymentMemo(memo: string, orderIds: readonly string[]): boolean {
  const expected = paymentMemo(orderIds);
  return memo === expected || (memo.length >= 28 && expected.startsWith(memo));
}

export function roundPi(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * No order leaves OmniDrop in the red: a free-delivery promotion is paid from
 * its commission, so it needs a purchase whose commission covers that fee.
 */
export function freeDeliveryMinimumPi(riderFeePi: number, commissionPercent: number): number {
  return commissionPercent > 0 ? Math.ceil((riderFeePi * 10_000) / commissionPercent - 1e-6) / 100 : Infinity;
}

/** The preloaded demo promotions, approved, for a state that has none of them. */
export function withDemoPromotionList(promotions: readonly MerchantPromotion[]): MerchantPromotion[] {
  const missing = DEMO_PROMOTIONS.filter(
    (demo) => !promotions.some((promotion) => promotion.id === demo.id),
  ).map(
    (demo): MerchantPromotion => ({ ...demo, createdAt: DEMO_PROMOTIONS_CREATED_AT, approval: "approved" }),
  );
  return [...promotions, ...missing];
}

/**
 * A promotion applies only when approved and, if it was created for a paid
 * placement, while that campaign is live: approved, started and not past
 * `featuredUntil`, measured with the given clock (the server's in a quote).
 */
export function isPromotionActive(
  promotion: MerchantPromotion,
  placementRequests: readonly PlacementRequest[],
  now: number,
): boolean {
  if (promotion.approval !== "approved") return false;
  if (!promotion.id.startsWith(PLACEMENT_OFFER_PROMOTION_PREFIX)) return true;
  const requestId = promotion.id.slice(PLACEMENT_OFFER_PROMOTION_PREFIX.length);
  return placementRequests.some(
    (request) =>
      request.id === requestId &&
      request.approval === "approved" &&
      (request.weekStart ?? request.reviewedAt ?? 0) <= now &&
      (request.featuredUntil ?? 0) > now,
  );
}

/** Everything a quote depends on (server: base catalog + shared state). */
export interface PricingContext {
  config: PricingConfig;
  products: readonly Product[];
  removedProductIds: readonly string[];
  stockStatus: Record<string, boolean>;
  promotions: readonly MerchantPromotion[];
  placementRequests: readonly PlacementRequest[];
  storePauses: Record<string, StorePause>;
  storeClosures: Record<string, number>;
  storeSchedules?: Record<string, Schedule>;
  storeOpeningStates?: Record<string, Opening>;
  /** Admin suspensions (platform config actorStatuses); missing = active. */
  actorStatuses: Record<string, boolean>;
  storeCoordinates: (storeId: string) => Coordinates | undefined;
  now: number;
}

export interface QuoteLine {
  productId: string;
  qty: number;
  price: number;
}

/** One store of the cart = one independent order. */
export interface StoreQuote {
  storeId: string;
  lines: QuoteLine[];
  subtotalPi: number;
  promoDiscountPi: number;
  discountedSubtotalPi: number;
  distanceKm: number;
  riderFeePi: number;
  /** Free delivery granted by the selected promotion (not by a coupon). */
  promotionFreeDelivery: boolean;
  commissionPercent: number;
  /** What the customer pays for this store (delivery included unless free). */
  totalPi: number;
}

export type CartQuote =
  | {
      ok: true;
      stores: StoreQuote[];
      closingAt: number | null;
      promotionId: string | null;
      productSubtotalPi: number;
      promoDiscountPi: number;
      deliveryFeePi: number;
      totalPi: number;
      piExchangeRate: number;
    }
  | { ok: false; reason: string; detail?: string };

/**
 * Quote of a cart, one order per store, with the same rules as the checkout:
 * catalog prices, stock and pauses, promotion validity by the given clock
 * (on one store; on one product when targeted), distance-tier delivery fee
 * from each store to the point the customer confirmed on the map.
 */
export function quoteCart(
  items: readonly { productId: string; qty: number }[],
  delivery: Coordinates,
  promotionId: string | null,
  context: PricingContext,
): CartQuote {
  const byStore = new Map<string, QuoteLine[]>();
  for (const item of items) {
    if (!Number.isInteger(item.qty) || item.qty <= 0 || item.qty > 20) {
      return { ok: false, reason: "invalid_quantity", detail: item.productId };
    }
    const product = context.products.find((candidate) => candidate.id === item.productId);
    if (!product) return { ok: false, reason: "unknown_product", detail: item.productId };
    if (
      context.removedProductIds.includes(product.id) ||
      context.stockStatus[product.id] === false
    ) {
      return { ok: false, reason: "product_unavailable", detail: product.id };
    }
    const lines = byStore.get(product.storeId) ?? [];
    lines.push({ productId: product.id, qty: item.qty, price: product.price });
    byStore.set(product.storeId, lines);
  }
  if (byStore.size === 0) return { ok: false, reason: "empty_cart" };
  let closingAt: number | null = null;
  for (const storeId of byStore.keys()) {
    const availability = resolveStoreAvailability({
      storeId, now: context.now, actorActive: context.actorStatuses[storeId] !== false,
      closure: context.storeClosures[storeId], pause: context.storePauses[storeId],
      schedule: context.storeSchedules?.[storeId], openingState: context.storeOpeningStates?.[storeId],
    });
    if (availability.nextClosingAt !== null) {
      closingAt = Math.min(closingAt ?? Infinity, availability.nextClosingAt);
    }
    if (!availability.canAcceptOrders) {
      return { ok: false, reason: "store_paused", detail: storeId };
    }
  }

  let promotion: MerchantPromotion | undefined;
  if (promotionId) {
    promotion = context.promotions.find((candidate) => candidate.id === promotionId);
    if (
      !promotion ||
      !isPromotionActive(promotion, context.placementRequests, context.now) ||
      context.actorStatuses[promotion.storeId] === false ||
      !byStore.has(promotion.storeId)
    ) {
      return { ok: false, reason: "promotion_unavailable", detail: promotionId };
    }
  }

  const stores: StoreQuote[] = [...byStore.entries()].map(([storeId, lines]) => {
    const subtotalPi = roundPi(lines.reduce((sum, line) => sum + line.price * line.qty, 0));
    const appliesHere = promotion?.storeId === storeId;
    const targetSubtotal = appliesHere
      ? lines
          .filter((line) => !promotion?.targetProductId || line.productId === promotion.targetProductId)
          .reduce((sum, line) => sum + line.price * line.qty, 0)
      : 0;
    const promoDiscountPi =
      appliesHere && promotion?.kind === "discount"
        ? Math.min(subtotalPi, roundPi((targetSubtotal * (promotion.discountPercent ?? 0)) / 100))
        : 0;
    const discountedSubtotalPi = roundPi(subtotalPi - promoDiscountPi);
    const coordinates = context.storeCoordinates(storeId);
    const distanceKm = coordinates ? distanceBetweenKm(coordinates, delivery) : 1;
    const riderFeePi = calculateRiderFee(distanceKm, context.config);
    const promotionFreeDelivery =
      appliesHere &&
      promotion?.kind === "free_delivery" &&
      discountedSubtotalPi >= freeDeliveryMinimumPi(riderFeePi, context.config.platformCommissionPercent);
    return {
      storeId,
      lines,
      subtotalPi,
      promoDiscountPi,
      discountedSubtotalPi,
      distanceKm,
      riderFeePi,
      promotionFreeDelivery,
      commissionPercent: context.config.platformCommissionPercent,
      totalPi: roundPi(discountedSubtotalPi + (promotionFreeDelivery ? 0 : riderFeePi)),
    };
  });

  return {
    ok: true,
    stores,
    closingAt,
    promotionId: promotion?.id ?? null,
    productSubtotalPi: roundPi(stores.reduce((sum, store) => sum + store.subtotalPi, 0)),
    promoDiscountPi: roundPi(stores.reduce((sum, store) => sum + store.promoDiscountPi, 0)),
    deliveryFeePi: roundPi(stores.reduce((sum, store) => sum + store.riderFeePi, 0)),
    totalPi: roundPi(stores.reduce((sum, store) => sum + store.totalPi, 0)),
    piExchangeRate: context.config.piExchangeRate,
  };
}

/**
 * Three-way split of one order (informative, not a settlement). The rider
 * always keeps its fee: with free delivery the customer does not pay it and
 * the platform covers it from its commission (it can go negative = subsidy).
 */
export function splitOrder(input: {
  discountedSubtotalPi: number;
  riderFeePi: number;
  commissionPercent: number;
  freeDelivery: boolean;
}) {
  const commissionPi = roundPi((input.discountedSubtotalPi * input.commissionPercent) / 100);
  return {
    commissionPi,
    merchantPi: roundPi(input.discountedSubtotalPi - commissionPi),
    riderPi: input.riderFeePi,
    platformPi: roundPi(commissionPi - (input.freeDelivery ? input.riderFeePi : 0)),
    customerPaysPi: roundPi(input.discountedSubtotalPi + (input.freeDelivery ? 0 : input.riderFeePi)),
  };
}

/**
 * Server-authorized amounts of one order created from a quote. The device
 * may only claim what the server cannot see yet (C3): a free-delivery
 * $OMNI coupon and the merchant's 1-point commission benefit.
 */
export function authorizeStoreOrder(
  store: StoreQuote,
  claimed: { freeDelivery: boolean; commissionPercent: number | null },
) {
  const freeDelivery = store.promotionFreeDelivery || claimed.freeDelivery;
  const minPercent = Math.max(0, store.commissionPercent - MAX_MERCHANT_COMMISSION_DISCOUNT_PERCENT);
  const commissionPercent =
    claimed.commissionPercent !== null &&
    claimed.commissionPercent >= minPercent &&
    claimed.commissionPercent <= store.commissionPercent
      ? claimed.commissionPercent
      : store.commissionPercent;
  const split = splitOrder({
    discountedSubtotalPi: store.discountedSubtotalPi,
    riderFeePi: store.riderFeePi,
    commissionPercent,
    freeDelivery,
  });
  return {
    total: split.customerPaysPi,
    promoDiscountPi: store.promoDiscountPi,
    distanceKm: store.distanceKm,
    freeDelivery,
    platformCommissionPercent: commissionPercent,
    platformCommissionPi: split.commissionPi,
    split_merchant_pi: split.merchantPi,
    split_rider_pi: split.riderPi,
    split_admin_pi: split.platformPi,
  };
}

/** Items of an order as encoded by encodeItems ("id:qty:price;…"). */
export function decodeOrderItems(encoded: string): QuoteLine[] | null {
  if (!encoded) return [];
  const lines: QuoteLine[] = [];
  for (const chunk of encoded.split(";")) {
    const [productId, qty, price] = chunk.split(":");
    const qtyNum = Number(qty);
    const priceNum = Number(price);
    if (!productId || !Number.isFinite(qtyNum) || !Number.isFinite(priceNum)) return null;
    lines.push({ productId, qty: qtyNum, price: priceNum });
  }
  return lines;
}

/** Same products and quantities (order of lines does not matter). */
export function sameLines(a: readonly QuoteLine[], b: readonly QuoteLine[]): boolean {
  const key = (lines: readonly QuoteLine[]) =>
    lines
      .map((line) => `${line.productId}:${line.qty}`)
      .sort()
      .join(";");
  return key(a) === key(b);
}

function amountOf(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Accounting of one order as stored (Bloque 5), never a "negative
 * commission": the gross charge to the customer, what is owed to the store
 * and to the rider (its fee and its level bonus), OmniDrop's commission
 * (always >= 0), the platform's free-delivery subsidy and OmniDrop's net, once
 * that subsidy and that bonus are paid. Owed + net always equals the charge.
 * Informative: not a settlement.
 */
export function orderObligations(order: {
  total?: unknown;
  isCourier?: unknown;
  freeDelivery?: unknown;
  riderFeePi?: unknown;
  riderPerformanceBonusPi?: unknown;
  platformCommissionPi?: unknown;
  split_merchant_pi?: unknown;
  split_rider_pi?: unknown;
  split_admin_pi?: unknown;
}) {
  const courier = order.isCourier === true;
  const feePi = amountOf(order.split_rider_pi) ?? amountOf(order.riderFeePi) ?? 0;
  const bonusPi = amountOf(order.riderPerformanceBonusPi) ?? 0;
  const riderPi = roundPi(feePi + bonusPi);
  const subsidyPi = order.freeDelivery === true ? feePi : 0;
  const splitAdmin = amountOf(order.split_admin_pi);
  // Store orders keep commission − subsidy in split_admin_pi; mandados earn no commission.
  const commissionPi = courier
    ? 0
    : Math.max(0, amountOf(order.platformCommissionPi) ?? (splitAdmin !== null ? roundPi(splitAdmin + subsidyPi) : 0));
  const merchantPi = courier ? 0 : (amountOf(order.split_merchant_pi) ?? 0);
  const netPlatformPi = roundPi(commissionPi - subsidyPi - bonusPi);
  return {
    // What the customer was charged (falls back to the sum for older orders).
    chargePi: amountOf(order.total) ?? roundPi(merchantPi + riderPi + netPlatformPi),
    merchantPi,
    riderPi,
    bonusPi,
    commissionPi,
    subsidyPi,
    netPlatformPi,
  };
}

/** The rider's level bonus also comes out of what OmniDrop keeps of that order, never beyond it. */
export function affordableBonusPi(order: Parameters<typeof orderObligations>[0], bonusPi: number): number {
  const before = orderObligations(order);
  return Math.max(0, roundPi(Math.min(bonusPi, before.netPlatformPi + before.bonusPi)));
}
