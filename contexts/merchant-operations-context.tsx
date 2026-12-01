"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  DEMO_PROMOTIONS,
  PRODUCTS,
  STORES,
  getStore,
  type Product,
  type Store,
} from "@/lib/omnidrop/data";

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
}

type StoreDetails = Partial<Pick<Store, (typeof STORE_FIELDS)[number]>>;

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

/** Advertising placements, from most to least exposure. */
export type AdSlotId = "hero" | "category" | "promos";
export const AD_SLOTS: AdSlotId[] = ["hero", "category", "promos"];

/** Price per 7 days (Pi and $OMNI) and stores per week for one placement. Editable from /admin. */
export interface AdSlotPricing {
  label: string;
  description: string;
  pricePi7d: number;
  priceOmni7d: number;
  weeklyCap: number;
}

export const DEFAULT_AD_PRICING: Record<AdSlotId, AdSlotPricing> = {
  hero: {
    label: "Portada Principal (Hero Banner)",
    description: "Máxima exposición en la portada del Cliente.",
    pricePi7d: 25,
    priceOmni7d: 100,
    weeklyCap: 2,
  },
  category: {
    label: "Top de Categoría / Rubro",
    description: "Primeros puestos en el listado de tu rubro.",
    pricePi7d: 12,
    priceOmni7d: 48,
    weeklyCap: 3,
  },
  promos: {
    label: "Sección Promociones y Zona",
    description: "Visible en Promociones y en tu zona.",
    pricePi7d: 6,
    priceOmni7d: 24,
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
export function getPlacementTotal(pricing: AdSlotPricing, days: PlacementDays, currency: "pi" | "omni"): number {
  return currency === "pi"
    ? Math.round(((pricing.pricePi7d * days) / 7) * 100) / 100
    : Math.ceil((pricing.priceOmni7d * days) / 7);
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

/** Simulated bookings of other stores this week: always leaves at least 1 spot (1/2, 2/3, 3/5). */
const THIS_WEEK_DEMO_BOOKINGS: Record<AdSlotId, number> = { hero: 1, category: 2, promos: 3 };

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
  createdAt: number;
  approval: MerchantPromotionApproval;
  reviewedAt: number | null;
  featuredUntil: number | null;
}

interface MerchantOperationsState {
  customProducts: Product[];
  stockStatus: Record<string, boolean>;
  promotions: MerchantPromotion[];
  storeDetails: Record<string, StoreDetails>;
  storePauses: Record<string, StorePause>;
  /** Stores the merchant closed (closedSince). Closed also counts as paused. */
  storeClosures: Record<string, number>;
  placementRequests: PlacementRequest[];
  /** Advertising price list (editable from /admin). */
  adPricing: Record<AdSlotId, AdSlotPricing>;
}

function isPauseActive(pause: StorePause | undefined, now: number): pause is StorePause {
  return pause !== undefined && (pause.until === null || pause.until > now);
}

interface MerchantOperationsContextValue {
  ready: boolean;
  storageError: boolean;
  products: Product[];
  promotions: MerchantPromotion[];
  getStoreDetails: (storeId: string) => Store | undefined;
  isProductInStock: (productId: string) => boolean;
  addProduct: (input: Omit<Product, "id">) => Product;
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
  /** Pauses new orders for 15 or 30 minutes, or until resumed (null). */
  pauseStore: (storeId: string, minutes: StorePauseMinutes) => void;
  resumeStore: (storeId: string) => void;
  /** Closed by the merchant (not an Admin suspension). */
  isStoreClosed: (storeId: string) => boolean;
  closeStore: (storeId: string) => void;
  /** Opens the store: clears both the closure and any pause. */
  openStore: (storeId: string) => void;
  placementRequests: PlacementRequest[];
  /** Books a placement from the catalog; throws if the week is full. */
  requestPlacement: (
    storeId: string,
    booking: {
      slot: AdSlotId;
      weekStart: number;
      days: PlacementDays;
      paymentPreference: PlacementRequest["paymentPreference"];
    },
  ) => PlacementRequest;
  /** Advertising price list and its editor (for /admin). */
  adPricing: Record<AdSlotId, AdSlotPricing>;
  updateAdPricing: (slot: AdSlotId, patch: Partial<Omit<AdSlotPricing, "label" | "description">>) => void;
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
  setPlacementApproval: (requestId: string, approval: MerchantPromotionApproval) => void;
  /** End of the active approved Featured Placement, or null. */
  getPlacementFeaturedUntil: (storeId: string) => number | null;
}

const EMPTY_STATE: MerchantOperationsState = {
  customProducts: [],
  stockStatus: {},
  promotions: [],
  storeDetails: {},
  storePauses: {},
  storeClosures: {},
  placementRequests: [],
  adPricing: DEFAULT_AD_PRICING,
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
        !STORES.some((store) => store.id === storeId) ||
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
        !STORES.some((store) => store.id === storeId) ||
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
        title: title.trim(),
        kind,
        ...(kind === "discount" ? { discountPercent: discountPercent as number } : {}),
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
      if (!STORES.some((store) => store.id === storeId) || !isRecord(rawDetails)) {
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
      storeDetails[storeId] = details;
    }
  }

  // Lenient: an invalid or expired pause is dropped, the store just reopens.
  const storePauses: Record<string, StorePause> = {};
  if (isRecord(parsed.storePauses)) {
    const now = Date.now();
    for (const [storeId, rawPause] of Object.entries(parsed.storePauses)) {
      if (!STORES.some((store) => store.id === storeId) || !isRecord(rawPause)) continue;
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
      if (STORES.some((store) => store.id === storeId) && typeof since === "number" && Number.isFinite(since)) {
        storeClosures[storeId] = since;
      }
    }
  }
  const placementRequests: PlacementRequest[] = [];
  if (Array.isArray(parsed.placementRequests)) {
    for (const raw of parsed.placementRequests) {
      if (!isRecord(raw)) continue;
      const { id, storeId, days, paymentPreference, createdAt, approval, reviewedAt, featuredUntil, slot, weekStart, totalAmount } = raw;
      const finiteOrNull = (value: unknown): value is number | null =>
        value === null || (typeof value === "number" && Number.isFinite(value));
      if (
        typeof id !== "string" ||
        typeof storeId !== "string" ||
        !STORES.some((store) => store.id === storeId) ||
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
      });
    }
  }

  const adPricing: Record<AdSlotId, AdSlotPricing> = { ...DEFAULT_AD_PRICING };
  if (isRecord(parsed.adPricing)) {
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

  return {
    customProducts,
    stockStatus,
    promotions,
    storeDetails,
    storePauses,
    storeClosures,
    placementRequests,
    adPricing,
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

export function MerchantOperationsProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [state, setState] = useState(EMPTY_STATE);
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
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      setStorageError(false);
    } catch (error) {
      console.error("Could not save merchant operations:", error);
      setStorageError(true);
    }
  }, [canPersist, ready, state]);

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

  const products = useMemo(
    () => [...PRODUCTS, ...state.customProducts],
    [state.customProducts],
  );

  const getStoreDetails = useCallback(
    (storeId: string) => {
      const store = getStore(storeId);
      return store ? { ...store, ...state.storeDetails[storeId] } : undefined;
    },
    [state.storeDetails],
  );

  const isProductInStock = useCallback(
    (productId: string) => state.stockStatus[productId] ?? true,
    [state.stockStatus],
  );

  const addProduct = useCallback(
    (input: Omit<Product, "id">) => {
      const name = input.name.trim();
      const unit = input.unit.trim();
      if (!ready) throw new Error("Merchant data is still loading.");
      if (!STORES.some((store) => store.id === input.storeId)) {
        throw new Error("The selected store is invalid.");
      }
      if (!validText(name, 80) || !validText(unit, 30)) {
        throw new Error("Product name or unit is invalid.");
      }
      if (!Number.isFinite(input.price) || input.price <= 0) {
        throw new Error("Product price is invalid.");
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
      }));
      return product;
    },
    [ready],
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
      if (!STORES.some((store) => store.id === input.storeId) || !validText(title, 80)) {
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

  const getApprovedPromotions = useCallback(
    (): MerchantPromotion[] =>
      state.promotions.filter((promotion) => promotion.approval === "approved"),
    [state.promotions],
  );

  const getStorePause = useCallback(
    (storeId: string) => {
      const pause = state.storePauses[storeId];
      return isPauseActive(pause, Date.now()) ? pause : null;
    },
    [state.storePauses],
  );

  const isStoreClosed = useCallback(
    (storeId: string) => state.storeClosures[storeId] !== undefined,
    [state.storeClosures],
  );

  // Closed counts as paused, so the existing checks (Customer cards, store
  // menu and checkout in lib/omnidrop/store.tsx) also block a closed store.
  const isStorePaused = useCallback(
    (storeId: string) => isStoreClosed(storeId) || getStorePause(storeId) !== null,
    [getStorePause, isStoreClosed],
  );

  const closeStore = useCallback((storeId: string) => {
    if (!getStore(storeId)) throw new Error("The selected store does not exist.");
    setState((current) => ({
      ...current,
      storeClosures: { ...current.storeClosures, [storeId]: Date.now() },
    }));
  }, []);

  const openStore = useCallback((storeId: string) => {
    setState((current) => {
      if (!current.storeClosures[storeId] && !current.storePauses[storeId]) return current;
      const storeClosures = { ...current.storeClosures };
      const storePauses = { ...current.storePauses };
      delete storeClosures[storeId];
      delete storePauses[storeId];
      return { ...current, storeClosures, storePauses };
    });
  }, []);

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

  const getLivePlacementStoreIds = useCallback(
    (slot: AdSlotId) => {
      const now = Date.now();
      const ids = state.placementRequests
        .filter(
          (request) =>
            request.approval === "approved" &&
            (request.slot ?? "category") === slot &&
            (request.weekStart ?? request.reviewedAt ?? 0) <= now &&
            (request.featuredUntil ?? 0) > now,
        )
        .map((request) => request.storeId);
      return [...new Set(ids)];
    },
    [state.placementRequests],
  );

  const resetMerchantDemoState = useCallback(() => {
    setState((current) => ({ ...current, placementRequests: [] }));
  }, []);

  const updateAdPricing = useCallback(
    (slot: AdSlotId, patch: Partial<Omit<AdSlotPricing, "label" | "description">>) => {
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
      },
    ) => {
      const { slot, weekStart, days, paymentPreference } = booking;
      if (!ready) throw new Error("Merchant data is still loading.");
      if (!getStore(storeId)) throw new Error("The selected store does not exist.");
      if (!PLACEMENT_DAYS.includes(days)) throw new Error("Placement length is invalid.");
      if (!AD_SLOTS.includes(slot)) throw new Error("Placement type is invalid.");
      if (!placementWeekOptions().includes(weekStart)) throw new Error("Start week is not bookable.");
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
        totalAmount: getPlacementTotal(state.adPricing[slot], days, paymentPreference),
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
    [getPlacementWeekUsage, ready, state.adPricing],
  );

  const setPlacementApproval = useCallback(
    (requestId: string, approval: MerchantPromotionApproval) => {
      if (!state.placementRequests.some((request) => request.id === requestId)) {
        throw new Error("The selected placement request does not exist.");
      }
      const now = Date.now();
      setState((current) => ({
        ...current,
        placementRequests: current.placementRequests.map((request) =>
          request.id === requestId
            ? {
                ...request,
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
      }));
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

  const pauseStore = useCallback((storeId: string, minutes: StorePauseMinutes) => {
    if (!getStore(storeId)) throw new Error("The selected store does not exist.");
    if (minutes !== 15 && minutes !== 30 && minutes !== null) {
      throw new Error("Pause length is invalid.");
    }
    const now = Date.now();
    setState((current) => ({
      ...current,
      storePauses: {
        ...current.storePauses,
        [storeId]: { since: now, until: minutes === null ? null : now + minutes * 60_000 },
      },
    }));
  }, []);

  const resumeStore = useCallback((storeId: string) => {
    setState((current) => {
      if (!current.storePauses[storeId]) return current;
      const storePauses = { ...current.storePauses };
      delete storePauses[storeId];
      return { ...current, storePauses };
    });
  }, []);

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
      products,
      promotions: state.promotions,
      getStoreDetails,
      isProductInStock,
      addProduct,
      setProductInStock,
      addPromotion,
      setPromotionApproval,
      updateStoreDetails,
      getApprovedPromotions,
      getStorePause,
      isStorePaused,
      pauseStore,
      resumeStore,
      isStoreClosed,
      closeStore,
      openStore,
      placementRequests: state.placementRequests,
      requestPlacement,
      setPlacementApproval,
      getPlacementFeaturedUntil,
      adPricing: state.adPricing,
      updateAdPricing,
      getPlacementWeekUsage,
      getLivePlacementStoreIds,
      resetMerchantDemoState,
    }),
    [
      getLivePlacementStoreIds,
      resetMerchantDemoState,
      state.adPricing,
      updateAdPricing,
      getPlacementWeekUsage,
      isStoreClosed,
      closeStore,
      openStore,
      state.placementRequests,
      requestPlacement,
      setPlacementApproval,
      getPlacementFeaturedUntil,
      getStorePause,
      isStorePaused,
      pauseStore,
      resumeStore,
      addProduct,
      addPromotion,
      getStoreDetails,
      isProductInStock,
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
