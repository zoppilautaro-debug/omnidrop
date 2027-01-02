"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  DEMO_PROMOTIONS,
  PRODUCTS,
  STORES,
  getStore,
  readCoveredPoint,
  setOwnStores,
  type Coordinates,
  type Product,
  type Store,
} from "@/lib/omnidrop/data";
import { PLACEMENT_OFFER_PROMOTION_PREFIX } from "@/lib/omnidrop/pricing";
import { isOwnStoreId, isPublished, isStoreId, photoUrl, readOwnStore, STORE_LIMITS, toStore, type OwnStore } from "@/lib/omnidrop/own-stores";
import { availabilityFor, changeHours, validSchedule, withStandardHours, type Hours, type Availability, type HoursAction } from "@/lib/omnidrop/store-availability";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { isMainnetBlocked } from "@/lib/system-config";
import { callApi } from "@/lib/omnidrop/session-client";
import { sendHoursAction, useSharedStateSync, type SharedSections } from "@/lib/omnidrop/shared-state-client";

const STORAGE_KEY = "merchant_operations";
const STORE_FIELDS = ["name", "tagline", "eta", "address"] as const;

export type MerchantPromotionKind = "discount" | "free_delivery";
export type MerchantPromotionApproval = "pending" | "approved" | "rejected";

export interface MerchantPromotion {
  id: string;
  storeId: string;
  title: string;
  kind: MerchantPromotionKind;
  discountPercent?: number;
  createdAt: number;
  approval: MerchantPromotionApproval;
  /** When set, the % applies only to this product's units (else to the whole store). */
  targetProductId?: string;
  targetProductName?: string;
}

/**
 * `pickupPoint`: the door marked on the map by the store, where the rider picks up.
 * It never replaces `coordinates`: the server prices the delivery from those.
 */
type StoreDetails = Partial<Pick<Store, (typeof STORE_FIELDS)[number]>> & { pickupPoint?: Coordinates };

/**
 * The merchant's own temporary pause (kitchen saturation). It is separate
 * from the Admin suspension in platform config. `until: null` = until resumed.
 */
export interface StorePause {
  since: number;
  until: number | null;
}

export type StorePauseMinutes = 15 | 30 | null;

/** Days of a Featured Placement (optional paid visibility in the catalog). */
export type PlacementDays = 7 | 15 | 30;
export const PLACEMENT_DAYS: PlacementDays[] = [7, 15, 30];

/** Advertising placements, from most to least exposure (texts: adSlots.<id>). */
export type AdSlotId = "hero" | "category" | "promos";
export const AD_SLOTS: AdSlotId[] = ["hero", "category", "promos"];

/** Price per 7 days (Pi and $OMNI) and stores per week for one placement. Editable from /admin. */
export interface AdSlotPricing {
  pricePi7d: number;
  priceOmni7d: number;
  weeklyCap: number;
}

/** Version of the default price list; a saved list from an older version is replaced. */
const AD_PRICING_VERSION = 2;

export const DEFAULT_AD_PRICING: Record<AdSlotId, AdSlotPricing> = {
  hero: {
    pricePi7d: 50,
    priceOmni7d: 200,
    weeklyCap: 2,
  },
  category: {
    pricePi7d: 25,
    priceOmni7d: 100,
    weeklyCap: 3,
  },
  promos: {
    pricePi7d: 12,
    priceOmni7d: 48,
    weeklyCap: 5,
  },
};

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;

/** Monday 00:00 (local) of the week containing `time`. */
export function startOfPlacementWeek(time: number): number {
  const date = new Date(time);
  date.setHours(0, 0, 0, 0);
  return date.getTime() - ((date.getDay() + 6) % 7) * DAY_MS;
}

/** Bookable start weeks: this week, next week and in two weeks. */
export function placementWeekOptions(now = Date.now()): number[] {
  const thisWeek = startOfPlacementWeek(now);
  return [0, 1, 2].map((offset) => startOfPlacementWeek(thisWeek + offset * WEEK_MS + 2 * 3_600_000));
}

/** Total for a duration: the 7-day price prorated by day (Pi to 2 decimals, $OMNI whole). */
/**
 * Advertising discount for a better customer offer: 30% OFF or more → 30%
 * off the ad; 25% → 20%; 20% → 10%; 15% or free delivery → full price.
 */
export function getOfferAdDiscount(kind: MerchantPromotionKind, discountPercent?: number): number {
  if (kind !== "discount" || discountPercent === undefined) return 0;
  if (discountPercent >= 30) return 0.3;
  if (discountPercent >= 25) return 0.2;
  if (discountPercent >= 20) return 0.1;
  return 0;
}

/** Total for a duration and an ad discount: the 7-day price prorated by day (Pi to 2 decimals, $OMNI whole). */
export function getPlacementTotal(
  pricing: AdSlotPricing,
  days: PlacementDays,
  currency: "pi" | "omni",
  adDiscount = 0,
): number {
  const factor = (days / 7) * (1 - Math.min(Math.max(adDiscount, 0), 0.9));
  return currency === "pi"
    ? Math.round(pricing.pricePi7d * factor * 100) / 100
    : Math.ceil(pricing.priceOmni7d * factor);
}

/** Stable pseudo-random number in [0, 1) for a key (demo bookings of other stores). */
function seededFraction(key: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) / 4294967296;
}

/**
 * Simulated bookings of other stores this week (0/2, 2/3, 3/5). The Hero keeps
 * both spots free so a store-wide and a product campaign can go live this week.
 */
const THIS_WEEK_DEMO_BOOKINGS: Record<AdSlotId, number> = { hero: 0, category: 2, promos: 3 };

/**
 * Stores of the demo already booked in a placement for a week (simulated, so
 * the agenda is not empty). "Esta semana" always keeps at least one free spot
 * so a placement can be booked and approved on the spot during demos; only
 * the merchant's own requests (cleared by "Reiniciar demo") can fill it.
 */
function demoPlacementBookings(slot: AdSlotId, weekStart: number, cap: number): number {
  if (weekStart === startOfPlacementWeek(Date.now())) {
    return Math.max(0, Math.min(cap - 1, THIS_WEEK_DEMO_BOOKINGS[slot]));
  }
  return Math.min(cap, Math.floor(seededFraction(`${slot}:${new Date(weekStart).toDateString()}`) * cap));
}

/** Discount options a paid placement can carry (the offer is mandatory). */
export const PLACEMENT_DISCOUNT_OPTIONS = [15, 20, 25, 30] as const;
/** Prefix of the cart promotion created when a placement with its own offer is approved. */
/** Defined in lib/omnidrop/pricing.ts, where the server checks campaign validity. */
export { PLACEMENT_OFFER_PROMOTION_PREFIX };

/**
 * Real offer of a paid placement: an approved promotion of the store
 * (`promotionId`) or an offer defined for this campaign. Required to book.
 */
