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

interface MerchantOperationsState {
  customProducts: Product[];
  stockStatus: Record<string, boolean>;
  promotions: MerchantPromotion[];
  storeDetails: Record<string, StoreDetails>;
  storePauses: Record<string, StorePause>;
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
  isStorePaused: (storeId: string) => boolean;
  /** Pauses new orders for 15 or 30 minutes, or until resumed (null). */
  pauseStore: (storeId: string, minutes: StorePauseMinutes) => void;
  resumeStore: (storeId: string) => void;
}

const EMPTY_STATE: MerchantOperationsState = {
  customProducts: [],
  stockStatus: {},
  promotions: [],
  storeDetails: {},
  storePauses: {},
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

  return { customProducts, stockStatus, promotions, storeDetails, storePauses };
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

  const isStorePaused = useCallback(
    (storeId: string) => getStorePause(storeId) !== null,
    [getStorePause],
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
    }),
    [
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
