"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { pi } from "@/lib/pi";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import {
  DEMO_DISTANCE_KM,
  STARTING_BALANCE,
  TOP_UP_AMOUNT,
  buildSeedOrders,
  encodeItems,
  getProduct,
  type Order,
  type OrderStatus,
} from "@/lib/omnidrop/data";
import { calculateRiderFee } from "@/lib/omnidrop/financials";

const STATE_KEY = "omnidrop";
const MIN_WRITE_GAP_MS = 5500;
const SAVE_DELAY_MS = 1500;
const MAX_SAVED_DELIVERED = 25;

export type Role = "customer" | "merchant" | "rider" | "admin";
export type SyncState = "saved" | "saving" | "offline";

interface DomainState {
  cart: Record<string, number>;
  orders: Order[];
  balance: number;
}

type Action =
  | { type: "hydrate"; state: DomainState }
  | { type: "setQty"; productId: string; qty: number }
  | { type: "clearCart" }
  | { type: "placeOrders"; orders: Order[]; spent: number }
  | { type: "setStatus"; orderId: string; status: OrderStatus }
  | { type: "claim"; orderId: string }
  | { type: "topUp" };

function initialState(): DomainState {
  return { cart: {}, orders: buildSeedOrders(), balance: STARTING_BALANCE };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function reducer(state: DomainState, action: Action): DomainState {
  switch (action.type) {
    case "hydrate":
      return action.state;
    case "setQty": {
      const cart = { ...state.cart };
      if (action.qty <= 0) delete cart[action.productId];
      else cart[action.productId] = Math.min(action.qty, 20);
      return { ...state, cart };
    }
    case "clearCart":
      return { ...state, cart: {} };
    case "placeOrders":
      return {
        ...state,
        cart: {},
        orders: [...action.orders, ...state.orders],
        balance: round2(state.balance - action.spent),
      };
    case "setStatus":
      return {
        ...state,
        orders: state.orders.map((o) =>
          o.id === action.orderId ? { ...o, status: action.status } : o,
        ),
      };
    case "claim":
      return {
        ...state,
        orders: state.orders.map((o) =>
          o.id === action.orderId ? { ...o, claimed: true } : o,
        ),
      };
    case "topUp":
      return { ...state, balance: round2(state.balance + TOP_UP_AMOUNT) };
  }
}

function serialize(state: DomainState): Record<string, unknown> {
  const active = state.orders.filter((o) => o.status !== "delivered");
  const delivered = state.orders
    .filter((o) => o.status === "delivered")
    .slice(0, MAX_SAVED_DELIVERED);
  return {
    v: 1,
    balance: state.balance,
    cart: state.cart,
    orders: [...active, ...delivered].map((o) => ({ ...o })),
  };
}

const STATUSES: OrderStatus[] = ["new", "ready", "delivered"];

function parseSaved(blob: unknown): DomainState | null {
  if (!blob || typeof blob !== "object") return null;
  const raw = blob as Record<string, unknown>;
  if (!Array.isArray(raw.orders)) return null;

  const orders: Order[] = [];
  for (const entry of raw.orders) {
    if (!entry || typeof entry !== "object") continue;
    const o = entry as Record<string, unknown>;
    if (
      typeof o.id !== "string" ||
      typeof o.storeId !== "string" ||
      typeof o.items !== "string" ||
      typeof o.total !== "number" ||
      !STATUSES.includes(o.status as OrderStatus)
    ) {
      continue;
    }
    orders.push({
      id: o.id,
      storeId: o.storeId,
      customer: typeof o.customer === "string" ? o.customer : "Customer",
      address: typeof o.address === "string" ? o.address : "",
      items: o.items,
      total: o.total,
      status: o.status as OrderStatus,
      claimed: o.claimed === true,
      mine: o.mine === true,
      createdAt: typeof o.createdAt === "number" ? o.createdAt : Date.now(),
      ...(typeof o.distanceKm === "number" && Number.isFinite(o.distanceKm)
        ? { distanceKm: o.distanceKm }
        : {}),
      ...(typeof o.platformCommissionPercent === "number" &&
      Number.isFinite(o.platformCommissionPercent)
        ? { platformCommissionPercent: o.platformCommissionPercent }
        : {}),
      ...(typeof o.platformCommissionPi === "number" &&
      Number.isFinite(o.platformCommissionPi)
        ? { platformCommissionPi: o.platformCommissionPi }
        : {}),
      ...(typeof o.riderFeePi === "number" && Number.isFinite(o.riderFeePi)
        ? { riderFeePi: o.riderFeePi }
        : {}),
      ...(typeof o.piExchangeRate === "number" && Number.isFinite(o.piExchangeRate)
        ? { piExchangeRate: o.piExchangeRate }
        : {}),
    });
  }

  const cart: Record<string, number> = {};
  if (raw.cart && typeof raw.cart === "object") {
    for (const [id, qty] of Object.entries(raw.cart as Record<string, unknown>)) {
      if (getProduct(id) && typeof qty === "number" && qty > 0) cart[id] = Math.min(qty, 20);
    }
  }

  const balance =
    typeof raw.balance === "number" && Number.isFinite(raw.balance)
      ? raw.balance
      : STARTING_BALANCE;

  return { cart, orders, balance };
}

export interface CheckoutResult {
  ok: boolean;
  message?: string;
}

interface OmnidropContextValue {
  role: Role;
  setRole: (role: Role) => void;
  ready: boolean;
  sync: SyncState;
  cart: Record<string, number>;
  cartCount: number;
  orders: Order[];
  balance: number;
  setQty: (productId: string, qty: number) => void;
  clearCart: () => void;
  checkout: () => CheckoutResult;
  markReady: (orderId: string) => void;
  claimOrder: (orderId: string) => void;
  markDelivered: (orderId: string) => void;
  topUp: () => void;
}

const OmnidropContext = createContext<OmnidropContextValue | undefined>(undefined);

export function OmnidropProvider({ children }: { children: ReactNode }) {
  const { user, previewMode } = usePiAuth();
  const {
    config: platformConfig,
    ready: platformConfigReady,
    isActorActive,
  } = usePlatformConfig();
  const [state, dispatch] = useReducer(reducer, undefined, initialState);
  const [role, setRole] = useState<Role>("customer");
  const [ready, setReady] = useState(false);
  const [sync, setSync] = useState<SyncState>("saved");

  const latest = useRef(state);
  latest.current = state;
  const dirty = useRef(false);
  const lastWrite = useRef(0);
  const failures = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const userRef = useRef(user);
  userRef.current = user;

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const record = await pi.userState.get(STATE_KEY);
        const saved = record ? parseSaved(record.blob) : null;
        if (!cancelled && saved) dispatch({ type: "hydrate", state: saved });
      } catch (error) {
        console.error("Could not load saved Omnidrop data:", error);
        if (!cancelled) setSync("offline");
      } finally {
        if (!cancelled) setReady(true);
      }
    }
    if (previewMode) {
      setReady(true);
    } else {
      load();
    }
    return () => {
      cancelled = true;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [previewMode]);

  function schedule(minDelay = SAVE_DELAY_MS) {
    if (timer.current) clearTimeout(timer.current);
    const wait = Math.max(minDelay, lastWrite.current + MIN_WRITE_GAP_MS - Date.now());
    timer.current = setTimeout(flush, wait);
  }

  async function flush() {
    timer.current = null;
    if (!dirty.current) return;
    dirty.current = false;
    setSync("saving");
    try {
      await pi.userState.set(STATE_KEY, serialize(latest.current));
      lastWrite.current = Date.now();
      failures.current = 0;
      if (dirty.current) schedule();
      else setSync("saved");
    } catch (error) {
      console.error("Could not save Omnidrop data:", error);
      dirty.current = true;
      failures.current += 1;
      setSync("offline");
      schedule(Math.min(60_000, 5000 * 2 ** failures.current));
    }
  }

  function act(action: Action) {
    dispatch(action);
    dirty.current = true;
    schedule();
  }

  const value = useMemo<OmnidropContextValue>(() => {
    const cartCount = Object.values(state.cart).reduce((a, b) => a + b, 0);

    return {
      role,
      setRole,
      ready,
      sync,
      cart: state.cart,
      cartCount,
      orders: state.orders,
      balance: state.balance,
      setQty: (productId, qty) => act({ type: "setQty", productId, qty }),
      clearCart: () => act({ type: "clearCart" }),
      topUp: () => act({ type: "topUp" }),
      checkout: () => {
        if (!platformConfigReady) {
          return { ok: false, message: "Platform configuration is still loading." };
        }

        const current = latest.current;
        const byStore = new Map<string, { productId: string; qty: number; price: number }[]>();
        for (const [productId, qty] of Object.entries(current.cart)) {
          const product = getProduct(productId);
          if (!product || qty <= 0) continue;
          const lines = byStore.get(product.storeId) ?? [];
          lines.push({ productId, qty, price: product.price });
          byStore.set(product.storeId, lines);
        }
        if (byStore.size === 0) return { ok: false, message: "Your cart is empty." };
        for (const storeId of byStore.keys()) {
          if (!isActorActive(storeId)) {
            return { ok: false, message: "A store in your cart is currently paused." };
          }
        }

        const orders: Order[] = [];
        let spent = 0;
        let nextNumber =
          current.orders.reduce((max, o) => {
            const n = Number(o.id.replace("OD-", ""));
            return Number.isFinite(n) ? Math.max(max, n) : max;
          }, 1000) + 1;

        for (const [storeId, lines] of byStore) {
          const subtotal = lines.reduce((sum, l) => sum + l.price * l.qty, 0);
          const riderFeePi = calculateRiderFee(DEMO_DISTANCE_KM, platformConfig);
          const total = round2(subtotal + riderFeePi);
          spent += total;
          orders.push({
            id: `OD-${nextNumber++}`,
            storeId,
            customer: userRef.current?.username ? `@${userRef.current.username}` : "You",
            address: "Your saved address",
            items: encodeItems(lines),
            total,
            status: "new",
            claimed: false,
            mine: true,
            createdAt: Date.now(),
            distanceKm: DEMO_DISTANCE_KM,
            platformCommissionPercent: platformConfig.platformCommissionPercent,
            platformCommissionPi: round2(
              (subtotal * platformConfig.platformCommissionPercent) / 100,
            ),
            riderFeePi,
            piExchangeRate: platformConfig.piExchangeRate,
          });
        }

        spent = round2(spent);
        if (spent > current.balance) {
          return {
            ok: false,
            message: `You need ${(spent - current.balance).toFixed(2)} more Test-Pi to check out.`,
          };
        }

        act({ type: "placeOrders", orders, spent });
        return { ok: true };
      },
      markReady: (orderId) => act({ type: "setStatus", orderId, status: "ready" }),
      claimOrder: (orderId) => act({ type: "claim", orderId }),
      markDelivered: (orderId) => act({ type: "setStatus", orderId, status: "delivered" }),
    };
    // act/schedule/flush only touch refs and stable setters, so they are safe to omit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    state,
    role,
    ready,
    sync,
    platformConfig,
    platformConfigReady,
    isActorActive,
  ]);

  return <OmnidropContext.Provider value={value}>{children}</OmnidropContext.Provider>;
}

export function useOmnidrop() {
  const context = useContext(OmnidropContext);
  if (!context) throw new Error("useOmnidrop must be used within an OmnidropProvider");
  return context;
}