export interface PlacementOffer {
  kind: MerchantPromotionKind;
  discountPercent?: number;
  /** Optional short text (may be ""): the ad then shows only the store and the offer. */
  text: string;
  /** "% OFF" on one product of the store; without it the offer covers the whole store. */
  targetProductId?: string;
  targetProductName?: string;
  /** Linked or created cart promotion (created on approval for a new offer). */
  promotionId?: string;
}

/**
 * Featured Placement request. Admin approves or rejects it, like promotions.
 * DEMO: nothing is charged; `paymentPreference` only records how the store
 * would pay (Pi or $OMNI). Once approved the store is featured until
 * `featuredUntil`.
 */
export interface PlacementRequest {
  id: string;
  storeId: string;
  days: PlacementDays;
  paymentPreference: "pi" | "omni";
  /** Placement booked (requests before the catalog have none). */
  slot?: AdSlotId;
  /** Monday 00:00 of the booked start week. */
  weekStart?: number;
  /** Total in the chosen currency, calculated from the catalog price. */
  totalAmount?: number;
  /** Mandatory real offer shown with the ad and applied in the cart. */
  offer?: PlacementOffer;
  /** $OMNI were debited from the store when it was requested (paid with $OMNI). */
  omniCharged?: boolean;
  /** Those $OMNI were refunded after a rejection. */
  omniRefunded?: boolean;
  /** Reason given by /admin when rejecting (also sent to the store's tickets). */
  rejectionNote?: string;
  createdAt: number;
  approval: MerchantPromotionApproval;
  reviewedAt: number | null;
  featuredUntil: number | null;
}

/** A product photo: a small data URL (resized in the browser) or an https link. */
function validProductImage(value: unknown): value is string {
  return (
    typeof value === "string" &&
    ((value.startsWith("data:image/") && value.length <= 400_000) ||
      (/^https:\/\/\S+$/.test(value) && value.length <= 500))
  );
}

interface MerchantOperationsState extends Hours {
  /** The ones merchants signed up, as this session may read them. Only the server writes them. */
  ownStores: Record<string, OwnStore>;
  customProducts: Product[];
  /** Products taken off the menu (kept so past orders still show their names). */
  removedProductIds: string[];
  /** Photos that are only in this device, by product id: of the demo, or still to go up (usePhotoUpload). */
  productImages: Record<string, string>;
  /** Version of the photo each store and product has on the server. Only the server writes them. */
  photos: Record<string, string>;
  stockStatus: Record<string, boolean>;
  promotions: MerchantPromotion[];
  storeDetails: Record<string, StoreDetails>;
  storePauses: Record<string, StorePause>;
  /** Stores the merchant closed (closedSince). Closed also counts as paused. */
  storeClosures: Record<string, number>;
  placementRequests: PlacementRequest[];
  /** Advertising price list (editable from /admin). */
  adPricing: Record<AdSlotId, AdSlotPricing>;
  /** Version of the defaults the price list was based on. */
  adPricingVersion: number;
}

function isPauseActive(pause: StorePause | undefined, now: number): pause is StorePause {
  return pause !== undefined && (pause.until === null || pause.until > now);
}

interface MerchantOperationsContextValue {
  ready: boolean;
  storageError: boolean;
  /** The stores of the catalog: the sample ones and, out of the demo, the own ones already published. */
  stores: Store[];
  /** Every own store this session may read, published or not. */
  ownStores: Record<string, OwnStore>;
  /** Shows at once what the server has just saved of an own store. */
  applyOwnStore: (storeId: string, store: OwnStore) => void;
  products: Product[];
  promotions: MerchantPromotion[];
  getStoreDetails: (storeId: string) => (Store & { pickupPoint?: Coordinates }) | undefined;
  isProductInStock: (productId: string) => boolean;
  /** Adds a product; `image` is an optional photo (data URL or https link). */
  addProduct: (input: Omit<Product, "id">, image?: string) => Product;
  /** Takes a product off the menu (it stays in past orders); restoreProduct undoes it. */
  removeProduct: (productId: string) => void;
  restoreProduct: (productId: string) => void;
  isProductRemoved: (productId: string) => boolean;
  /** Merchant photo of a product, if one was uploaded. */
  getProductImage: (productId: string) => string | undefined;
  /** Photo or logo of an own store, if its merchant uploaded one. */
  getStorePhoto: (storeId: string) => string | undefined;
  /** Puts the photo of a store or a product where every customer sees it (null takes it off). False: it could not. */
  savePhoto: (id: string, image: string | null) => Promise<boolean>;
  setProductInStock: (productId: string, inStock: boolean) => void;
  addPromotion: (
    input: Omit<MerchantPromotion, "id" | "createdAt" | "approval">,
  ) => MerchantPromotion;
  setPromotionApproval: (
    promotionId: string,
    approval: MerchantPromotionApproval,
  ) => void;
  updateStoreDetails: (storeId: string, patch: StoreDetails) => void;
  /** Promociones con approval === "approved", listas para mostrarse al Cliente. */
  getApprovedPromotions: () => MerchantPromotion[];
  /** Active saturation pause of a store, or null when it takes orders. */
  getStorePause: (storeId: string) => StorePause | null;
  /** True when the store takes no new orders: paused or closed. */
  isStorePaused: (storeId: string) => boolean;
  isStoreClosed: (storeId: string) => boolean;
  hours: Hours;
  availability: (storeId: string, active?: boolean) => Availability;
  updateHours: (id: string, action: HoursAction, preview: boolean) => Promise<void>;
  placementRequests: PlacementRequest[];
  /** Books a placement from the catalog; throws if the week is full. */
  requestPlacement: (
    storeId: string,
    booking: {
      slot: AdSlotId;
      weekStart: number;
      days: PlacementDays;
      paymentPreference: PlacementRequest["paymentPreference"];
      offer: PlacementOffer;
      /** True when Comercio already debited the $OMNI total. */
      omniCharged?: boolean;
    },
  ) => PlacementRequest;
  /** Approved placements live now in a slot (with their offer). */
  getLivePlacements: (slot: AdSlotId) => PlacementRequest[];
  /** Advertising price list and its editor (for /admin). */
  adPricing: Record<AdSlotId, AdSlotPricing>;
  updateAdPricing: (slot: AdSlotId, patch: Partial<AdSlotPricing>) => void;
  /** Stores booked in a placement for a week (other stores' demo bookings + requests). */
  getPlacementWeekUsage: (slot: AdSlotId, weekStart: number) => { booked: number; cap: number };
  /**
   * Stores with an approved placement live now in this slot (its booked week
   * has started and it has not ended). Requests from before the catalog count
   * as "category".
   */
  getLivePlacementStoreIds: (slot: AdSlotId) => string[];
  /** "Reiniciar demo": clears the Featured Placement requests (prices and catalog stay). */
  resetMerchantDemoState: () => void;
  /**
   * Approves or rejects. On approval /admin may edit the offer text (or leave
   * it empty); on rejection it may add a short reason.
   */
  setPlacementApproval: (
    requestId: string,
    approval: MerchantPromotionApproval,
    options?: { offerText?: string; rejectionNote?: string },
  ) => void;
  /** End of the active approved Featured Placement, or null. */
  getPlacementFeaturedUntil: (storeId: string) => number | null;
}

const EMPTY_STATE: MerchantOperationsState = {
  ownStores: {},
  customProducts: [],
  removedProductIds: [],
  productImages: {},
  photos: {},
  stockStatus: {},
  promotions: [],
  storeDetails: {},
  storeSchedules: {}, storeOpeningStates: {}, storeOpeningMetrics: {},
  storePauses: {},
  storeClosures: {},
  placementRequests: [],
  adPricing: DEFAULT_AD_PRICING,
  adPricingVersion: AD_PRICING_VERSION,
};

const MerchantOperationsContext =
  createContext<MerchantOperationsContextValue | undefined>(undefined);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validText(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maxLength;
}

function parseState(serialized: string): MerchantOperationsState {
  const parsed: unknown = JSON.parse(serialized);
  if (!isRecord(parsed)) throw new Error("Merchant data is not an object.");

  const customProducts: Product[] = [];
  if (parsed.customProducts !== undefined) {
    if (!Array.isArray(parsed.customProducts)) {
      throw new Error("Merchant products are not a list.");
    }
    const seen = new Set(PRODUCTS.map((product) => product.id));
    for (const rawProduct of parsed.customProducts) {
      if (!isRecord(rawProduct)) throw new Error("A merchant product is invalid.");
      const { id, storeId, name, unit, price } = rawProduct;
      if (
        typeof id !== "string" ||
        !id.startsWith("custom-") ||
        typeof storeId !== "string" ||
        !isStoreId(storeId) ||
        !validText(name, 80) ||
        !validText(unit, 30) ||
        typeof price !== "number" ||
        !Number.isFinite(price) ||
        price <= 0 ||
        seen.has(id)
      ) {
        throw new Error("A saved merchant product has invalid fields.");
      }
      seen.add(id);
      customProducts.push({ id, storeId, name: name.trim(), unit: unit.trim(), price });
    }
  }

  const stockStatus: Record<string, boolean> = {};
  if (parsed.stockStatus !== undefined) {
    if (!isRecord(parsed.stockStatus)) throw new Error("Product stock data is invalid.");
    for (const [productId, inStock] of Object.entries(parsed.stockStatus)) {
      if (
        !PRODUCTS.some((product) => product.id === productId) &&
        !customProducts.some((product) => product.id === productId)
      ) {
        throw new Error(`Unknown product stock status: ${productId}`);
      }
      if (typeof inStock !== "boolean") {
        throw new Error(`Product stock status is invalid: ${productId}`);
      }
      stockStatus[productId] = inStock;
    }
  }

  const promotions: MerchantPromotion[] = [];
  if (parsed.promotions !== undefined) {
    if (!Array.isArray(parsed.promotions)) throw new Error("Promotions are not a list.");
    for (const rawPromotion of parsed.promotions) {
      if (!isRecord(rawPromotion)) throw new Error("A saved promotion is invalid.");
      const {
        id,
        storeId,
        title,
        kind,
        discountPercent,
        createdAt,
        approval,
      } = rawPromotion;
      if (
        typeof id !== "string" ||
        typeof storeId !== "string" ||
        !isStoreId(storeId) ||
        !validText(title, 80) ||
        (kind !== "discount" && kind !== "free_delivery") ||
        typeof createdAt !== "number" ||
        !Number.isFinite(createdAt) ||
        (approval !== undefined &&
          approval !== "pending" &&
          approval !== "approved" &&
          approval !== "rejected") ||
        (kind === "discount" &&
          (typeof discountPercent !== "number" ||
            !Number.isFinite(discountPercent) ||
            discountPercent < 1 ||
            discountPercent > 90))
      ) {
        throw new Error("A saved promotion has invalid fields.");
      }
      promotions.push({
        id,
        storeId,
        // Demo promotions saved by an older version kept an English title.
        title: DEMO_PROMOTIONS.find((demo) => demo.id === id)?.title ?? title.trim(),
        kind,
        ...(kind === "discount" ? { discountPercent: discountPercent as number } : {}),
        ...(kind === "discount" && validText(rawPromotion.targetProductId, 80)
          ? {
              targetProductId: rawPromotion.targetProductId,
              ...(validText(rawPromotion.targetProductName, 120) ? { targetProductName: rawPromotion.targetProductName } : {}),
            }
          : {}),
        createdAt,
        approval:
          approval === "approved" || approval === "rejected"
            ? approval
            : "pending",
      });
    }
  }

  const storeDetails: Record<string, StoreDetails> = {};
  if (parsed.storeDetails !== undefined) {
    if (!isRecord(parsed.storeDetails)) throw new Error("Store details are invalid.");
    for (const [storeId, rawDetails] of Object.entries(parsed.storeDetails)) {
      if (!isStoreId(storeId) || !isRecord(rawDetails)) {
        throw new Error(`Store details are invalid: ${storeId}`);
      }
      const details: StoreDetails = {};
      for (const field of STORE_FIELDS) {
        const value = rawDetails[field];
        if (value !== undefined) {
          if (!validText(value, field === "address" ? 160 : 80)) {
            throw new Error(`Store ${field} is invalid: ${storeId}`);
          }
          details[field] = value.trim();
        }
      }
      const pickupPoint = readCoveredPoint(rawDetails.pickupPoint);
      if (pickupPoint) details.pickupPoint = pickupPoint;
      storeDetails[storeId] = details;
    }
  }

  // Lenient: an invalid or expired pause is dropped, the store just reopens.
  const storePauses: Record<string, StorePause> = {};
  if (isRecord(parsed.storePauses)) {
    const now = Date.now();
    for (const [storeId, rawPause] of Object.entries(parsed.storePauses)) {
      if (!isStoreId(storeId) || !isRecord(rawPause)) continue;
      const { since, until } = rawPause;
      if (typeof since !== "number" || !Number.isFinite(since)) continue;
      if (until !== null && (typeof until !== "number" || !Number.isFinite(until))) continue;
      const pause: StorePause = { since, until };
      if (isPauseActive(pause, now)) storePauses[storeId] = pause;
    }
  }

  // Lenient: invalid closures or placement requests are dropped.
  const storeClosures: Record<string, number> = {};
  if (isRecord(parsed.storeClosures)) {
    for (const [storeId, since] of Object.entries(parsed.storeClosures)) {
      if (isStoreId(storeId) && typeof since === "number" && Number.isFinite(since)) {
        storeClosures[storeId] = since;
      }
    }
  }
  const placementRequests: PlacementRequest[] = [];
  if (Array.isArray(parsed.placementRequests)) {
    for (const raw of parsed.placementRequests) {
      if (!isRecord(raw)) continue;
      const { id, storeId, days, paymentPreference, createdAt, approval, reviewedAt, featuredUntil, slot, weekStart, totalAmount, offer } = raw;
      const parsedOffer: PlacementOffer | undefined =
        isRecord(offer) &&
        (offer.kind === "discount" || offer.kind === "free_delivery") &&
        typeof offer.text === "string" &&
        offer.text.length <= 80 &&
        (offer.kind === "free_delivery" ||
          (typeof offer.discountPercent === "number" && offer.discountPercent >= 1 && offer.discountPercent <= 90))
          ? {
              kind: offer.kind,
              text: offer.text,
              ...(offer.kind === "discount" ? { discountPercent: offer.discountPercent as number } : {}),
              ...(typeof offer.promotionId === "string" ? { promotionId: offer.promotionId } : {}),
              ...(offer.kind === "discount" && validText(offer.targetProductId, 80)
                ? {
                    targetProductId: offer.targetProductId,
                    ...(validText(offer.targetProductName, 120) ? { targetProductName: offer.targetProductName } : {}),
                  }
                : {}),
            }
          : undefined;
      const finiteOrNull = (value: unknown): value is number | null =>
        value === null || (typeof value === "number" && Number.isFinite(value));
      if (
        typeof id !== "string" ||
        typeof storeId !== "string" ||
        !isStoreId(storeId) ||
        !PLACEMENT_DAYS.includes(days as PlacementDays) ||
        (paymentPreference !== "pi" && paymentPreference !== "omni") ||
        typeof createdAt !== "number" ||
        !Number.isFinite(createdAt) ||
        (approval !== "pending" && approval !== "approved" && approval !== "rejected") ||
        !finiteOrNull(reviewedAt) ||
        !finiteOrNull(featuredUntil)
      ) {
        continue;
      }
      placementRequests.push({
        id,
        storeId,
        days: days as PlacementDays,
        paymentPreference,
        createdAt,
        approval,
        reviewedAt,
        featuredUntil,
        ...(slot === "hero" || slot === "category" || slot === "promos" ? { slot } : {}),
        ...(typeof weekStart === "number" && Number.isFinite(weekStart) ? { weekStart } : {}),
        ...(typeof totalAmount === "number" && Number.isFinite(totalAmount) && totalAmount >= 0 ? { totalAmount } : {}),
        ...(parsedOffer ? { offer: parsedOffer } : {}),
        ...(raw.omniCharged === true ? { omniCharged: true } : {}),
        ...(raw.omniRefunded === true ? { omniRefunded: true } : {}),
        ...(validText(raw.rejectionNote, 160) ? { rejectionNote: raw.rejectionNote } : {}),
      });
    }
  }

  const adPricing: Record<AdSlotId, AdSlotPricing> = { ...DEFAULT_AD_PRICING };
  // A list saved with older defaults is replaced by the current price list.
  if (isRecord(parsed.adPricing) && parsed.adPricingVersion === AD_PRICING_VERSION) {
    for (const slotId of AD_SLOTS) {
      const raw = parsed.adPricing[slotId];
      if (!isRecord(raw)) continue;
      const positive = (value: unknown, fallback: number) =>
        typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
      adPricing[slotId] = {
        ...DEFAULT_AD_PRICING[slotId],
        pricePi7d: positive(raw.pricePi7d, DEFAULT_AD_PRICING[slotId].pricePi7d),
        priceOmni7d: Math.round(positive(raw.priceOmni7d, DEFAULT_AD_PRICING[slotId].priceOmni7d)),
        weeklyCap: Math.round(positive(raw.weeklyCap, DEFAULT_AD_PRICING[slotId].weeklyCap)),
      };
    }
  }

  const removedProductIds = Array.isArray(parsed.removedProductIds)
    ? parsed.removedProductIds.filter((id): id is string => typeof id === "string").slice(0, 500)
    : [];
  const photos: Record<string, string> = {};
  if (isRecord(parsed.photos)) {
    for (const [id, version] of Object.entries(parsed.photos)) {
      if (typeof version === "string" && /^[\w-]{1,40}$/.test(version)) photos[id] = version;
    }
  }
  // With its photo on the server, a product does not need the copy of this device.
  const productImages: Record<string, string> = {};
  if (isRecord(parsed.productImages)) {
    for (const [productId, image] of Object.entries(parsed.productImages)) {
      if (validProductImage(image) && !photos[productId]) productImages[productId] = image;
    }
  }

  // Lenient too: a broken own store is left out and never takes the others with it.
  const ownStores: Record<string, OwnStore> = {};
  if (isRecord(parsed.ownStores)) {
    for (const [storeId, raw] of Object.entries(parsed.ownStores)) {
      const store = isOwnStoreId(storeId) ? readOwnStore(raw) : null;
      if (store) ownStores[storeId] = store;
    }
  }

  return {
    ownStores,
    customProducts,
    removedProductIds,
    productImages,
    photos,
    stockStatus,
    promotions,
    storeDetails,
    storePauses,
    storeClosures,
    storeSchedules: isRecord(parsed.storeSchedules)
      ? Object.fromEntries(Object.entries(parsed.storeSchedules).filter(([,s]) => validSchedule(s))) as Hours["storeSchedules"] : {},
    storeOpeningStates: isRecord(parsed.storeOpeningStates) ? parsed.storeOpeningStates as Hours["storeOpeningStates"] : {},
    storeOpeningMetrics: isRecord(parsed.storeOpeningMetrics) ? parsed.storeOpeningMetrics as Hours["storeOpeningMetrics"] : {},
    placementRequests,
    adPricing,
    adPricingVersion: AD_PRICING_VERSION,
  };
}

/** Fixed creation date of the preloaded demo promotions (lib/omnidrop/data.ts). */
const DEMO_PROMOTIONS_CREATED_AT = Date.UTC(2026, 10, 1);

/**
 * Adds the preloaded demo promotions (already approved) when they are missing.
 * A demo promotion already in the state keeps its saved approval, so an Admin
 * rejection is respected.
 */
function withDemoPromotions(state: MerchantOperationsState): MerchantOperationsState {
  const missing = DEMO_PROMOTIONS.filter(
    (demo) =>
      STORES.some((store) => store.id === demo.storeId) &&
      !state.promotions.some((promotion) => promotion.id === demo.id),
  );
  if (missing.length === 0) return state;
  return {
    ...state,
    promotions: [
      ...state.promotions,
      ...missing.map(
        (demo): MerchantPromotion => ({
          ...demo,
          createdAt: DEMO_PROMOTIONS_CREATED_AT,
          approval: "approved",
        }),
      ),
    ],
  };
}

/** The demo and a real session share what this browser keeps: the demo only knows the sample stores. */
function withoutOwnStores(state: MerchantOperationsState): MerchantOperationsState {
  const sample = ({ storeId }: { storeId: string }) => !isOwnStoreId(storeId);
  return {
    ...state,
    ownStores: {},
    photos: {},
    customProducts: state.customProducts.filter(sample),
    promotions: state.promotions.filter(sample),
    placementRequests: state.placementRequests.filter(sample),
  };
}

export function MerchantOperationsProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { previewMode } = usePiAuth();
  const [saved, setState] = useState(EMPTY_STATE);
  const state = useMemo(() => (previewMode ? withoutOwnStores(saved) : saved), [previewMode, saved]);
  const [ready, setReady] = useState(false);
  const [canPersist, setCanPersist] = useState(false);
  const [storageError, setStorageError] = useState(false);

  useEffect(() => {
    try {
      const serialized = window.localStorage.getItem(STORAGE_KEY);
      setState(
        withDemoPromotions(serialized !== null ? parseState(serialized) : EMPTY_STATE),
      );
      setCanPersist(true);
    } catch (error) {
      console.error("Could not load merchant operations:", error);
      setStorageError(true);
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    if (!ready || !canPersist) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
      setStorageError(false);
    } catch (error) {
      console.error("Could not save merchant operations:", error);
      setStorageError(true);
    }
  }, [canPersist, ready, saved]);

  useEffect(() => {
    function syncStoredState(event: StorageEvent) {
      if (event.key !== STORAGE_KEY && event.key !== null) return;
      try {
        setState(
          withDemoPromotions(
            event.newValue === null ? EMPTY_STATE : parseState(event.newValue),
          ),
        );
        setCanPersist(true);
        setStorageError(false);
      } catch (error) {
        console.error("Could not sync merchant operations:", error);
        setStorageError(true);
      }
    }

    window.addEventListener("storage", syncStoredState);
    return () => window.removeEventListener("storage", syncStoredState);
  }, []);

  // Bloque 4C: catalog additions, stock, pauses, closures, promotions,
  // placements and ad prices are shared through /api/shared-state when the
  // demo sync key or a Pi session is active (the photos go through /api/stores/photo).
  // A demo reset here is shared too, so every device starts clean.
  const applyRemoteOperations = useCallback((updates: SharedSections) => {
    setState((current) => {
      try {
        return withDemoPromotions(parseState(JSON.stringify({ ...current, ...updates })));
      } catch (error) {
        console.warn("Shared merchant operations ignored:", error);
        return current;
      }
    });
  }, []);
  const { productImages: _productImages, ...sharedSections } = state;
  useSharedStateSync("merchant_operations", ready && canPersist, sharedSections, applyRemoteOperations);

  const products = useMemo(
    () => [...PRODUCTS, ...state.customProducts],
    [state.customProducts],
  );

  const stores = useMemo(() => {
    const own = Object.entries(state.ownStores);
    // getStore() finds them from this same render on, in every screen below.
    setOwnStores(own.map(([id, store]) => toStore(id, store)));
    return [...STORES, ...own.flatMap(([id, store]) => (isPublished(store) ? [toStore(id, store)] : []))];
  }, [state.ownStores]);

  const applyOwnStore = useCallback(
    (storeId: string, store: OwnStore) =>
      setState((current) => ({ ...current, ownStores: { ...current.ownStores, [storeId]: store } })),
    [],
  );

  const getStoreDetails = useCallback(
    (storeId: string) => {
      const store = getStore(storeId);
      return store ? { ...store, ...state.storeDetails[storeId] } : undefined;
    },
    [state.storeDetails, stores],
  );

  const isProductRemoved = useCallback(
    (productId: string) => state.removedProductIds.includes(productId),
    [state.removedProductIds],
  );

  // A product taken off the menu can no longer be bought (also blocks it in a cart).
  const isProductInStock = useCallback(
    (productId: string) => !state.removedProductIds.includes(productId) && (state.stockStatus[productId] ?? true),
    [state.removedProductIds, state.stockStatus],
  );

  const removeProduct = useCallback((productId: string) => {
    setState((current) =>
      current.removedProductIds.includes(productId)
        ? current
        : { ...current, removedProductIds: [...current.removedProductIds, productId] },
    );
  }, []);

  const restoreProduct = useCallback((productId: string) => {
    setState((current) => ({
      ...current,
      removedProductIds: current.removedProductIds.filter((id) => id !== productId),
    }));
  }, []);

  const getStorePhoto = useCallback(
    (id: string) => (state.photos[id] ? photoUrl(id, state.photos[id]) : undefined),
    [state.photos],
  );
  const getProductImage = useCallback(
    (productId: string) => getStorePhoto(productId) ?? state.productImages[productId],
    [getStorePhoto, state.productImages],
  );

  const savePhoto = useCallback(async (id: string, image: string | null) => {
    const data = previewMode ? null : await callApi("/api/stores/photo", { id, image }).then((answer) => answer.data, () => null);
    if (!previewMode && !data?.ok) return false;
    setState((current) => {
      const { [id]: _copy, ...productImages } = current.productImages;
      const { [id]: _version, ...photos } = current.photos;
      if (previewMode) return { ...current, productImages: image ? { ...productImages, [id]: image } : productImages };
      return { ...current, productImages, photos: data.version ? { ...photos, [id]: data.version } : photos };
    });
    return true;
  }, [previewMode]);

  const addProduct = useCallback(
    (input: Omit<Product, "id">, image?: string) => {
      const name = input.name.trim();
      const unit = input.unit.trim();
      if (!ready) throw new Error("Merchant data is still loading.");
      if (!getStore(input.storeId)) {
        throw new Error("The selected store is invalid.");
      }
      // The server keeps no more than these: a new one would disappear by itself.
      if (
        isOwnStoreId(input.storeId) &&
        state.customProducts.filter((product) => product.storeId === input.storeId).length >= STORE_LIMITS.products
      ) {
        throw new Error("The menu of this store is full.");
      }
      if (!validText(name, 80) || !validText(unit, 30)) {
        throw new Error("Product name or unit is invalid.");
      }
      if (!Number.isFinite(input.price) || input.price <= 0) {
        throw new Error("Product price is invalid.");
      }
      if (image !== undefined && !validProductImage(image)) {
        throw new Error("Product photo is invalid or too large.");
      }

      const product: Product = {
        ...input,
        id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name,
        unit,
      };
      setState((current) => ({
        ...current,
        customProducts: [...current.customProducts, product],
        ...(image ? { productImages: { ...current.productImages, [product.id]: image } } : {}),
      }));
      return product;
    },
    [ready, state.customProducts],
  );

  const setProductInStock = useCallback(
    (productId: string, inStock: boolean) => {
      if (!products.some((product) => product.id === productId)) {
        throw new Error("The selected product does not exist.");
      }
      setState((current) => ({
        ...current,
        stockStatus: { ...current.stockStatus, [productId]: inStock },
      }));
    },
    [products],
  );

  const addPromotion = useCallback(
    (input: Omit<MerchantPromotion, "id" | "createdAt" | "approval">) => {
      const title = input.title.trim();
      if (!ready) throw new Error("Merchant data is still loading.");
      if (!getStore(input.storeId) || !validText(title, 80)) {
        throw new Error("Promotion details are invalid.");
      }
      if (
        input.kind === "discount" &&
        (!Number.isFinite(input.discountPercent) ||
          input.discountPercent === undefined ||
          input.discountPercent < 1 ||
          input.discountPercent > 90)
      ) {
        throw new Error("Promotion discount is invalid.");
      }

      const promotion: MerchantPromotion = {
        ...input,
        id: `promo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        title,
        createdAt: Date.now(),
        approval: "pending",
      };
      setState((current) => ({
        ...current,
        promotions: [promotion, ...current.promotions].slice(0, 100),
      }));
      return promotion;
    },
    [ready],
  );

  const setPromotionApproval = useCallback(
    (promotionId: string, approval: MerchantPromotionApproval) => {
      if (!ready) throw new Error("Merchant data is still loading.");
      if (!state.promotions.some((promotion) => promotion.id === promotionId)) {
        throw new Error("The selected promotion does not exist.");
      }
      setState((current) => ({
        ...current,
        promotions: current.promotions.map((promotion) =>
          promotion.id === promotionId ? { ...promotion, approval } : promotion,
        ),
      }));
    },
    [ready, state.promotions],
  );

  const updateStoreDetails = useCallback(
    (storeId: string, patch: StoreDetails) => {
      if (!getStore(storeId)) throw new Error("The selected store does not exist.");
      const details: StoreDetails = {};
      for (const field of STORE_FIELDS) {
        const value = patch[field];
        if (value !== undefined) {
          const trimmed = value.trim();
          if (!validText(trimmed, field === "address" ? 160 : 80)) {
            throw new Error(`Store ${field} is invalid.`);
          }
          details[field] = trimmed;
        }
      }
      if (patch.pickupPoint) {
        const pickupPoint = readCoveredPoint(patch.pickupPoint);
        if (!pickupPoint) throw new Error("Store pickup point is outside the coverage.");
        details.pickupPoint = pickupPoint;
      }
      setState((current) => ({
        ...current,
        storeDetails: {
          ...current.storeDetails,
          [storeId]: { ...current.storeDetails[storeId], ...details },
        },
      }));
    },
    [],
  );

  // Mainnet: the sample promotions are not real offers.
  const noSamples = isMainnetBlocked() && !previewMode;
  const getApprovedPromotions = useCallback(
    (): MerchantPromotion[] =>
      state.promotions.filter(
        (promotion) =>
          promotion.approval === "approved" && !(noSamples && DEMO_PROMOTIONS.some((demo) => demo.id === promotion.id)),
      ),
    [state.promotions, noSamples],
  );

  const getStorePause = useCallback(
    (storeId: string) => {
      const pause = state.storePauses[storeId];
      return isPauseActive(pause, Date.now()) ? pause : null;
    },
    [state.storePauses],
  );

  // The open demo and Mainnet, which takes no orders, have no hours: they can be explored at any time.
  const hours = useMemo(
    () => (previewMode || isMainnetBlocked() ? state : { ...state, storeSchedules: withStandardHours(state.storeSchedules) }),
    [previewMode, state],
  );
  // Schedule boundaries occur on minute ticks. Exceptional openings may
  // expire between ticks. Recompute immediately after a background tab wakes.
  const [clock, setClock] = useState(0);
  useEffect(() => {
    if (!Object.values(hours.storeSchedules).some(schedule => schedule.enabled)) return;
    let timer: number;
    function scheduleTick() {
      const now = Date.now();
      let delay = 60_000 - (now % 60_000);
      for (const opening of Object.values(state.storeOpeningStates)) {
        if (opening.openUntil && opening.openUntil > now) delay = Math.min(delay, opening.openUntil - now);
      }
      timer = window.setTimeout(refresh, delay + 25);
    }
    function refresh() {
      window.clearTimeout(timer);
      setClock(Date.now());
      scheduleTick();
    }
    scheduleTick();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [hours.storeSchedules, state.storeOpeningStates]);
  const availability = useCallback(
    (id: string, active = true) => availabilityFor(hours, id, Date.now(), active),
    [hours, clock],
  );
  const isStoreClosed = useCallback((id: string) => {
    const status = availability(id).status;
    return status === "closed" || status === "opening_soon" || status === "awaiting_confirmation";
  }, [availability]);
  const isStorePaused = useCallback((id: string) => !availability(id).canAcceptOrders, [availability]);
  const updateHours = useCallback(async (id: string, action: HoursAction, preview: boolean) => {
    const remote = await sendHoursAction(id, action, preview);
    if (remote) applyRemoteOperations(remote);
    else setState(current => ({ ...current, ...changeHours(current, id, action, Date.now()) }));
  }, [applyRemoteOperations]);

  const getPlacementWeekUsage = useCallback(
    (slot: AdSlotId, weekStart: number) => {
      const cap = state.adPricing[slot].weeklyCap;
      const weekEnd = weekStart + WEEK_MS;
      // Requests (pending or approved) whose period touches this week.
      const requested = state.placementRequests.filter((request) => {
        if (request.slot !== slot || request.weekStart === undefined || request.approval === "rejected") return false;
        const end = request.weekStart + request.days * DAY_MS;
        return request.weekStart < weekEnd && end > weekStart;
      }).length;
      return { booked: Math.min(cap, demoPlacementBookings(slot, weekStart, cap) + requested), cap };
    },
    [state.adPricing, state.placementRequests],
  );

  const getLivePlacements = useCallback(
    (slot: AdSlotId) => {
      const now = Date.now();
      return state.placementRequests.filter(
        (request) =>
          request.approval === "approved" &&
          (request.slot ?? "category") === slot &&
          (request.weekStart ?? request.reviewedAt ?? 0) <= now &&
          (request.featuredUntil ?? 0) > now,
      );
    },
    [state.placementRequests],
  );

  const getLivePlacementStoreIds = useCallback(
    (slot: AdSlotId) => [...new Set(getLivePlacements(slot).map((request) => request.storeId))],
    [getLivePlacements],
  );

  const resetMerchantDemoState = useCallback(() => {
    // Also drops the cart promotions created by approved placements.
    setState((current) => ({
      ...current,
      placementRequests: [],
      promotions: current.promotions.filter((promotion) => !promotion.id.startsWith(PLACEMENT_OFFER_PROMOTION_PREFIX)),
    }));
  }, []);

  const updateAdPricing = useCallback(
    (slot: AdSlotId, patch: Partial<AdSlotPricing>) => {
      setState((current) => {
        const next = { ...current.adPricing[slot] };
        if (patch.pricePi7d !== undefined && Number.isFinite(patch.pricePi7d) && patch.pricePi7d > 0) {
          next.pricePi7d = Math.round(patch.pricePi7d * 100) / 100;
        }
        if (patch.priceOmni7d !== undefined && Number.isFinite(patch.priceOmni7d) && patch.priceOmni7d > 0) {
          next.priceOmni7d = Math.round(patch.priceOmni7d);
        }
        if (patch.weeklyCap !== undefined && Number.isFinite(patch.weeklyCap) && patch.weeklyCap >= 1) {
          next.weeklyCap = Math.min(20, Math.round(patch.weeklyCap));
        }
        return { ...current, adPricing: { ...current.adPricing, [slot]: next } };
      });
    },
    [],
  );

  const requestPlacement = useCallback(
    (
      storeId: string,
      booking: {
        slot: AdSlotId;
        weekStart: number;
        days: PlacementDays;
        paymentPreference: PlacementRequest["paymentPreference"];
        offer: PlacementOffer;
        omniCharged?: boolean;
      },
    ) => {
      const { slot, weekStart, days, paymentPreference } = booking;
      // A paid placement must carry a real offer: a linked approved promotion
      // of this store, or a discount / free delivery defined for the campaign.
      const linked = booking.offer.promotionId
        ? state.promotions.find(
            (promotion) =>
              promotion.id === booking.offer.promotionId &&
              promotion.storeId === storeId &&
              promotion.approval === "approved",
          )
        : undefined;
      if (booking.offer.promotionId && !linked) throw new Error("The linked promotion is not approved.");
      // The short text is optional ("" is valid): the ad then shows only store + offer.
      const offerText = (linked?.title ?? booking.offer.text).trim().slice(0, 80);
      const offer: PlacementOffer = linked
        ? {
            kind: linked.kind,
            text: linked.title,
            promotionId: linked.id,
            ...(linked.kind === "discount" ? { discountPercent: linked.discountPercent } : {}),
          }
        : booking.offer.kind === "discount"
          ? (() => {
              const percent = booking.offer.discountPercent;
              if (!PLACEMENT_DISCOUNT_OPTIONS.includes(percent as (typeof PLACEMENT_DISCOUNT_OPTIONS)[number])) {
                throw new Error("Choose one of the allowed discounts.");
              }
              // Optional target: one product of this store (checked against its catalog).
              const target = booking.offer.targetProductId
                ? products.find(
                    (product) => product.id === booking.offer.targetProductId && product.storeId === storeId,
                  )
                : undefined;
              if (booking.offer.targetProductId && !target) throw new Error("The chosen product is not in this store.");
              return {
                kind: "discount" as const,
                discountPercent: percent,
                text: offerText,
                ...(target ? { targetProductId: target.id, targetProductName: target.name } : {}),
              };
            })()
          : { kind: "free_delivery" as const, text: offerText };
      if (!ready) throw new Error("Merchant data is still loading.");
      if (!getStore(storeId)) throw new Error("The selected store does not exist.");
      if (!PLACEMENT_DAYS.includes(days)) throw new Error("Placement length is invalid.");
      if (!AD_SLOTS.includes(slot)) throw new Error("Placement type is invalid.");
      if (!placementWeekOptions().includes(weekStart)) throw new Error("Start week is not bookable.");
      // One request per store, placement, period and target (whole store or the same
      // product): no duplicates while pending or approved. A store-wide campaign and a
      // product campaign can run together.
      const bookingEnd = weekStart + days * DAY_MS;
      const bookingTarget = booking.offer.targetProductId ?? null;
      const duplicate = state.placementRequests.some(
        (request) =>
          request.storeId === storeId &&
          request.slot === slot &&
          (request.offer?.targetProductId ?? null) === bookingTarget &&
          request.weekStart !== undefined &&
          request.approval !== "rejected" &&
          (request.approval === "pending" || (request.featuredUntil ?? 0) > Date.now()) &&
          request.weekStart < bookingEnd &&
          request.weekStart + request.days * DAY_MS > weekStart,
      );
      if (duplicate) throw new Error("DUPLICATE_PLACEMENT");
      // Every week the booking covers must have a free spot.
      for (let week = weekStart; week < weekStart + days * DAY_MS; week += WEEK_MS) {
        const usage = getPlacementWeekUsage(slot, startOfPlacementWeek(week + 2 * 3_600_000));
        if (usage.booked >= usage.cap) throw new Error("That week is full for this placement.");
      }
      const request: PlacementRequest = {
        id: `placement-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        storeId,
        days,
        paymentPreference,
        slot,
        weekStart,
        totalAmount: getPlacementTotal(
          state.adPricing[slot],
          days,
          paymentPreference,
          getOfferAdDiscount(offer.kind, offer.discountPercent),
        ),
        offer,
        ...(paymentPreference === "omni" && booking.omniCharged ? { omniCharged: true } : {}),
        createdAt: Date.now(),
        approval: "pending",
        reviewedAt: null,
        featuredUntil: null,
      };
      setState((current) => ({
        ...current,
        placementRequests: [request, ...current.placementRequests].slice(0, 100),
      }));
      return request;
    },
    [getPlacementWeekUsage, products, ready, state.adPricing, state.placementRequests, state.promotions],
  );

  const setPlacementApproval = useCallback(
    (
      requestId: string,
      approval: MerchantPromotionApproval,
      options: { offerText?: string; rejectionNote?: string } = {},
    ) => {
      if (!state.placementRequests.some((request) => request.id === requestId)) {
        throw new Error("The selected placement request does not exist.");
      }
      const now = Date.now();
      // Text edited by /admin before approving (trimmed; may be empty).
      const editedText =
        approval === "approved" && options.offerText !== undefined
          ? options.offerText.trim().slice(0, 80)
          : undefined;
      const note =
        approval === "rejected" && options.rejectionNote?.trim()
          ? options.rejectionNote.trim().slice(0, 160)
          : undefined;
      setState((current) => {
        const found = current.placementRequests.find((request) => request.id === requestId);
        const target =
          found && found.offer && editedText !== undefined
            ? { ...found, offer: { ...found.offer, text: editedText } }
            : found;
        // Approving a placement whose offer was defined for the campaign creates
        // the matching approved promotion, so the cart applies it automatically.
        const offerPromotionId = `${PLACEMENT_OFFER_PROMOTION_PREFIX}${requestId}`;
        const needsPromotion =
          approval === "approved" &&
          target?.offer !== undefined &&
          target.offer.promotionId === undefined &&
          !current.promotions.some((promotion) => promotion.id === offerPromotionId);
        const promotions =
          needsPromotion && target?.offer
            ? [
                {
                  id: offerPromotionId,
                  storeId: target.storeId,
                  // The promotion needs a title: the offer text, or the offer itself.
                  title:
                    target.offer.text ||
                    (target.offer.kind === "discount" ? `${target.offer.discountPercent}% OFF` : "customer.promotions.freeDelivery"),
                  kind: target.offer.kind,
                  ...(target.offer.kind === "discount" ? { discountPercent: target.offer.discountPercent } : {}),
                  ...(target.offer.targetProductId
                    ? { targetProductId: target.offer.targetProductId, targetProductName: target.offer.targetProductName }
                    : {}),
                  createdAt: now,
                  approval: "approved" as const,
                },
                ...current.promotions,
              ].slice(0, 100)
            : current.promotions;
        return {
        ...current,
        promotions,
        placementRequests: current.placementRequests.map((request) =>
          request.id === requestId
            ? {
                ...request,
                ...(target?.offer ? { offer: target.offer } : {}),
                ...(needsPromotion && target?.offer
                  ? { offer: { ...target.offer, promotionId: offerPromotionId } }
                  : {}),
                ...(note ? { rejectionNote: note } : {}),
                // /admin refunds the $OMNI when it rejects; mark it so it happens once.
                ...(approval === "rejected" && request.omniCharged ? { omniRefunded: true } : {}),
                approval,
                reviewedAt: approval === "pending" ? null : now,
                // Starts at the booked week (or at approval, if later).
                featuredUntil:
                  approval === "approved"
                    ? Math.max(now, request.weekStart ?? now) + request.days * 86_400_000
                    : null,
              }
            : request,
        ),
        };
      });
    },
    [state.placementRequests],
  );

  const getPlacementFeaturedUntil = useCallback(
    (storeId: string) => {
      const now = Date.now();
      const ends = state.placementRequests
        .filter(
          (request) =>
            request.storeId === storeId &&
            request.approval === "approved" &&
            request.featuredUntil !== null &&
            request.featuredUntil > now,
        )
        .map((request) => request.featuredUntil as number);
      return ends.length > 0 ? Math.max(...ends) : null;
    },
    [state.placementRequests],
  );

  // A timed pause ends by itself: drop it when its time is up.
  useEffect(() => {
    const now = Date.now();
    const ends = Object.values(state.storePauses)
      .map((pause) => pause.until)
      .filter((until): until is number => until !== null);
    if (ends.length === 0) return;
    const clearExpired = () =>
      setState((current) => {
        const at = Date.now();
        const kept = Object.fromEntries(
          Object.entries(current.storePauses).filter(([, pause]) => isPauseActive(pause, at)),
        );
        return Object.keys(kept).length === Object.keys(current.storePauses).length
          ? current
          : { ...current, storePauses: kept };
      });
    const nextEnd = Math.min(...ends);
    if (nextEnd <= now) {
      clearExpired();
      return;
    }
    const timeoutId = window.setTimeout(clearExpired, nextEnd - now + 50);
    return () => window.clearTimeout(timeoutId);
  }, [state.storePauses]);

  const value = useMemo<MerchantOperationsContextValue>(
    () => ({
      ready,
      storageError,
      stores,
      ownStores: state.ownStores,
      applyOwnStore,
      products,
      promotions: state.promotions,
      getStoreDetails,
      isProductInStock,
      addProduct,
      removeProduct,
      restoreProduct,
      isProductRemoved,
      getProductImage,
      getStorePhoto,
      savePhoto,
      setProductInStock,
      addPromotion,
      setPromotionApproval,
      updateStoreDetails,
      getApprovedPromotions,
      hours,
      availability,
      updateHours,
      getStorePause,
      isStorePaused,
      isStoreClosed,
      placementRequests: state.placementRequests,
      requestPlacement,
      setPlacementApproval,
      getPlacementFeaturedUntil,
      adPricing: state.adPricing,
      updateAdPricing,
      getPlacementWeekUsage,
      getLivePlacementStoreIds,
      getLivePlacements,
      resetMerchantDemoState,
    }),
    [
      getLivePlacements,
      getLivePlacementStoreIds,
      resetMerchantDemoState,
      stores,
      applyOwnStore,
      state,
      availability,
      updateHours,
      state.adPricing,
      updateAdPricing,
      getPlacementWeekUsage,
      isStoreClosed,
      state.placementRequests,
      requestPlacement,
      setPlacementApproval,
      getPlacementFeaturedUntil,
      getStorePause,
      isStorePaused,
      addProduct,
      addPromotion,
      getStoreDetails,
      isProductInStock,
      removeProduct,
      restoreProduct,
      isProductRemoved,
      getProductImage,
      getStorePhoto,
      savePhoto,
      products,
      ready,
      setPromotionApproval,
      setProductInStock,
      state.promotions,
      storageError,
      updateStoreDetails,
      getApprovedPromotions,
    ],
  );

  return (
    <MerchantOperationsContext.Provider value={value}>
      {children}
    </MerchantOperationsContext.Provider>
  );
}

export function useMerchantOperations() {
  const context = useContext(MerchantOperationsContext);
  if (!context) {
    throw new Error(
      "useMerchantOperations must be used within a MerchantOperationsProvider",
    );
  }
  return context;
}

const UPLOAD_TRIES = 5;

/**
 * v1.5.2: the photos of the products that are only in this device go up by themselves, one at a time, while the panel of
 * their store is open. A new product reaches the server a moment after it is added: what fails is tried again.
 */
export function usePhotoUpload(storeId: string, enabled: boolean): void {
  const { products, getProductImage, isProductRemoved, savePhoto } = useMerchantOperations();
  const tries = useRef<Record<string, number>>({});
  const [, setTurn] = useState(0);
  const local = (id: string) => {
    const image = getProductImage(id);
    return image?.startsWith("data:") && !isProductRemoved(id) && (tries.current[id] ?? 0) < UPLOAD_TRIES ? image : undefined;
  };
  const id = enabled ? products.find((product) => product.storeId === storeId && local(product.id))?.id : undefined;
  const image = id && local(id);
  const tried = id ? tries.current[id] ?? 0 : 0;
  useEffect(() => {
    if (!id || !image) return;
    const timer = window.setTimeout(async () => {
      tries.current[id] = tried + 1;
      await savePhoto(id, image);
      setTurn((turn) => turn + 1);
    }, tried > 0 ? 8_000 : 1_500);
    return () => window.clearTimeout(timer);
  }, [id, image, tried, savePhoto]);
}
