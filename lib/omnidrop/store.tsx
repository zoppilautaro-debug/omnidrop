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
import { useMerchantOperations } from "@/contexts/merchant-operations-context";
import {
  SYNC_TOKEN_HEADER,
  readCloudSyncToken,
  useRiderOperations,
} from "@/contexts/rider-operations-context";
import {
  CLAIMABLE_STATUSES,
  DEMO_RIDERS,
  DEMO_DISTANCE_KM,
  STORES,
  STARTING_BALANCE,
  TOP_UP_AMOUNT,
  buildSeedOrders,
  createErrandId,
  encodeItems,
  formatPi,
  distanceBetweenKm,
  getStore,
  getTrackingStage,
  getProduct,
  DEFAULT_PREP_TIME_MINUTES,
  isOrderChatOpen,
  isPrepTimeOption,
  isRiderAtStore,
  isValidCustomerPhone,
  MAX_PREP_DELAY_MINUTES,
  PREP_DELAY_EVENT_STATUS,
  PREP_DELAY_STEP_MINUTES,
  ORDER_CHAT_MAX_LENGTH,
  ORDER_CHAT_MAX_MESSAGES,
  RIDER_AT_STORE_EVENT_STATUS,
  RIDER_CONTACT_EVENT_STATUS,
  uniqueOrderId,
  type Coordinates,
  type Order,
  type OrderChatMessage,
  type OrderChatSender,
  type OrderEvent,
  type OrderPayment,
  type OrderStatus,
  type RiderAssignmentRecord,
  type RiderContactChannel,
} from "@/lib/omnidrop/data";
import { ACTIVE_CITY } from "@/lib/omnidrop/cities";
import {
  calculateOmniTokenRewards,
  calculateRiderFee,
} from "@/lib/omnidrop/financials";
import { affordableBonusPi, freeDeliveryMinimumPi, paymentMemo } from "@/lib/omnidrop/pricing";
import { isMainnetBlocked, isTestnetEnv, usesOwnPiLogin } from "@/lib/system-config";
import { sessionAuthHeaders } from "@/lib/omnidrop/session-client";
import { isNativeApp } from "@/lib/omnidrop/native-app";
import type { PhoneReport } from "@/lib/omnidrop/phone-report";
import { isWaitingErrand, pushOutcome } from "@/lib/omnidrop/sync-rules";
import { startPiPayment, type PiPaymentStage } from "@/lib/omnidrop/pi-payment-client";

const STATE_KEY = "omnidrop";
const PREVIEW_STORAGE_KEY = "omnidrop_preview_state_v1";
/** Bloque 6A-fix: device storage with the app's own Pi login, one key per Pi user. */
const TESTNET_STORAGE_KEY_PREFIX = "omnidrop_testnet_state_v1:";
const CUSTOMER_ADDRESS_STORAGE_KEY = "omnidrop_delivery_address";
const MIN_WRITE_GAP_MS = 5500;
const SAVE_DELAY_MS = 1500;
const MERCHANT_COMMISSION_DISCOUNT_PERCENT = 1;
const STORE_FEATURE_DURATION_MS = 7 * 24 * 60 * 60 * 1000;

export type Role = "customer" | "merchant" | "rider" | "admin";
export type SyncState = "saved" | "saving" | "offline";

// ---------------------------------------------------------------------------
// Cloud order sync (Fase 5, bloque 2). Only active on a device opened once
// with ?sync=KEY. Local state stays the working copy: if /api/orders fails
// the app keeps running locally and retries on the next round.
// ---------------------------------------------------------------------------

/**
 * off: local mode (no shared key). connecting: first round in progress.
 * online: last round reached Supabase. offline: last round failed (retrying).
 * rejected: the server refused the key or sync is disabled there.
 */
export type CloudSyncState = "off" | "connecting" | "online" | "offline" | "rejected";
const CLOUD_POLL_MS = 3500;
const CLOUD_PUSH_DELAY_MS = 400;
const CLOUD_REQUEST_TIMEOUT_MS = 8000;
/** Orders in each page of the history. */
const HISTORY_PAGE = 50;
/** Rider this device last took an order as, so its GPS is tagged correctly. */
const DEVICE_RIDER_STORAGE_KEY = "omnidrop_device_rider_id";

interface CloudOrderRow {
  id: string;
  payload: unknown;
  updatedAt: string;
  /** Bloque 2: whether custody codes exist on the server (never their values). */
  custody?: { pickupCodeId?: string | null; deliveryPin?: boolean };
  /** In the list: ordered with this Pi account, on any of its devices. */
  own?: boolean;
}

interface CloudCustodyFlags {
  /** Last 8 characters of the current pickup QR token on the server. */
  pickupCodeId: string | null;
  deliveryPin: boolean;
}

/** Pickup and delivery checked on the server while sync is on (Bloque 2). */
const CLOUD_CUSTODY_PATH = "/api/orders/custody";
/** Codes the store or the customer may recover (Bloque 4B). */
const CLOUD_CODES_PATH = "/api/orders/codes";
/** Authoritative cart quote (Bloque 4C). */
const CLOUD_QUOTES_PATH = "/api/quotes";
/** Server ledger of refunds and $OMNI credits (Bloque 5). */
const CLOUD_LEDGER_PATH = "/api/ledger";
/** Quote refusals the customer must see; anything else falls back to the local checkout. */
const QUOTE_REJECT_REASONS = new Set([
  "promotion_unavailable",
  "product_unavailable",
  "store_paused",
  "empty_cart",
  "invalid_quantity",
  "location_required",
]);

/**
 * Result of asking the server for a quote. "unavailable" = no cloud sync or
 * the server could not price it (offline, missing tables, unknown city):
 * the checkout then continues locally, as before.
 */
export type QuoteRequestResult =
  | { status: "ok"; quoteId: string; expiresAt: number; piExchangeRate: number; totalPi: number }
  | { status: "rejected"; reason: string }
  | { status: "unavailable" };
const CODES_PER_ROUND = 5;
/** The Pi session opens in the background after login: probe a few times. */
const PI_SESSION_PROBE_TRIES = 8;
const PI_SESSION_PROBE_MS = 15_000;

interface CloudCustodyResult {
  ok: boolean;
  reason?: string;
}

type CloudCustodyCall = (
  body: Record<string, unknown>,
  commit: (served: Order, ok: boolean) => void,
) => Promise<CloudCustodyResult>;

function isCloudOrderRow(value: unknown): value is CloudOrderRow {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as CloudOrderRow).id === "string" &&
    typeof (value as CloudOrderRow).updatedAt === "string"
  );
}

/** JSON with sorted keys, so local and database copies compare reliably. */
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

type CustodySecrets = Pick<Order, "pickupPin" | "pickupQrToken" | "deliveryPin">;

/**
 * "mine" means "of this device's customer" (created here or, says the server,
 * ordered with its Pi account), so it never travels. Custody
 * secrets (pickup PIN, pickup QR, delivery PIN) never travel in the shared
 * order either: they go apart to the server, which keeps only their hashes.
 */
function sharedOrderFields(
  order: Order,
): Omit<Order, "mine" | "pickupPin" | "pickupQrToken" | "deliveryPin"> {
  const {
    mine: _mine,
    pickupPin: _pickupPin,
    pickupQrToken: _pickupQrToken,
    deliveryPin: _deliveryPin,
    ...shared
  } = order;
  return shared;
}

/** The custody secrets this device knows for an order. */
function custodySecrets(order: Order): CustodySecrets {
  return {
    ...(order.pickupPin ? { pickupPin: order.pickupPin } : {}),
    ...(order.pickupQrToken ? { pickupQrToken: order.pickupQrToken } : {}),
    ...(order.deliveryPin ? { deliveryPin: order.deliveryPin } : {}),
  };
}

function sharedOrderKey(order: Order): string {
  return stableStringify(sharedOrderFields(order));
}
export type OmniRewardType =
  | "free_delivery"
  | "commission_discount"
  | "priority_pass"
  | "store_feature";

export interface CheckoutOptions {
  /** Etapa 2B: pays these products (put together in the app) and leaves this device's cart as it is. */
  cart?: Record<string, number>;
  /** Server quote (Bloque 4C): each order is sent with it and checked by the server. */
  quoteId?: string;
  address?: string;
  /** Point the customer confirmed on the map for that address (required). */
  deliveryCoordinates?: Coordinates;
  promoDiscountPi?: number;
  promoLabel?: string;
  promotionId?: string;
  freeDelivery?: boolean;
  useFreeDeliveryReward?: boolean;
  /** F6.3: optional phone for the rider (call and WhatsApp), kept only if valid. */
  customerPhone?: string;
}

export type SupportTicketSource = "customer" | "merchant" | "rider";

export interface SupportTicket {
  id: string;
  source: SupportTicketSource;
  category: string;
  issue: string;
  details: string;
  createdAt: number;
  orderId?: string;
  storeId?: string;
  resolvedAt?: number;
  /** Rider who sent it (rider tickets created from the Help Center). */
  riderId?: string;
  /** Urgent: emergencies and custody handover; needs Moderator or Owner to close. */
  priority?: "urgent";
  /** Appeal of an automatic pause or group; needs Moderator or Owner to close. */
  appeal?: boolean;
  /** When an Admin role took it for review. */
  reviewStartedAt?: number;
  /** Answers from Support, Moderator or Owner, oldest first. */
  replies?: SupportTicketReply[];
  /** v1.5.2, only what is on the server (/api/support): who reported a problem of the sound or the app, and its phone. */
  user?: string;
  phone?: PhoneReport;
}

export interface SupportTicketReply {
  id: string;
  /** Role label shown to the rider, e.g. "Soporte". */
  author: string;
  text: string;
  at: number;
}

export type SupportTicketStatus = "open" | "in_review" | "resolved";

/** Abierto / En revisión / Resuelto, derived from the ticket fields. */
export function getSupportTicketStatus(ticket: SupportTicket): SupportTicketStatus {
  if (ticket.resolvedAt !== undefined) return "resolved";
  if (ticket.reviewStartedAt !== undefined || (ticket.replies?.length ?? 0) > 0) {
    return "in_review";
  }
  return "open";
}

export const SUPPORT_REPLY_MAX_LENGTH = 500;
const SUPPORT_REPLY_MAX_COUNT = 20;

export interface CreateSupportTicketInput {
  source: SupportTicketSource;
  category: string;
  issue: string;
  details: string;
  orderId?: string;
  storeId?: string;
  riderId?: string;
  priority?: "urgent";
  appeal?: boolean;
}

export interface CreateCourierOrderInput {
  pickupAddress: string;
  dropoffAddress: string;
  /** Points the customer confirmed on the map for both addresses. */
  pickupCoordinates: Coordinates;
  deliveryCoordinates: Coordinates;
  description: string;
  feePi: number;
  /** Server quote of the mandado (Bloque 5): sent with the order and checked. */
  quoteId?: string;
  /** F6.3: optional phone for the rider (call and WhatsApp), kept only if valid. */
  customerPhone?: string;
}

export interface RedeemOmniTokensInput {
  roleKey: string;
  amount: number;
  rewardType: OmniRewardType;
  label: string;
}

export interface OmniActionResult {
  ok: boolean;
  message?: string;
  amountDeducted?: number;
}

interface OmniBenefits {
  freeDeliveryCoupons: number;
  merchantCommissionDiscountOrders: number;
  riderPriorityPasses: number;
  storeFeaturedUntil: number | null;
}

interface OmniTokenEvent {
  id: string;
  roleKey: string;
  kind: "earned" | "redeemed" | "penalty";
  amount: number;
  reason: string;
  timestamp: string;
  balanceAfter: number;
  orderId?: string;
}

interface OmniRedemption {
  id: string;
  roleKey: string;
  amount: number;
  rewardType: OmniRewardType;
  label: string;
  timestamp: string;
}

interface OmniTokenCredit {
  id: string;
  roleKey: string;
  amount: number;
  reason: string;
  timestamp: string;
  orderId: string;
}

interface DomainState {
  cart: Record<string, number>;
  orders: Order[];
  supportTickets: SupportTicket[];
  balance: number;
  omniBalances: Record<string, number>;
  omniEvents: OmniTokenEvent[];
  omniRedemptions: OmniRedemption[];
  omniBenefits: Record<string, OmniBenefits>;
  /**
   * Bloque 5: ledger ids already reflected on this device (applied here
   * first, or received from omnidrop_ledger), so nothing counts twice.
   */
  appliedLedger?: string[];
}

/** Movement of the server ledger as /api/ledger returns it (Bloque 5). */
interface LedgerMovement {
  id: string;
  actorUid: string | null;
  actorRole: string;
  currency: string;
  amount: number;
  reason: string;
  orderId: string | null;
  createdAt: string;
}

function isLedgerMovement(value: unknown): value is LedgerMovement {
  if (typeof value !== "object" || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.id === "string" &&
    typeof entry.actorRole === "string" &&
    typeof entry.currency === "string" &&
    typeof entry.amount === "number" &&
    Number.isFinite(entry.amount) &&
    typeof entry.createdAt === "string"
  );
}

/** Reads a POST /api/quotes answer (cart or mandado). */
async function readQuoteResponse(response: Response): Promise<QuoteRequestResult> {
  const data = (await response.json().catch(() => null)) as {
    quote?: Record<string, unknown>;
    reason?: string;
  } | null;
  const quote = data?.quote;
  if (
    response.ok &&
    quote &&
    typeof quote.id === "string" &&
    typeof quote.expiresAt === "number" &&
    typeof quote.piExchangeRate === "number" &&
    typeof quote.totalPi === "number"
  ) {
    return {
      status: "ok",
      quoteId: quote.id,
      expiresAt: quote.expiresAt,
      piExchangeRate: quote.piExchangeRate,
      totalPi: quote.totalPi,
    };
  }
  if (data?.reason === "availability_unavailable") return { status: "rejected", reason: data.reason };
  if (response.status === 422 && data?.reason && QUOTE_REJECT_REASONS.has(data.reason)) {
    return { status: "rejected", reason: data.reason };
  }
  return { status: "unavailable" };
}

/** How many applied ledger ids a device remembers. */
const LEDGER_MEMORY = 3000;

/** Ledger ids of the $OMNI delivery credits applied on this device. */
function ledgerIdsForCredits(credits: readonly OmniTokenCredit[]): string[] {
  return credits.flatMap((credit) => {
    if (!(credit.amount > 0)) return [];
    if (credit.roleKey === "customer") return [`omni_delivery_customer:${credit.orderId}`];
    if (credit.roleKey.startsWith("merchant_")) return [`omni_delivery_merchant:${credit.orderId}`];
    if (credit.roleKey.startsWith("rider_")) return [`omni_delivery_rider:${credit.orderId}`];
    return [];
  });
}

function withAppliedLedger(state: DomainState, ids: readonly string[]): string[] {
  return [...(state.appliedLedger ?? []), ...ids].slice(-LEDGER_MEMORY);
}

type Action =
  | { type: "hydrate"; state: DomainState }
  | { type: "setQty"; productId: string; qty: number }
  | { type: "clearCart" }
  | {
      type: "placeOrders";
      orders: Order[];
      spent: number;
      freeDeliveryCouponsUsed: number;
      merchantDiscountsUsed: string[];
      keepCart?: boolean;
    }
  | {
      type: "accept";
      orderId: string;
      actor: string;
      at: number;
      prepTimeMinutes: number;
      /** Pickup code issued by this store device (synced order without one here). */
      pickupCode?: { pin: string; qrToken: string };
    }
  | {
      /** Movements from the server ledger (refunds, $OMNI credits), applied once. */
      type: "applyLedger";
      entries: LedgerMovement[];
      /** The server only sent this caller's own movements (Pi session). */
      trustCustomer: boolean;
    }
  | {
      /** Codes recovered from /api/orders/codes for an order synced without them. */
      type: "setOrderCodes";
      orderId: string;
      codes: CustodySecrets;
    }
  | {
      /** Server-verified pickup or delivery (or the server copy after a refusal). */
      type: "custodyResult";
      order: Order;
      credits: OmniTokenCredit[];
    }
  | { type: "prepDelay"; orderId: string; actor: string; at: number }
  | { type: "setStatus"; orderId: string; status: OrderStatus; actor: string; at: number }
  | { type: "claim"; orderId: string; riderId: string; at: number }
  | { type: "riderAtStore"; orderId: string; at: number }
  | {
      type: "pickup";
      orderId: string;
      actor: string;
      at: number;
      pin?: string;
      qrToken?: string;
    }
  | {
      type: "deliver";
      orderId: string;
      at: number;
      performanceBonusPi: number;
      credits: OmniTokenCredit[];
      pin?: string;
    }
  | {
      type: "cancel";
      orderId: string;
      reason: string;
      actor: string;
      at: number;
      onlyIfNew: boolean;
    }
  | { type: "createSupportTicket"; ticket: SupportTicket }
  | { type: "resolveSupportTicket"; ticketId: string; resolvedAt: number }
  | { type: "reviewSupportTicket"; ticketId: string; at: number }
  | { type: "replySupportTicket"; ticketId: string; reply: SupportTicketReply }
  | {
      type: "createCourier";
      order: Order;
      spent: number;
      freeDeliveryCouponUsed: boolean;
    }
  | {
      type: "redeem";
      redemption: OmniRedemption;
      benefit: keyof OmniBenefits;
    }
  | {
      type: "release";
      orderId: string;
      riderId: string;
      actor: string;
      note: string;
      merchantDelayed: boolean;
      at: number;
    }
  | {
      type: "riderPenalty";
      roleKey: string;
      amount: number;
      reason: string;
      timestamp: string;
    }
  | {
      type: "riderContact";
      orderId: string;
      channel: RiderContactChannel;
      actor: string;
      /** A key of the texts (quick message) or what the rider typed. */
      note?: string;
      at: number;
      chatMessage?: OrderChatMessage;
    }
  | { type: "customerChat"; orderId: string; message: OrderChatMessage }
  | {
      /** Merchant $OMNI debit (negative) or refund (positive), e.g. paid advertising. */
      type: "adjustOmni";
      roleKey: string;
      delta: number;
      reason: string;
      timestamp: string;
    }
  | { type: "topUp" };

/** Founder decision (01/12/2026): each demo store starts with 45 $OMNI to try redemptions. */
const MERCHANT_STARTING_OMNI = 45;

/** Adds the starting $OMNI to stores that have no balance yet (a spent balance stays as is). */
function withMerchantStartingOmni(balances: Record<string, number>): Record<string, number> {
  const next = { ...balances };
  for (const store of STORES) {
    const key = `merchant_${store.id}`;
    if (next[key] === undefined) next[key] = MERCHANT_STARTING_OMNI;
  }
  return next;
}

/** Starts with zero orders; the 8 sample orders load only when asked for. */
function initialState(withSamples = false): DomainState {
  return {
    cart: {},
    orders: withSamples ? buildSeedOrders() : [],
    supportTickets: [],
    balance: STARTING_BALANCE,
    omniBalances: withMerchantStartingOmni({}),
    omniEvents: [],
    omniRedemptions: [],
    omniBenefits: {},
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function emptyOmniBenefits(): OmniBenefits {
  return {
    freeDeliveryCoupons: 0,
    merchantCommissionDiscountOrders: 0,
    riderPriorityPasses: 0,
    storeFeaturedUntil: null,
  };
}

function createId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function appendChatMessage(order: Order, message: OrderChatMessage): OrderChatMessage[] {
  return [...(order.chatMessages ?? []), message].slice(-ORDER_CHAT_MAX_MESSAGES);
}

function appendOrderEvent(
  order: Order,
  status: string,
  actor: string,
  at: number,
  note?: string,
): OrderEvent[] {
  return [
    ...(order.events ?? []),
    {
      status,
      actor,
      timestamp: new Date(at).toISOString(),
      ...(note ? { note } : {}),
    },
  ];
}

function addTokenCredits(
  state: DomainState,
  credits: OmniTokenCredit[],
): Pick<DomainState, "omniBalances" | "omniEvents"> {
  const omniBalances = { ...state.omniBalances };
  const omniEvents = [...state.omniEvents];

  for (const credit of credits) {
    if (!Number.isFinite(credit.amount) || credit.amount <= 0) continue;
    const balanceAfter = round2(
      (omniBalances[credit.roleKey] ?? 0) + credit.amount,
    );
    omniBalances[credit.roleKey] = balanceAfter;
    omniEvents.push({
      ...credit,
      kind: "earned",
      balanceAfter,
    });
  }

  return { omniBalances, omniEvents };
}

function createPickupPin(): string {
  const values = new Uint32Array(1);
  window.crypto.getRandomValues(values);
  return String(values[0] % 10_000).padStart(4, "0");
}

/** Same secure generator as the pickup PIN, but never equal to it. */
function createDeliveryPin(pickupPin: string): string {
  let pin = createPickupPin();
  while (pin === pickupPin) pin = createPickupPin();
  return pin;
}

function createPickupQrToken(orderId: string): string {
  const values = new Uint8Array(16);
  window.crypto.getRandomValues(values);
  const random = Array.from(values, (value) => value.toString(16).padStart(2, "0")).join("");
  return `OMNI-QR-${orderId}-${random}`;
}

/**
 * Delivery requires a ready (not yet delivered), claimed, picked-up order whose
 * assigned rider is set and matches the rider who claimed it.
 */
function isDeliveryAuthorized(order: Order): boolean {
  if (order.status !== "ready" || !order.claimed || order.pickedUp !== true) {
    return false;
  }
  if (typeof order.riderId !== "string" || order.riderId.length === 0) return false;
  return (
    order.claimedByRiderId === undefined ||
    order.claimedByRiderId === order.riderId
  );
}

export interface DeliveryCredentials {
  pin?: string;
}

/**
 * An order that has a delivery PIN needs that exact PIN. Older orders saved
 * before delivery PINs existed have none and keep the previous rule.
 */
function isDeliveryPinValid(order: Order, pin: string | undefined): boolean {
  if (order.deliveryPin === undefined) return true;
  return typeof pin === "string" && pin === order.deliveryPin;
}

export interface PickupCredentials {
  pin?: string;
  qrToken?: string;
}

/**
 * Pickup requires a ready, claimed, not-yet-picked-up order with an assigned
 * rider and at least one credential. Every credential sent must exist on the
 * order and match it exactly; there is no fallback credential.
 */
function isPickupAuthorized(order: Order, credentials: PickupCredentials): boolean {
  if (order.status !== "ready" || !order.claimed || order.pickedUp) return false;
  if (typeof order.riderId !== "string" || order.riderId.length === 0) return false;
  if (
    order.claimedByRiderId !== undefined &&
    order.claimedByRiderId !== order.riderId
  ) {
    return false;
  }
  const pin = credentials.pin ?? "";
  const qrToken = credentials.qrToken ?? "";
  if (!pin && !qrToken) return false;
  if (pin && (!order.pickupPin || pin !== order.pickupPin)) return false;
  if (qrToken && (!order.pickupQrToken || qrToken !== order.pickupQrToken)) {
    return false;
  }
  return true;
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
    case "placeOrders": {
      const omniBenefits = { ...state.omniBenefits };
      if (action.freeDeliveryCouponsUsed > 0) {
        const customerBenefits = {
          ...emptyOmniBenefits(),
          ...omniBenefits.customer,
        };
        customerBenefits.freeDeliveryCoupons = Math.max(
          0,
          customerBenefits.freeDeliveryCoupons - action.freeDeliveryCouponsUsed,
        );
        omniBenefits.customer = customerBenefits;
      }
      for (const storeId of action.merchantDiscountsUsed) {
        const roleKey = `merchant_${storeId}`;
        const benefits = { ...emptyOmniBenefits(), ...omniBenefits[roleKey] };
        benefits.merchantCommissionDiscountOrders = Math.max(
          0,
          benefits.merchantCommissionDiscountOrders - 1,
        );
        omniBenefits[roleKey] = benefits;
      }
      return {
        ...state,
        cart: action.keepCart ? state.cart : {},
        orders: [...action.orders, ...state.orders],
        balance: round2(state.balance - action.spent),
        omniBenefits,
      };
    }
    case "accept":
      return {
        ...state,
        orders: state.orders.map((o) =>
          o.id === action.orderId && o.status === "new"
            ? {
                ...o,
                status: "preparing",
                prepTimeMinutes: action.prepTimeMinutes,
                ...(action.pickupCode
                  ? {
                      pickupPin: action.pickupCode.pin,
                      pickupQrToken: action.pickupCode.qrToken,
                    }
                  : {}),
                events: appendOrderEvent(
                  o,
                  "preparing",
                  action.actor,
                  action.at,
                  `Tiempo estimado de preparación: ${action.prepTimeMinutes} min`,
                ),
              }
            : o,
        ),
      };
    case "applyLedger": {
      const applied = new Set(state.appliedLedger ?? []);
      let balance = state.balance;
      const credits: OmniTokenCredit[] = [];
      const newlyApplied: string[] = [];
      for (const entry of action.entries) {
        if (applied.has(entry.id)) continue;
        applied.add(entry.id);
        // What is owed in Pi is informative only (not a balance of this device).
        if (entry.currency === "PI_OBLIGATION") {
          newlyApplied.push(entry.id);
          continue;
        }
        const order = entry.orderId ? state.orders.find((item) => item.id === entry.orderId) : undefined;
        const credit = (roleKey: string): OmniTokenCredit => ({
          id: entry.id,
          roleKey,
          amount: entry.amount,
          reason: entry.reason,
          timestamp: entry.createdAt,
          orderId: entry.orderId ?? "",
        });
        if (entry.actorRole === "customer") {
          // The customer is this device only for its own orders (or its own Pi session).
          const own = action.trustCustomer || order?.mine === true;
          if (!own) {
            if (order) newlyApplied.push(entry.id); // someone else's: never applies here
            else applied.delete(entry.id); // order not here yet: try again later
            continue;
          }
          // Bloque 6B: an order paid with real Pi never refunds the simulated balance.
          if (entry.currency === "TEST_PI" && !order?.payment) balance = round2(balance + entry.amount);
          else if (entry.currency === "OMNI") credits.push(credit("customer"));
          newlyApplied.push(entry.id);
          continue;
        }
        if (
          entry.currency === "OMNI" &&
          entry.actorUid &&
          (entry.actorRole === "merchant" || entry.actorRole === "rider")
        ) {
          credits.push(credit(`${entry.actorRole}_${entry.actorUid}`));
        }
        newlyApplied.push(entry.id);
      }
      if (newlyApplied.length === 0) return state;
      return {
        ...state,
        balance,
        ...(credits.length > 0 ? addTokenCredits(state, credits) : {}),
        appliedLedger: withAppliedLedger(state, newlyApplied),
      };
    }
    case "setOrderCodes":
      return {
        ...state,
        orders: state.orders.map((order) =>
          order.id === action.orderId ? { ...order, ...action.codes } : order,
        ),
      };
    case "custodyResult": {
      if (!state.orders.some((order) => order.id === action.order.id)) return state;
      return {
        ...state,
        orders: state.orders.map((order) =>
          order.id === action.order.id ? action.order : order,
        ),
        ...(action.credits.length > 0 ? addTokenCredits(state, action.credits) : {}),
        appliedLedger: withAppliedLedger(state, ledgerIdsForCredits(action.credits)),
      };
    }
    case "prepDelay":
      return {
        ...state,
        orders: state.orders.map((o) => {
          if (o.id !== action.orderId || o.status !== "preparing") return o;
          const delay = (o.prepDelayMinutes ?? 0) + PREP_DELAY_STEP_MINUTES;
          if (delay > MAX_PREP_DELAY_MINUTES) return o;
          const base = o.prepTimeMinutes ?? DEFAULT_PREP_TIME_MINUTES;
          return {
            ...o,
            prepTimeMinutes: base,
            prepDelayMinutes: delay,
            events: appendOrderEvent(
              o,
              PREP_DELAY_EVENT_STATUS,
              action.actor,
              action.at,
              `Demora en cocina: +${PREP_DELAY_STEP_MINUTES} min. Nuevo estimado: ${base + delay} min`,
            ),
          };
        }),
      };
    case "setStatus":
      return {
        ...state,
        orders: state.orders.map((o) =>
          o.id === action.orderId &&
          o.status === "preparing" &&
          action.status === "ready"
            ? {
                ...o,
                status: action.status,
                events: appendOrderEvent(
                  o,
                  action.status,
                  action.actor,
                  action.at,
                ),
              }
            : o,
        ),
      };
    case "claim": {
      const canClaim = state.orders.some(
        (order) =>
          order.id === action.orderId &&
          CLAIMABLE_STATUSES.includes(order.status) &&
          !order.claimed,
      );
      if (!canClaim) return state;
      const benefits = {
        ...emptyOmniBenefits(),
        ...state.omniBenefits[`rider_${action.riderId}`],
      };
      const priorityPassApplied = benefits.riderPriorityPasses > 0;
      if (priorityPassApplied) benefits.riderPriorityPasses -= 1;
      const omniBenefits = {
        ...state.omniBenefits,
        [`rider_${action.riderId}`]: benefits,
      };
      return {
        ...state,
        orders: state.orders.map((o) =>
          o.id === action.orderId && !o.claimed
            ? {
                ...o,
                claimed: true,
                claimedAt: action.at,
                riderId: action.riderId,
                claimedByRiderId: action.riderId,
                riderPriorityPassApplied: priorityPassApplied,
                events: appendOrderEvent(
                  o,
                  "claimed",
                  `rider_${action.riderId}`,
                  action.at,
                  priorityPassApplied ? "Pase de prioridad aplicado." : undefined,
                ),
              }
            : o,
        ),
        omniBenefits,
      };
    }
    case "riderAtStore":
      return {
        ...state,
        orders: state.orders.map((o) =>
          o.id === action.orderId && getTrackingStage(o) === 1 && !isRiderAtStore(o)
            ? {
                ...o,
                events: appendOrderEvent(o, RIDER_AT_STORE_EVENT_STATUS, `rider_${o.riderId}`, action.at),
              }
            : o,
        ),
      };
    case "pickup": {
      const credentials = { pin: action.pin, qrToken: action.qrToken };
      return {
        ...state,
        orders: state.orders.map((o) => {
          if (o.id !== action.orderId || !isPickupAuthorized(o, credentials)) {
            return o;
          }
          return {
            ...o,
            pickedUp: true,
            events: appendOrderEvent(
              o,
              "picked_up",
              action.actor,
              action.at,
              "Pickup verified.",
            ),
          };
        }),
      };
    }
    case "deliver": {
      const canDeliverOrder = (order: Order) =>
        order.id === action.orderId &&
        isDeliveryAuthorized(order) &&
        isDeliveryPinValid(order, action.pin);
      if (!state.orders.some(canDeliverOrder)) return state;
      return {
        ...state,
        orders: state.orders.map((o) =>
          canDeliverOrder(o)
            ? {
                ...o,
                status: "delivered",
                deliveredAt: action.at,
                riderPerformanceBonusPi: affordableBonusPi(o, action.performanceBonusPi),
                events: appendOrderEvent(
                  o,
                  "delivered",
                  o.riderId ? `rider_${o.riderId}` : "rider",
                  action.at,
                  o.deliveryPin !== undefined
                    ? "Delivery verified with customer PIN."
                    : "Delivered without PIN (order created before delivery PINs).",
                ),
              }
            : o,
        ),
        ...addTokenCredits(state, action.credits),
        appliedLedger: withAppliedLedger(state, ledgerIdsForCredits(action.credits)),
      };
    }
    case "cancel": {
      // Once picked up, the goods left the store: a normal cancel would refund
      // the customer while the rider still holds the order.
      const cancellable = state.orders.some(
        (order) =>
          order.id === action.orderId &&
          order.status !== "delivered" &&
          order.status !== "cancelled" &&
          order.pickedUp !== true &&
          (!action.onlyIfNew || order.status === "new"),
      );
      if (!cancellable) return state;
      let refunded = 0;
      const orders = state.orders.map((o) => {
        if (
          o.id !== action.orderId ||
          o.status === "delivered" ||
          o.status === "cancelled" ||
          o.pickedUp === true ||
          (action.onlyIfNew && o.status !== "new")
        ) {
          return o;
        }
        // Bloque 6B: an order paid with real Pi is refunded by hand from the
        // app wallet (founder decision), never with the simulated balance.
        if (o.payment) {
          const refundNote = `Reembolso pendiente: π ${formatPi(o.total)} del pago Pi ${o.payment.paymentId}, se devuelve a mano desde la billetera de la app.`;
          return {
            ...o,
            status: "cancelled" as const,
            paymentRefund: "pending_manual" as const,
            events: appendOrderEvent(
              o,
              "cancelled",
              action.actor,
              action.at,
              action.reason ? `${action.reason} · ${refundNote}` : refundNote,
            ),
          };
        }
        if (o.mine) refunded = o.total;
        return {
          ...o,
          status: "cancelled" as const,
          events: appendOrderEvent(
            o,
            "cancelled",
            action.actor,
            action.at,
            action.reason,
          ),
        };
      });
      return {
        ...state,
        orders,
        balance: round2(state.balance + refunded),
        // The server records the same refund as refund:<order>; never twice here.
        ...(refunded > 0
          ? { appliedLedger: withAppliedLedger(state, [`refund:${action.orderId}`]) }
          : {}),
      };
    }
    case "createSupportTicket":
      return {
        ...state,
        supportTickets: [action.ticket, ...state.supportTickets].slice(0, 200),
      };
    case "resolveSupportTicket":
      return {
        ...state,
        supportTickets: state.supportTickets.map((ticket) =>
          ticket.id === action.ticketId && ticket.resolvedAt === undefined
            ? { ...ticket, resolvedAt: action.resolvedAt }
            : ticket,
        ),
      };
    case "reviewSupportTicket":
      return {
        ...state,
        supportTickets: state.supportTickets.map((ticket) =>
          ticket.id === action.ticketId &&
          ticket.resolvedAt === undefined &&
          ticket.reviewStartedAt === undefined
            ? { ...ticket, reviewStartedAt: action.at }
            : ticket,
        ),
      };
    case "replySupportTicket":
      return {
        ...state,
        supportTickets: state.supportTickets.map((ticket) =>
          ticket.id === action.ticketId && ticket.resolvedAt === undefined
            ? {
                ...ticket,
                reviewStartedAt: ticket.reviewStartedAt ?? action.reply.at,
                replies: [...(ticket.replies ?? []), action.reply].slice(
                  -SUPPORT_REPLY_MAX_COUNT,
                ),
              }
            : ticket,
        ),
      };
    case "createCourier": {
      if (
        state.orders.some((order) => order.id === action.order.id) ||
        action.spent > state.balance ||
        (action.freeDeliveryCouponUsed &&
          (state.omniBenefits.customer?.freeDeliveryCoupons ?? 0) < 1)
      ) {
        return state;
      }
      const omniBenefits = { ...state.omniBenefits };
      if (action.freeDeliveryCouponUsed) {
        const benefits = {
          ...emptyOmniBenefits(),
          ...omniBenefits.customer,
        };
        benefits.freeDeliveryCoupons = Math.max(
          0,
          benefits.freeDeliveryCoupons - 1,
        );
        omniBenefits.customer = benefits;
      }
      return {
        ...state,
        orders: [action.order, ...state.orders],
        balance: round2(state.balance - action.spent),
        omniBenefits,
      };
    }
    case "redeem": {
      const balance = state.omniBalances[action.redemption.roleKey] ?? 0;
      if (balance < action.redemption.amount) return state;
      const balanceAfter = round2(balance - action.redemption.amount);
      const benefits = {
        ...emptyOmniBenefits(),
        ...state.omniBenefits[action.redemption.roleKey],
      };
      if (action.benefit === "storeFeaturedUntil") {
        const now = Date.parse(action.redemption.timestamp);
        const previousUntil = benefits.storeFeaturedUntil ?? 0;
        benefits.storeFeaturedUntil =
          Math.max(now, previousUntil) + STORE_FEATURE_DURATION_MS;
      } else {
        benefits[action.benefit] += 1;
      }
      return {
        ...state,
        omniBalances: {
          ...state.omniBalances,
          [action.redemption.roleKey]: balanceAfter,
        },
        omniEvents: [
          ...state.omniEvents,
          {
            id: action.redemption.id,
            roleKey: action.redemption.roleKey,
            kind: "redeemed",
            amount: -action.redemption.amount,
            reason: action.redemption.label,
            timestamp: action.redemption.timestamp,
            balanceAfter,
          },
        ],
        omniRedemptions: [...state.omniRedemptions, action.redemption],
        omniBenefits: {
          ...state.omniBenefits,
          [action.redemption.roleKey]: benefits,
        },
      };
    }
    case "release": {
      // Normal release is only valid before pickup: once picked up, the goods
      // are in the rider's custody and need an incident or handover instead.
      const order = state.orders.find(
        (item) =>
          item.id === action.orderId &&
          CLAIMABLE_STATUSES.includes(item.status) &&
          item.claimed &&
          !item.pickedUp &&
          (item.riderId === action.riderId ||
            (!item.riderId && action.riderId === DEMO_RIDERS[0].id)),
      );
      if (!order) return state;
      const previousAssignment: RiderAssignmentRecord = {
        riderId: order.riderId ?? action.riderId,
        ...(order.claimedAt !== undefined ? { claimedAt: order.claimedAt } : {}),
        releasedAt: action.at,
        reason: action.note,
      };
      return {
        ...state,
        orders: state.orders.map((item) =>
          item.id === action.orderId
            ? {
                ...item,
                claimed: false,
                riderId: undefined,
                claimedByRiderId: undefined,
                claimedAt: undefined,
                riderPriorityPassApplied: false,
                previousRiderAssignments: [
                  ...(item.previousRiderAssignments ?? []),
                  previousAssignment,
                ],
                ...(action.merchantDelayed ? { delayed: true } : {}),
                events: appendOrderEvent(
                  item,
                  "reassigned",
                  action.actor,
                  action.at,
                  action.note,
                ),
              }
            : item,
        ),
      };
    }
    case "riderContact": {
      // Only during delivery: picked up, not delivered, with its assigned rider.
      const order = state.orders.find((item) => item.id === action.orderId);
      if (!order || !isDeliveryAuthorized(order)) return state;
      const chatMessage = action.chatMessage;
      return {
        ...state,
        orders: state.orders.map((item) =>
          item.id === action.orderId
            ? {
                ...item,
                events: appendOrderEvent(
                  item,
                  RIDER_CONTACT_EVENT_STATUS[action.channel],
                  action.actor,
                  action.at,
                  action.note,
                ),
                // A rider message is also shown in the order chat.
                ...(chatMessage
                  ? { chatMessages: appendChatMessage(item, chatMessage) }
                  : {}),
              }
            : item,
        ),
      };
    }
    case "customerChat": {
      const order = state.orders.find((item) => item.id === action.orderId);
      if (!order || !order.mine || !isOrderChatOpen(order)) return state;
      return {
        ...state,
        orders: state.orders.map((item) =>
          item.id === action.orderId
            ? { ...item, chatMessages: appendChatMessage(item, action.message) }
            : item,
        ),
      };
    }
    case "riderPenalty": {
      const balance = state.omniBalances[action.roleKey] ?? 0;
      const amountDeducted = Math.min(balance, action.amount);
      if (amountDeducted <= 0) return state;
      const balanceAfter = round2(balance - amountDeducted);
      return {
        ...state,
        omniBalances: {
          ...state.omniBalances,
          [action.roleKey]: balanceAfter,
        },
        omniEvents: [
          ...state.omniEvents,
          {
            id: createId("OMNI-PENALTY"),
            roleKey: action.roleKey,
            kind: "penalty",
            amount: -amountDeducted,
            reason: action.reason,
            timestamp: action.timestamp,
            balanceAfter,
          },
        ],
      };
    }
    case "adjustOmni": {
      const balance = state.omniBalances[action.roleKey] ?? 0;
      // A debit never leaves the balance below zero.
      if (action.delta === 0 || balance + action.delta < 0) return state;
      const balanceAfter = round2(balance + action.delta);
      return {
        ...state,
        omniBalances: { ...state.omniBalances, [action.roleKey]: balanceAfter },
        omniEvents: [
          ...state.omniEvents,
          {
            id: createId("OMNI-ADJUST"),
            roleKey: action.roleKey,
            kind: action.delta < 0 ? "redeemed" : "earned",
            amount: action.delta,
            reason: action.reason,
            timestamp: action.timestamp,
            balanceAfter,
          },
        ],
      };
    }
    case "topUp":
      return { ...state, balance: round2(state.balance + TOP_UP_AMOUNT) };
  }
}

function serialize(state: DomainState): Record<string, unknown> {
  return {
    v: 2,
    ...state,
  };
}

const STATUSES: OrderStatus[] = [
  "new",
  "preparing",
  "ready",
  "delivered",
  "cancelled",
];

function parseCoordinates(value: unknown): Coordinates | undefined {
  if (!value || typeof value !== "object") return undefined;
  const coordinates = value as Record<string, unknown>;
  const { latitude, longitude } = coordinates;
  if (
    typeof latitude !== "number" ||
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90 ||
    typeof longitude !== "number" ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    return undefined;
  }
  return { latitude, longitude };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseOrderChat(value: unknown): OrderChatMessage[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const messages: OrderChatMessage[] = [];
  for (const entry of value.slice(-ORDER_CHAT_MAX_MESSAGES)) {
    if (
      !isRecord(entry) ||
      typeof entry.id !== "string" ||
      !entry.id ||
      (entry.sender !== "rider" && entry.sender !== "customer") ||
      typeof entry.text !== "string" ||
      !entry.text.trim() ||
      typeof entry.timestamp !== "string" ||
      !Number.isFinite(Date.parse(entry.timestamp))
    ) {
      continue;
    }
    messages.push({
      id: entry.id,
      sender: entry.sender,
      text: entry.text.slice(0, ORDER_CHAT_MAX_LENGTH),
      timestamp: entry.timestamp,
    });
  }
  return messages;
}

function parseOrderEvents(value: unknown): OrderEvent[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const events: OrderEvent[] = [];
  for (const entry of value) {
    if (
      !isRecord(entry) ||
      typeof entry.status !== "string" ||
      typeof entry.actor !== "string" ||
      typeof entry.timestamp !== "string" ||
      !Number.isFinite(Date.parse(entry.timestamp))
    ) {
      continue;
    }
    events.push({
      status: entry.status,
      actor: entry.actor,
      timestamp: entry.timestamp,
      ...(typeof entry.note === "string" ? { note: entry.note } : {}),
    });
  }
  return events;
}

function parseRiderAssignments(
  value: unknown,
  orderId: string,
): RiderAssignmentRecord[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) {
    console.warn(`Order ${orderId}: invalid previousRiderAssignments; field omitted.`);
    return undefined;
  }
  const records: RiderAssignmentRecord[] = [];
  for (const entry of value) {
    if (
      !isRecord(entry) ||
      typeof entry.riderId !== "string" ||
      entry.riderId.length === 0 ||
      typeof entry.releasedAt !== "number" ||
      !Number.isFinite(entry.releasedAt) ||
      typeof entry.reason !== "string" ||
      (entry.claimedAt !== undefined &&
        (typeof entry.claimedAt !== "number" || !Number.isFinite(entry.claimedAt)))
    ) {
      console.warn(`Order ${orderId}: invalid previousRiderAssignments entry; entry omitted.`);
      continue;
    }
    records.push({
      riderId: entry.riderId,
      ...(typeof entry.claimedAt === "number" ? { claimedAt: entry.claimedAt } : {}),
      releasedAt: entry.releasedAt,
      reason: entry.reason,
    });
  }
  return records;
}

function parseSupportTickets(value: unknown): SupportTicket[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): SupportTicket[] => {
    if (
      !isRecord(entry) ||
      typeof entry.id !== "string" ||
      (entry.source !== "customer" &&
        entry.source !== "merchant" &&
        entry.source !== "rider") ||
      typeof entry.category !== "string" ||
      typeof entry.issue !== "string" ||
      typeof entry.details !== "string" ||
      typeof entry.createdAt !== "number" ||
      !Number.isFinite(entry.createdAt) ||
      (entry.orderId !== undefined && typeof entry.orderId !== "string") ||
      (entry.storeId !== undefined && typeof entry.storeId !== "string") ||
      (entry.resolvedAt !== undefined &&
        (typeof entry.resolvedAt !== "number" ||
          !Number.isFinite(entry.resolvedAt)))
    ) {
      return [];
    }
    return [{
      id: entry.id,
      source: entry.source,
      category: entry.category,
      issue: entry.issue,
      details: entry.details,
      createdAt: entry.createdAt,
      ...(typeof entry.orderId === "string" ? { orderId: entry.orderId } : {}),
      ...(typeof entry.storeId === "string" ? { storeId: entry.storeId } : {}),
      ...(typeof entry.resolvedAt === "number"
        ? { resolvedAt: entry.resolvedAt }
        : {}),
      // Fields added later; tickets saved before them still load.
      ...(typeof entry.riderId === "string" && entry.riderId
        ? { riderId: entry.riderId }
        : {}),
      ...(entry.priority === "urgent" ? { priority: "urgent" as const } : {}),
      ...(entry.appeal === true ? { appeal: true } : {}),
      ...(typeof entry.reviewStartedAt === "number" && Number.isFinite(entry.reviewStartedAt)
        ? { reviewStartedAt: entry.reviewStartedAt }
        : {}),
      ...(Array.isArray(entry.replies)
        ? {
            replies: entry.replies
              .flatMap((reply): SupportTicketReply[] =>
                isRecord(reply) &&
                typeof reply.id === "string" &&
                typeof reply.author === "string" &&
                typeof reply.text === "string" &&
                typeof reply.at === "number" &&
                Number.isFinite(reply.at)
                  ? [{ id: reply.id, author: reply.author, text: reply.text, at: reply.at }]
                  : [],
              )
              .slice(-SUPPORT_REPLY_MAX_COUNT),
          }
        : {}),
    }];
  });
}

function parseOmniBalances(value: unknown): Record<string, number> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, number] =>
        typeof entry[1] === "number" &&
        Number.isFinite(entry[1]) &&
        entry[1] >= 0,
    ),
  );
}

function parseOmniEvents(value: unknown): OmniTokenEvent[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): OmniTokenEvent[] => {
    if (
      !isRecord(entry) ||
      typeof entry.id !== "string" ||
      typeof entry.roleKey !== "string" ||
      (entry.kind !== "earned" &&
        entry.kind !== "redeemed" &&
        entry.kind !== "penalty") ||
      typeof entry.amount !== "number" ||
      !Number.isFinite(entry.amount) ||
      typeof entry.reason !== "string" ||
      typeof entry.timestamp !== "string" ||
      !Number.isFinite(Date.parse(entry.timestamp)) ||
      typeof entry.balanceAfter !== "number" ||
      !Number.isFinite(entry.balanceAfter) ||
      entry.balanceAfter < 0
    ) {
      return [];
    }
    return [{
      id: entry.id,
      roleKey: entry.roleKey,
      kind: entry.kind,
      amount: entry.amount,
      reason: entry.reason,
      timestamp: entry.timestamp,
      balanceAfter: entry.balanceAfter,
      ...(typeof entry.orderId === "string" ? { orderId: entry.orderId } : {}),
    }];
  });
}

function parseOmniRedemptions(value: unknown): OmniRedemption[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry): OmniRedemption[] => {
    if (
      !isRecord(entry) ||
      typeof entry.id !== "string" ||
      typeof entry.roleKey !== "string" ||
      typeof entry.amount !== "number" ||
      !Number.isFinite(entry.amount) ||
      entry.amount <= 0 ||
      (entry.rewardType !== "free_delivery" &&
        entry.rewardType !== "commission_discount" &&
        entry.rewardType !== "priority_pass" &&
        entry.rewardType !== "store_feature") ||
      typeof entry.label !== "string" ||
      typeof entry.timestamp !== "string" ||
      !Number.isFinite(Date.parse(entry.timestamp))
    ) {
      return [];
    }
    return [{
      id: entry.id,
      roleKey: entry.roleKey,
      amount: entry.amount,
      rewardType: entry.rewardType,
      label: entry.label,
      timestamp: entry.timestamp,
    }];
  });
}

function parseOmniBenefits(
  value: unknown,
): Record<string, OmniBenefits> {
  if (!isRecord(value)) return {};
  const result: Record<string, OmniBenefits> = {};
  for (const [roleKey, rawBenefits] of Object.entries(value)) {
    if (!isRecord(rawBenefits)) continue;
    const benefit = (key: keyof OmniBenefits) => {
      const count = rawBenefits[key];
      return typeof count === "number" &&
        Number.isInteger(count) &&
        count >= 0
        ? count
        : 0;
    };
    result[roleKey] = {
      freeDeliveryCoupons: benefit("freeDeliveryCoupons"),
      merchantCommissionDiscountOrders: benefit(
        "merchantCommissionDiscountOrders",
      ),
      riderPriorityPasses: benefit("riderPriorityPasses"),
      storeFeaturedUntil:
        typeof rawBenefits.storeFeaturedUntil === "number" &&
        Number.isFinite(rawBenefits.storeFeaturedUntil) &&
        rawBenefits.storeFeaturedUntil > 0
          ? rawBenefits.storeFeaturedUntil
          : null,
    };
  }
  return result;
}

/** Bloque 6B: the real Pi payment of a paid order (written by the server). */
function parseOrderPayment(value: unknown): OrderPayment | undefined {
  if (!isRecord(value)) return undefined;
  const { paymentId, txid, amountPi, network } = value;
  if (typeof paymentId !== "string" || !paymentId || typeof txid !== "string" || !txid) return undefined;
  if (typeof amountPi !== "number" || !Number.isFinite(amountPi) || amountPi < 0) return undefined;
  return { paymentId, txid, amountPi, ...(typeof network === "string" ? { network } : {}) };
}

function parseSaved(
  blob: unknown,
  products: readonly { id: string }[],
): DomainState | null {
  if (!isRecord(blob)) return null;
  const raw = blob;
  if (!Array.isArray(raw.orders)) return null;

  const orders: Order[] = [];
  for (const entry of raw.orders) {
    if (!isRecord(entry)) continue;
    const o = entry;
    if (
      typeof o.id !== "string" ||
      typeof o.storeId !== "string" ||
      typeof o.items !== "string" ||
      typeof o.total !== "number" ||
      !Number.isFinite(o.total) ||
      !STATUSES.includes(o.status as OrderStatus)
    ) {
      continue;
    }
    const pickupCoordinates = parseCoordinates(o.pickupCoordinates);
    const deliveryCoordinates = parseCoordinates(o.deliveryCoordinates);
    const events = parseOrderEvents(o.events);
    const chatMessages = parseOrderChat(o.chatMessages);
    const previousRiderAssignments = parseRiderAssignments(
      o.previousRiderAssignments,
      o.id,
    );
    for (const field of ["pickupQrToken", "claimedByRiderId"] as const) {
      const value = o[field];
      if (value !== undefined && !(typeof value === "string" && value.length > 0)) {
        console.warn(`Order ${o.id}: invalid ${field}; field omitted.`);
      }
    }
    if (
      o.deliveryPin !== undefined &&
      !(typeof o.deliveryPin === "string" && /^\d{4}$/.test(o.deliveryPin))
    ) {
      console.warn(`Order ${o.id}: invalid deliveryPin; field omitted.`);
    }
    const payment = parseOrderPayment(o.payment);
    orders.push({
      id: o.id,
      storeId: o.storeId,
      customer: typeof o.customer === "string" ? o.customer : "Customer",
      address: typeof o.address === "string" ? o.address : "",
      ...(isValidCustomerPhone(o.customerPhone)
        ? { customerPhone: o.customerPhone.trim() }
        : {}),
      items: o.items,
      total: o.total,
      status: o.status as OrderStatus,
      claimed: o.claimed === true,
      ...(typeof o.riderId === "string" ? { riderId: o.riderId } : {}),
      pickedUp: o.pickedUp === true,
      ...(typeof o.claimedAt === "number" && Number.isFinite(o.claimedAt)
        ? { claimedAt: o.claimedAt }
        : {}),
      ...(typeof o.deliveredAt === "number" && Number.isFinite(o.deliveredAt)
        ? { deliveredAt: o.deliveredAt }
        : {}),
      ...(typeof o.riderPerformanceBonusPi === "number" &&
      Number.isFinite(o.riderPerformanceBonusPi) &&
      o.riderPerformanceBonusPi >= 0
        ? { riderPerformanceBonusPi: o.riderPerformanceBonusPi }
        : {}),
      mine: o.mine === true,
      createdAt: typeof o.createdAt === "number" ? o.createdAt : Date.now(),
      ...(o.isCourier === true ? { isCourier: true } : {}),
      ...(typeof o.pickupAddress === "string"
        ? { pickupAddress: o.pickupAddress }
        : {}),
      ...(typeof o.description === "string"
        ? { description: o.description }
        : {}),
      ...(typeof o.promoDiscountPi === "number" &&
      Number.isFinite(o.promoDiscountPi) &&
      o.promoDiscountPi >= 0
        ? { promoDiscountPi: o.promoDiscountPi }
        : {}),
      ...(typeof o.promoLabel === "string" ? { promoLabel: o.promoLabel } : {}),
      ...(o.freeDelivery === true ? { freeDelivery: true } : {}),
      ...(typeof o.delayed === "boolean" ? { delayed: o.delayed } : {}),
      ...(o.riderPriorityPassApplied === true
        ? { riderPriorityPassApplied: true }
        : {}),
      ...(events ? { events } : {}),
      ...(chatMessages && chatMessages.length > 0 ? { chatMessages } : {}),
      ...(typeof o.prepTimeMinutes === "number" &&
      Number.isInteger(o.prepTimeMinutes) &&
      o.prepTimeMinutes > 0 &&
      o.prepTimeMinutes <= 120
        ? { prepTimeMinutes: o.prepTimeMinutes }
        : {}),
      ...(typeof o.prepDelayMinutes === "number" &&
      Number.isInteger(o.prepDelayMinutes) &&
      o.prepDelayMinutes > 0 &&
      o.prepDelayMinutes <= MAX_PREP_DELAY_MINUTES
        ? { prepDelayMinutes: o.prepDelayMinutes }
        : {}),
      ...(pickupCoordinates ? { pickupCoordinates } : {}),
      ...(deliveryCoordinates ? { deliveryCoordinates } : {}),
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
      ...(typeof o.pi_rate_locked === "number" && Number.isFinite(o.pi_rate_locked)
        ? { pi_rate_locked: o.pi_rate_locked }
        : {}),
      ...(typeof o.pickupPin === "string" && /^\d{4}$/.test(o.pickupPin)
        ? { pickupPin: o.pickupPin }
        : {}),
      ...(typeof o.deliveryPin === "string" && /^\d{4}$/.test(o.deliveryPin)
        ? { deliveryPin: o.deliveryPin }
        : {}),
      ...(typeof o.pickupQrToken === "string" && o.pickupQrToken.length > 0
        ? { pickupQrToken: o.pickupQrToken }
        : {}),
      ...(typeof o.claimedByRiderId === "string" && o.claimedByRiderId.length > 0
        ? { claimedByRiderId: o.claimedByRiderId }
        : {}),
      ...(previousRiderAssignments ? { previousRiderAssignments } : {}),
      ...(typeof o.split_merchant_pi === "number" &&
      Number.isFinite(o.split_merchant_pi)
        ? { split_merchant_pi: o.split_merchant_pi }
        : {}),
      ...(typeof o.split_rider_pi === "number" && Number.isFinite(o.split_rider_pi)
        ? { split_rider_pi: o.split_rider_pi }
        : {}),
      ...(typeof o.split_admin_pi === "number" && Number.isFinite(o.split_admin_pi)
        ? { split_admin_pi: o.split_admin_pi }
        : {}),
      ...(payment ? { payment } : {}),
      ...(o.paymentRefund === "pending_manual" ? { paymentRefund: "pending_manual" as const } : {}),
    });
  }

  const cart: Record<string, number> = {};
  if (isRecord(raw.cart)) {
    for (const [id, qty] of Object.entries(raw.cart)) {
      if (
        products.some((product) => product.id === id) &&
        typeof qty === "number" &&
        Number.isFinite(qty) &&
        qty > 0
      ) {
        cart[id] = Math.min(qty, 20);
      }
    }
  }

  const balance =
    typeof raw.balance === "number" && Number.isFinite(raw.balance)
      ? raw.balance
      : STARTING_BALANCE;

  return {
    cart,
    orders,
    supportTickets: parseSupportTickets(raw.supportTickets),
    balance,
    omniBalances: withMerchantStartingOmni(parseOmniBalances(raw.omniBalances)),
    omniEvents: parseOmniEvents(raw.omniEvents),
    omniRedemptions: parseOmniRedemptions(raw.omniRedemptions),
    omniBenefits: parseOmniBenefits(raw.omniBenefits),
    appliedLedger: Array.isArray(raw.appliedLedger)
      ? raw.appliedLedger.filter((id): id is string => typeof id === "string").slice(-LEDGER_MEMORY)
      : [],
  };
}

export interface CheckoutResult {
  ok: boolean;
  message?: string;
  orderId?: string;
}

/** Bloque 6B: result of paying the cart with real Pi (Testnet). */
export type PiCheckoutResult =
  | { ok: true; orderIds: string[] }
  | { ok: false; reason: string; cancelled?: boolean; stage?: PiPaymentStage; message?: string; paymentId?: string; txid?: string };

export interface OmniBalanceView {
  balances: Record<string, number>;
  events: OmniTokenEvent[];
  redemptions: OmniRedemption[];
  benefits: Record<string, OmniBenefits>;
}

interface OmnidropContextValue {
  role: Role;
  setRole: (role: Role) => void;
  ready: boolean;
  sync: SyncState;
  /** Shared orders through Supabase (Fase 5): "off" means local mode only. */
  cloudSync: CloudSyncState;
  retryCloudSync: () => void;
  /**
   * One page of this account's whole order history, newest first, and the
   * `before` of the next one (null at the end). It never enters `orders`: what
   * a page brings is only to look at (useOrderHistory).
   */
  loadOrderPage: (before: string | null) => Promise<{ orders: Order[]; before: string | null }>;
  recoverPickupCode: (orderId: string) => Promise<boolean>;
  cart: Record<string, number>;
  cartCount: number;
  orders: Order[];
  supportTickets: SupportTicket[];
  balance: number;
  omni: OmniBalanceView;
  getOmniBalance: (roleKey: string) => number;
  setQty: (productId: string, qty: number) => void;
  clearCart: () => void;
  checkout: (
    piRateLocked: number,
    options?: CheckoutOptions,
  ) => CheckoutResult;
  /**
   * Bloque 6B: pays the cart with real Pi (Testnet) through Pi.createPayment.
   * The server approves and completes the payment and creates the paid
   * orders; this device then adds them without touching the simulated balance.
   */
  checkoutWithPi: (
    piRateLocked: number,
    options: CheckoutOptions & { quoteId: string },
  ) => Promise<PiCheckoutResult>;
  /** Bloque 6B: true when the cart is paid with real Pi (Testnet deploy, signed in with Pi). */
  realPiPayments: boolean;
  /** Mainnet, signed in with Pi: everything can be explored, but nothing is ordered or paid (R6). */
  mainnetExploring: boolean;
  markReady: (orderId: string) => void;
  /** Accepts a new order with a preparation estimate (15/20/25/40, default 20 min). */
  acceptOrder: (orderId: string, prepTimeMinutes?: number) => void;
  /**
   * Kitchen delay: adds 10 minutes to the estimate of an order being prepared
   * and records it in the order history. Capped at 60 extra minutes.
   */
  addPrepDelay: (orderId: string, actor: string) => OmniActionResult;
  claimOrder: (orderId: string, riderId?: string) => boolean;
  /**
   * Resolves false, without changing the order, when pickup is not authorized.
   * With cloud sync on, a synced order is checked by the server (Bloque 2).
   */
  confirmPickup: (orderId: string, credentials?: PickupCredentials) => Promise<boolean>;
  /**
   * True for a synced order whose delivery PIN only the server knows (this
   * device never saw it): the rider must still type the customer's PIN.
   */
  deliveryPinRequired: (orderId: string) => boolean;
  /**
   * Bloque 4C: asks the server to price the current cart (prices, promotion
   * validity by the server clock, delivery fees, 15-minute Rate Lock).
   */
  requestQuote: (input: {
    address: string;
    deliveryCoordinates: Coordinates;
    promotionId?: string;
    cart?: Record<string, number>;
  }) => Promise<QuoteRequestResult>;
  /** Bloque 5: server quote of a mandado (distance-tier fee between both points, Rate Lock). */
  requestCourierQuote: (points: {
    pickupCoordinates: Coordinates;
    deliveryCoordinates: Coordinates;
  }) => Promise<QuoteRequestResult>;
  /** Id of the mandado the server refused to register (already cancelled here, not charged), or null. */
  refusedErrandId: string | null;
  dismissRefusedErrand: () => void;
  /**
   * Returns ok: false, without changing the order, unless it is picked up, not
   * yet delivered and has a valid assigned rider. The bonus must come from the
   * assigned rider's own performance level.
   */
  markDelivered: (
    orderId: string,
    performanceBonusPi: number,
    credentials?: DeliveryCredentials,
  ) => Promise<OmniActionResult>;
  cancelOrder: (
    orderId: string,
    reason: string,
    actor: string,
    onlyIfNew?: boolean,
  ) => OmniActionResult;
  createSupportTicket: (
    input: CreateSupportTicketInput,
  ) => { ok: boolean; message?: string; ticketId?: string };
  resolveSupportTicket: (ticketId: string) => OmniActionResult;
  /** Marks an open ticket "En revisión". */
  reviewSupportTicket: (ticketId: string) => OmniActionResult;
  /** Adds an answer the rider sees in "Mis Tickets"; also puts it in review. */
  replySupportTicket: (ticketId: string, author: string, text: string) => OmniActionResult;
  releaseOrder: (
    orderId: string,
    riderId: string,
    reason: string,
    merchantDelayed?: boolean,
  ) => OmniActionResult;
  penalizeRider: (
    riderId: string,
    amount: number,
    reason: string,
  ) => OmniActionResult;
  /**
   * Debits (negative `delta`) or refunds (positive) whole $OMNI of a store,
   * logged in the $OMNI history. Used by paid advertising (debit on request,
   * refund when /admin rejects it).
   */
  adjustMerchantOmni: (storeId: string, delta: number, reason: string) => OmniActionResult;
  /** The rider reached the pickup point: the customer is told, once per claim. */
  reportRiderAtStore: (orderId: string) => void;
  /**
   * Records in the order's events, with its timestamp, that the assigned
   * rider messaged or called the customer. Only while the order is picked up
   * and not yet delivered. It does not send anything outside the app.
   */
  logRiderContactAttempt: (
    orderId: string,
    channel: RiderContactChannel,
    note?: string,
  ) => OmniActionResult;
  /**
   * Order chat while it is on the way (picked up, not delivered). The customer
   * writes only on their own order; a rider message also counts as a recorded
   * contact attempt. Messages stay in the order (demo data), nothing leaves the app.
   */
  sendOrderChatMessage: (
    orderId: string,
    sender: OrderChatSender,
    text: string,
  ) => OmniActionResult;
  createCourierOrder: (
    input: CreateCourierOrderInput,
  ) => CheckoutResult;
  redeemOmniTokens: (
    input: RedeemOmniTokensInput,
  ) => OmniActionResult;
  /**
   * Preview only. Resets the demo order data (orders, cart, balance, tickets,
   * $OMNI) to zero orders. `withSamples: true` loads the 8 sample orders instead.
   * Stores, catalog, riders and platform configuration live in other providers
   * and are not touched.
   */
  resetPreviewDemo: (options?: { withSamples?: boolean }) => void;
  topUp: () => void;
}

const OmnidropContext = createContext<OmnidropContextValue | undefined>(undefined);

export function OmnidropProvider({ children }: { children: ReactNode }) {
  const { user, previewMode } = usePiAuth();
  // R6: not even a simulated order with a real Pi session in Mainnet.
  const mainnetExploring = isMainnetBlocked() && !previewMode;
  // Bloque 6A-fix / 6A-fix2: with the app's own Pi login (every
  // environment) there is no App Studio storage (pi.userState),
  // so this state stays on the device, one key per Pi user, like the browser
  // demo. Orders, shared state and the ledger still sync through Supabase
  // with the Pi session.
  const localPersistence = previewMode || usesOwnPiLogin();
  const storageKey = previewMode
    ? PREVIEW_STORAGE_KEY
    : `${TESTNET_STORAGE_KEY_PREFIX}${user?.uid ?? "anonymous"}`;
  const merchantOperations = useMerchantOperations();
  const { resetDemoShiftState, setSharedLocationTarget } = useRiderOperations();
  const {
    config: platformConfig,
    ready: platformConfigReady,
    isActorActive,
  } = usePlatformConfig();
  const [state, dispatch] = useReducer(reducer, false, initialState);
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
  const productsRef = useRef(merchantOperations.products);
  productsRef.current = merchantOperations.products;
  const previewModeRef = useRef(previewMode);
  previewModeRef.current = previewMode;
  const localPersistenceRef = useRef(localPersistence);
  localPersistenceRef.current = localPersistence;
  const roleRef = useRef(role);
  roleRef.current = role;
  const lastPreviewSerialized = useRef<string | null>(null);
  const previewStorageBlocked = useRef(false);

  useEffect(() => {
    if (!merchantOperations.ready) return;
    let cancelled = false;

    if (localPersistence) {
      try {
        const serialized = window.localStorage.getItem(storageKey);
        if (serialized !== null) {
          const parsed = parseSaved(
            JSON.parse(serialized) as unknown,
            productsRef.current,
          );
          if (!parsed) {
            throw new Error("Saved preview state is invalid.");
          }
          dispatch({ type: "hydrate", state: parsed });
          lastPreviewSerialized.current = JSON.stringify(serialize(parsed));
        } else {
          lastPreviewSerialized.current = null;
        }
        previewStorageBlocked.current = false;
        setSync("saved");
      } catch (error) {
        console.error("Could not load preview Omnidrop data:", error);
        previewStorageBlocked.current = true;
        setSync("offline");
      } finally {
        setReady(true);
      }

      return () => {
        cancelled = true;
        if (timer.current) clearTimeout(timer.current);
      };
    }

    async function load() {
      try {
        const record = await pi.userState.get(STATE_KEY);
        const saved = record ? parseSaved(record.blob, productsRef.current) : null;
        if (!cancelled && saved) dispatch({ type: "hydrate", state: saved });
      } catch (error) {
        console.error("Could not load saved Omnidrop data:", error);
        if (!cancelled) setSync("offline");
      } finally {
        if (!cancelled) setReady(true);
      }
    }
    load();
    return () => {
      cancelled = true;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [merchantOperations.ready, localPersistence, storageKey]);

  useEffect(() => {
    if (!localPersistence || !ready || previewStorageBlocked.current) return;
    const serialized = JSON.stringify(serialize(state));
    if (serialized === lastPreviewSerialized.current) return;
    try {
      window.localStorage.setItem(storageKey, serialized);
      lastPreviewSerialized.current = serialized;
      setSync("saved");
    } catch (error) {
      console.error("Could not save preview Omnidrop data:", error);
      setSync("offline");
    }
  }, [localPersistence, storageKey, ready, state]);

  useEffect(() => {
    if (!localPersistence) return;

    function syncPreviewState(event: StorageEvent) {
      if (event.key !== storageKey && event.key !== null) return;
      try {
        const serialized = event.key === null ? null : event.newValue;
        const parsed = serialized
          ? parseSaved(JSON.parse(serialized) as unknown, productsRef.current)
          : null;
        if (serialized && !parsed) {
          throw new Error("Received preview state is invalid.");
        }
        previewStorageBlocked.current = false;
        lastPreviewSerialized.current = parsed
          ? JSON.stringify(serialize(parsed))
          : null;
        dispatch({ type: "hydrate", state: parsed ?? initialState() });
        setSync("saved");
      } catch (error) {
        console.error("Could not sync preview Omnidrop data:", error);
        previewStorageBlocked.current = true;
        setSync("offline");
      }
    }

    window.addEventListener("storage", syncPreviewState);
    return () => window.removeEventListener("storage", syncPreviewState);
  }, [localPersistence, storageKey]);

  // --- Cloud order sync (Fase 5, bloque 2) ---------------------------------
  const [cloudSync, setCloudSync] = useState<CloudSyncState>("off");
  const [refusedErrandId, setRefusedErrandId] = useState<string | null>(null);
  /** Per order: the shared copy this device last agreed on with the server. */
  const cloudAgreed = useRef(new Map<string, string>());
  /** Per order: server version (updated_at) of that agreed copy. */
  const cloudVersions = useRef(new Map<string, string>());
  const [syncAttempt, setSyncAttempt] = useState(0);
  const recoverCode = useRef<((id: string) => Promise<boolean>) | null>(null);
  const cloudKick = useRef<(() => void) | null>(null);
  const deviceRiderId = useRef<string | null>(null);
  /** Per order: custody flags from the server (Bloque 2). */
  const cloudCustodyFlags = useRef(new Map<string, CloudCustodyFlags>());
  /** Orders whose pickup code this store device issued and has not sent yet. */
  const pendingPickupCodes = useRef(new Set<string>());
  /** Server pickup/delivery check; null when cloud sync is off. */
  const cloudCustodyCall = useRef<CloudCustodyCall | null>(null);
  /** POST /api/quotes with this device's sync credentials; null when sync is off. */
  const cloudQuoteCall = useRef<((body: Record<string, unknown>) => Promise<Response>) | null>(null);
  /** GET /api/orders by pages with this device's sync credentials; null when sync is off. */
  const cloudHistoryCall = useRef<OmnidropContextValue["loadOrderPage"] | null>(null);
  /** Order → quote it was checked out with, sent on its first upload. */
  const orderQuotes = useRef(new Map<string, string>());
  const custodyInFlight = useRef(new Map<string, Promise<CloudCustodyResult>>());

  useEffect(() => {
    if (!ready) return;
    /**
     * Orders sync with the server in two ways (Bloque 4B): with the demo sync
     * key (?sync=, sent as a header) or, without it, with the verified Pi
     * session cookie (/api/session). token null = Pi session mode.
     */
    const startCloudSync = (token: string | null): (() => void) => {
      const piMode = token === null;
      setCloudSync("connecting");
      let stopped = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      // One cloud task at a time (sync rounds and custody checks), in order.
      let queue: Promise<unknown> = Promise.resolve();
      const exclusive = <T,>(task: () => Promise<T>): Promise<T> => {
        const run = queue.then(task);
        queue = run.catch(() => undefined);
        return run;
      };

      const request = (method: "GET" | "POST" | "PATCH", body?: unknown, path = "/api/orders") =>
        fetch(path, {
          method,
          headers: {
            "content-type": "application/json",
            // Demo sync key or, in Pi session mode, the Bearer copy of the
            // session for browsers that block its cookie (Bloque 6A-fix3).
            ...(token ? { [SYNC_TOKEN_HEADER]: token } : sessionAuthHeaders()),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
          // The Pi session travels as an httpOnly cookie (and the Bearer copy above).
          credentials: "include",
          cache: "no-store",
          signal: AbortSignal.timeout(CLOUD_REQUEST_TIMEOUT_MS),
        });

      const schedule = (delay: number) => {
        if (stopped) return;
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => void exclusive(round), delay);
      };

      const rememberCustody = (row: CloudOrderRow) => {
        if (!row.custody || typeof row.custody !== "object") return;
        cloudCustodyFlags.current.set(row.id, {
          pickupCodeId:
            typeof row.custody.pickupCodeId === "string" ? row.custody.pickupCodeId : null,
          deliveryPin: row.custody.deliveryPin === true,
        });
      };

      /**
       * Server copies carry no secrets: keep the ones this device knows. A
       * pickup code that is no longer the server's current one is dropped
       * (another store device issued the code), so it is never shown stale.
       */
      const mergeRemote = (parsed: Order, local: Order | undefined, row: CloudOrderRow): Order => {
        const kept = local ? custodySecrets(local) : {};
        const serverCodeId = row.custody?.pickupCodeId;
        const localCodeId = local?.pickupQrToken?.slice(-8);
        if (
          typeof serverCodeId === "string" &&
          localCodeId !== undefined &&
          localCodeId !== serverCodeId &&
          !pendingPickupCodes.current.has(row.id)
        ) {
          delete kept.pickupPin;
          delete kept.pickupQrToken;
        }
        if (!kept.pickupPin || !kept.pickupQrToken) {
          codesAsked.delete(`merchant:${row.id}:${parsed.status}`);
        }
        return { ...parsed, ...kept, mine: row.own === true || local?.mine === true };
      };

      /**
       * Brings server copies into local state. A server copy replaces the local
       * order unless this device changed it since the last agreement (then the
       * next push decides, and the server answers 409 if both changed).
       * `forced` ids come from a rejected push: the server copy always wins.
       */
      const applyRows = (rows: CloudOrderRow[], forced: Set<string>) => {
        const current = latest.current;
        const localById = new Map(current.orders.map((order) => [order.id, order]));
        const incoming = new Map<string, Order>();
        for (const row of rows) {
          rememberCustody(row);
          const parsed = parseSaved({ orders: [row.payload] }, productsRef.current)?.orders[0];
          if (!parsed || parsed.id !== row.id) continue;
          const remoteKey = sharedOrderKey(parsed);
          const agreed = cloudAgreed.current.get(row.id);
          const local = localById.get(row.id);
          const localKey = local ? sharedOrderKey(local) : undefined;
          if (localKey === remoteKey) {
            cloudAgreed.current.set(row.id, remoteKey);
            cloudVersions.current.set(row.id, row.updatedAt);
            // Paid in Pi Browser and already here as someone else's: it is this customer's.
            if (local && row.own === true && !local.mine) incoming.set(row.id, { ...local, mine: true });
            continue;
          }
          if (!forced.has(row.id) && agreed !== undefined) {
            // Server copy unchanged since our agreement: our local change is pending.
            if (remoteKey === agreed) continue;
            // Both sides changed: keep the old version so the push gets a 409.
            if (localKey !== undefined && localKey !== agreed) continue;
          }
          incoming.set(row.id, mergeRemote(parsed, local, row));
          cloudAgreed.current.set(row.id, remoteKey);
          cloudVersions.current.set(row.id, row.updatedAt);
        }
        if (incoming.size === 0) return;
        const merged = current.orders.map((order) => incoming.get(order.id) ?? order);
        const added = [...incoming.values()]
          .filter((order) => !localById.has(order.id))
          .sort((a, b) => b.createdAt - a.createdAt);
        const next: DomainState = { ...current, orders: [...added, ...merged] };
        latest.current = next;
        act({ type: "hydrate", state: next });
      };

      /** Open orders already asked for, so one that nobody finds is not asked in every round. */
      const closedAsked = new Set<string>();

      /**
       * An order still open here and missing from the full list was closed, or taken
       * by another rider: this device takes its last state from the history. Without
       * one it is no longer for this device and goes away; a purchase of this customer
       * is never removed.
       */
      async function settleClosed(listed: Set<string>) {
        const settled = (order: Order) =>
          (order.status === "new" || order.status === "preparing" || order.status === "ready") &&
          cloudAgreed.current.get(order.id) === sharedOrderKey(order);
        const missing = new Set(
          latest.current.orders
            .filter((order) => !listed.has(order.id) && !closedAsked.has(order.id) && settled(order))
            .map((order) => order.id),
        );
        if (missing.size === 0) return;
        const response = await request("GET", undefined, "/api/orders?limit=150");
        const data = (await response.json().catch(() => null)) as { orders?: unknown } | null;
        if (stopped || !response.ok || !data || !Array.isArray(data.orders)) return;
        const rows: unknown[] = data.orders;
        const found = rows.filter(isCloudOrderRow).filter((row) => missing.has(row.id));
        applyRows(found, new Set());
        for (const id of missing) closedAsked.add(id);
        for (const row of found) missing.delete(row.id);
        const orders = latest.current.orders.filter((order) => order.mine || !missing.has(order.id) || !settled(order));
        if (orders.length === latest.current.orders.length) return;
        const next: DomainState = { ...latest.current, orders };
        latest.current = next;
        act({ type: "hydrate", state: next });
      }

      async function pushLocalChanges(rejected: CloudOrderRow[], forced: Set<string>, refused: Set<string>) {
        if (isMainnetBlocked()) return; // R6: exploring Mainnet sends no order at all.
        for (const order of latest.current.orders) {
          const key = sharedOrderKey(order);
          if (cloudAgreed.current.get(order.id) === key) continue;
          const base = cloudVersions.current.get(order.id);
          // A pickup code issued here on accept goes to the server once, apart.
          const pickupCode =
            base && pendingPickupCodes.current.has(order.id) && order.pickupPin && order.pickupQrToken
              ? { pickupPin: order.pickupPin, pickupQrToken: order.pickupQrToken }
              : undefined;
          const response = await request(
            base ? "PATCH" : "POST",
            base
              ? {
                  order: sharedOrderFields(order),
                  baseUpdatedAt: base,
                  ...(pickupCode ? { pickupCode } : {}),
                }
              : {
                  order: sharedOrderFields(order),
                  secrets: custodySecrets(order),
                  ...(orderQuotes.current.has(order.id) ? { quoteId: orderQuotes.current.get(order.id) } : {}),
                },
          );
          const data = (await response.json().catch(() => null)) as {
            order?: unknown;
            reason?: string;
          } | null;
          const row = data?.order;
          if (base && (response.status === 409 || response.status === 403)) rememberTap(order);
          const outcome = pushOutcome(response.status, data?.reason, isCloudOrderRow(row));
          if (outcome === "saved" && isCloudOrderRow(row)) {
            rememberCustody(row);
            pendingPickupCodes.current.delete(order.id);
            orderQuotes.current.delete(order.id);
            cloudAgreed.current.set(order.id, key);
            cloudVersions.current.set(order.id, row.updatedAt);
          } else if (outcome === "quote") {
            // Expired, used or not matching quote (e.g. offline for over 15
            // minutes): the next round uploads it without the quote.
            console.warn(`Order ${order.id}: quote not accepted (${data?.reason}).`);
            orderQuotes.current.delete(order.id);
          } else if (outcome === "conflict" && isCloudOrderRow(row)) {
            // Someone else changed it first, or the server refused the change.
            pendingPickupCodes.current.delete(order.id);
            rejected.push(row);
            forced.add(order.id);
          } else if (outcome === "refused") {
            console.warn(`Order ${order.id} not synced: ${data?.reason ?? response.status}`);
            // A mandado waiting for a rider: the round decides after reading the
            // server's orders (it may already be there, e.g. after a reload).
            if (!base && isWaitingErrand(order)) refused.add(order.id);
            // Nothing to restore from: stop retrying it.
            else cloudAgreed.current.set(order.id, key);
          } else if (outcome === "signed_out") {
            throw Object.assign(new Error("Sync key rejected"), { rejectedKey: true });
          } else {
            throw new Error(`Order sync failed (${response.status})`);
          }
        }
      }

      /**
       * The store marks an order ready while a rider takes it: whoever reaches the server second is
       * refused only for being a few seconds old. That tap is made again, once, on the server's copy.
       */
      const crossed = new Map<string, Action>();
      const repeated = new Set<string>();
      /** Only what was tapped here: not what the order already had when it came from the server. */
      const rememberTap = ({ id: orderId, status, claimed, riderId }: Order) => {
        const before = JSON.parse(cloudAgreed.current.get(orderId) ?? "{}") as Partial<Order>;
        if (status === "ready" && before.status === "preparing") {
          crossed.set(orderId, { type: "setStatus", orderId, status, actor: "merchant", at: Date.now() });
        } else if (claimed && riderId && before.claimed !== true) {
          crossed.set(orderId, { type: "claim", orderId, riderId, at: Date.now() });
        }
      };
      const repeatCrossed = () => {
        for (const [orderId, tap] of crossed) {
          const now = latest.current.orders.find((order) => order.id === orderId);
          if (!now || repeated.has(orderId) || (tap.type === "claim" ? now.claimed : now.status !== "preparing")) continue;
          repeated.add(orderId);
          act(tap);
          latest.current = reducer(latest.current, tap);
        }
        crossed.clear();
      };

      /** The server will never have this mandado: cancelled and refunded here, and the customer is told. */
      const cancelRefusedErrand = (orderId: string) => {
        const order = latest.current.orders.find((item) => item.id === orderId);
        if (!order || !isWaitingErrand(order)) return;
        const action: Action = {
          type: "cancel",
          orderId,
          reason: "customer.courier.refused",
          actor: "system",
          at: Date.now(),
          onlyIfNew: false,
        };
        act(action);
        latest.current = reducer(latest.current, action);
        const cancelled = latest.current.orders.find((item) => item.id === orderId);
        if (cancelled) cloudAgreed.current.set(orderId, sharedOrderKey(cancelled));
        orderQuotes.current.delete(orderId);
        setRefusedErrandId(orderId);
      };

      /** Server copy → local order (secrets kept), recorded as agreed. */
      const adoptRow = (row: CloudOrderRow): Order | null => {
        rememberCustody(row);
        const parsed = parseSaved({ orders: [row.payload] }, productsRef.current)?.orders[0];
        if (!parsed || parsed.id !== row.id) return null;
        const local = latest.current.orders.find((order) => order.id === row.id);
        const merged = mergeRemote(parsed, local, row);
        cloudAgreed.current.set(row.id, sharedOrderKey(merged));
        cloudVersions.current.set(row.id, row.updatedAt);
        return merged;
      };

      /**
       * Orders this device already asked codes for, per side and status: a
       * code issued later (on accept) is asked again when the status moves.
       */
      const codesAsked = new Set<string>();

      /**
       * Bloque 4B: a synced order never carries its codes. The store side asks
       * for the pickup code of its active orders and the customer side for the
       * delivery PIN of its own orders (and the pickup code of its mandados).
       * Riders never ask. The server decides what each caller may read.
       */
      let codeOffset = 0;
      async function fetchMissingCodes(targetId?: string) {
        const side =
          roleRef.current === "merchant" ? "merchant" : roleRef.current === "customer" ? "customer" : null;
        if (!side || (targetId && side !== "merchant")) return;
        const username = userRef.current?.username;
        const candidates = latest.current.orders
          .filter((order) => {
            if (targetId ? order.id !== targetId : !cloudVersions.current.has(order.id)) return false;
            if (order.status !== "new" && order.status !== "preparing" && order.status !== "ready") {
              return false;
            }
            if (side === "merchant") {
              if (!targetId && codesAsked.has(`${side}:${order.id}:${order.status}`)) return false;
              return order.isCourier !== true && (!order.pickupPin || !order.pickupQrToken);
            }
            const own = order.mine || (piMode && Boolean(username) && order.customer === `@${username}`);
            return own && (!order.deliveryPin || (order.isCourier === true && !order.pickupPin));
          });
        // Rotate so repeated denials cannot starve later orders.
        if (!candidates.length) return;
        const offset = targetId ? 0 : codeOffset % candidates.length;
        const wanted = candidates.slice(offset).concat(candidates.slice(0, offset)).slice(0, CODES_PER_ROUND);
        if (!targetId) codeOffset = offset + wanted.length;
        for (const order of wanted) {
          if (stopped) return;
          const response = await request(
            "GET",
            undefined,
            `${CLOUD_CODES_PATH}?orderId=${encodeURIComponent(order.id)}&role=${side}`,
          );
          if (!response.ok) continue;
          const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
          const codes: CustodySecrets = {
            ...(typeof data?.pickupPin === "string" && /^\d{4}$/.test(data.pickupPin)
              ? { pickupPin: data.pickupPin }
              : {}),
            ...(typeof data?.pickupQrToken === "string" && data.pickupQrToken
              ? { pickupQrToken: data.pickupQrToken }
              : {}),
            ...(typeof data?.deliveryPin === "string" && /^\d{4}$/.test(data.deliveryPin)
              ? { deliveryPin: data.deliveryPin }
              : {}),
          };
          if (Object.keys(codes).length === 0) continue;
          // A pickup code issued here meanwhile (accept) wins over this older answer.
          const now = latest.current.orders.find((item) => item.id === order.id);
          if (stopped || !now || now.status !== order.status || roleRef.current !== side) continue;
          if (side === "merchant") {
            if (!codes.pickupPin || !codes.pickupQrToken || (now.pickupPin && now.pickupQrToken)) continue;
            codesAsked.add(`${side}:${order.id}:${order.status}`);
          }
          const action: Action = { type: "setOrderCodes", orderId: order.id, codes };
          act(action);
          latest.current = reducer(latest.current, action);
        }
      }

      recoverCode.current = (id) =>
        exclusive(async () => {
          if (stopped) return false;
          await fetchMissingCodes(id);
          const order = latest.current.orders.find((item) => item.id === id);
          return Boolean(order?.pickupPin && order.pickupQrToken);
        }).catch(() => false);

      let ledgerCursor: string | null = null;
      let ledgerOff = false;

      /**
       * Bloque 5: refunds and $OMNI credits recorded on the server (by any
       * device) reach this one. Ids already applied here are skipped.
       */
      async function syncLedger() {
        if (ledgerOff || stopped) return;
        const response = await request(
          "GET",
          undefined,
          `${CLOUD_LEDGER_PATH}${ledgerCursor ? `?since=${encodeURIComponent(ledgerCursor)}` : ""}`,
        );
        // Table missing or no ledger for this role: keep the local behaviour.
        if (response.status === 503 || response.status === 403) {
          ledgerOff = true;
          return;
        }
        if (!response.ok) return;
        const data = (await response.json().catch(() => null)) as { scope?: unknown; entries?: unknown } | null;
        const rawEntries: unknown[] = Array.isArray(data?.entries) ? (data?.entries as unknown[]) : [];
        const entries = rawEntries.filter(isLedgerMovement);
        if (entries.length === 0) return;
        const action: Action = { type: "applyLedger", entries, trustCustomer: data?.scope === "own" };
        act(action);
        latest.current = reducer(latest.current, action);
        ledgerCursor = entries[entries.length - 1].createdAt;
      }

      async function round() {
        if (stopped) return;
        try {
          const rejected: CloudOrderRow[] = [];
          const forced = new Set<string>();
          const refused = new Set<string>();
          await pushLocalChanges(rejected, forced, refused);
          const response = await request("GET");
          const data = (await response.json().catch(() => null)) as {
            orders?: unknown;
            complete?: boolean;
            reason?: string;
          } | null;
          if (response.status === 401 || data?.reason === "sync_disabled") {
            throw Object.assign(new Error("Sync key rejected"), { rejectedKey: true });
          }
          const rows = data?.orders;
          if (!response.ok || !Array.isArray(rows)) {
            throw new Error(`Order list failed (${response.status})`);
          }
          if (stopped) return;
          const served = rows.filter(isCloudOrderRow);
          applyRows([...rejected, ...served], forced);
          repeatCrossed();
          for (const id of refused) {
            if (!served.some((row) => row.id === id)) cancelRefusedErrand(id);
          }
          setCloudSync("online");
          if (data?.complete === true) {
            await settleClosed(new Set(served.map((row) => row.id))).catch(() => undefined);
          }
          await fetchMissingCodes().catch(() => undefined);
          await syncLedger().catch(() => undefined);
        } catch (error) {
          if (stopped) return;
          if ((error as { rejectedKey?: boolean }).rejectedKey) {
            // Wrong key, expired Pi session or sync off on the server: stay local, stop polling.
            console.warn(
              piMode
                ? "Cloud sync stopped: the Pi session is no longer valid."
                : "Cloud sync disabled: the server rejected the sync key.",
            );
            setCloudSync("rejected");
            stopped = true;
            cloudKick.current = null;
            recoverCode.current = null;
            cloudCustodyCall.current = null;
            cloudQuoteCall.current = null;
            cloudHistoryCall.current = null;
            return;
          }
          setCloudSync("offline");
        } finally {
          schedule(CLOUD_POLL_MS);
        }
      }

      /**
       * Pickup or delivery checked by the server. Pending local changes (for
       * example the claim) are pushed first; the answer is applied inside the
       * same lock so no sync round can interleave.
       */
      cloudQuoteCall.current = (body) => request("POST", body, CLOUD_QUOTES_PATH);

      cloudHistoryCall.current = async (before) => {
        const cursor = before ? `&before=${encodeURIComponent(before)}` : "";
        const response = await request("GET", undefined, `/api/orders?limit=${HISTORY_PAGE}${cursor}`);
        const data = (await response.json().catch(() => null)) as { orders?: unknown; nextBefore?: unknown } | null;
        if (!response.ok || !data || !Array.isArray(data.orders)) {
          throw new Error(`Order history failed (${response.status})`);
        }
        const payloads = data.orders.filter(isCloudOrderRow).map((row) => row.payload);
        return {
          orders: parseSaved({ orders: payloads }, productsRef.current)?.orders ?? [],
          before: typeof data.nextBefore === "string" ? data.nextBefore : null,
        };
      };

      cloudCustodyCall.current = (body, commit) =>
        exclusive(async (): Promise<CloudCustodyResult> => {
          if (stopped) return { ok: false, reason: "offline" };
          const rejected: CloudOrderRow[] = [];
          const forced = new Set<string>();
          try {
            // A refused mandado is decided by the next round, after reading the orders.
            await pushLocalChanges(rejected, forced, new Set());
          } catch {
            // The custody request below reports the problem.
          }
          if (rejected.length > 0) applyRows(rejected, forced);
          const response = await request("POST", body, CLOUD_CUSTODY_PATH);
          const data = (await response.json().catch(() => null)) as {
            order?: unknown;
            reason?: string;
          } | null;
          const row = data?.order;
          const served = isCloudOrderRow(row) ? adoptRow(row) : null;
          if (served) commit(served, response.ok);
          return {
            ok: response.ok && served !== null,
            reason: data?.reason ?? (response.ok ? undefined : `HTTP_${response.status}`),
          };
        });

      cloudKick.current = () => schedule(CLOUD_PUSH_DELAY_MS);
      void exclusive(round);
      return () => {
        stopped = true;
        cloudKick.current = null;
        recoverCode.current = null;
        cloudCustodyCall.current = null;
        cloudQuoteCall.current = null;
        cloudHistoryCall.current = null;
        if (timer) clearTimeout(timer);
      };
    }; // end of startCloudSync

    const token = readCloudSyncToken();
    if (token) return startCloudSync(token);
    setCloudSync("off");
    // Without ?sync=: sync only with a verified Pi session. The browser demo
    // (preview) has none, and the session opens in the background after the
    // Pi login, so it is probed a few times.
    if (previewModeRef.current) return;
    setCloudSync("connecting");
    let stopSync: (() => void) | null = null;
    let cancelled = false;
    let probeTimer: ReturnType<typeof setTimeout> | null = null;
    let tries = 0;
    const probe = async () => {
      tries += 1;
      let active = false;
      try {
        const response = await fetch("/api/session", {
          headers: sessionAuthHeaders(),
          credentials: "include",
          cache: "no-store",
          signal: AbortSignal.timeout(CLOUD_REQUEST_TIMEOUT_MS),
        });
        active = response.ok;
      } catch {
        active = false;
      }
      if (cancelled) return;
      if (active) {
        stopSync = startCloudSync(null);
        return;
      }
      setCloudSync("offline");
      if (tries < PI_SESSION_PROBE_TRIES) probeTimer = setTimeout(() => void probe(), PI_SESSION_PROBE_MS);
      else exhausted = true;
    };
    let exhausted = false;
    const resume = () => {
      if (!exhausted || cancelled || stopSync) return;
      exhausted = false;
      tries = 0;
      void probe();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") resume();
    };
    window.addEventListener("online", resume);
    document.addEventListener("visibilitychange", onVisible);
    void probe();
    return () => {
      window.removeEventListener("online", resume);
      document.removeEventListener("visibilitychange", onVisible);
      cancelled = true;
      if (probeTimer) clearTimeout(probeTimer);
      stopSync?.();
    };
    // act only touches refs and stable setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, syncAttempt]);

  // Push soon after any local order change.
  useEffect(() => {
    cloudKick.current?.();
  }, [state.orders]);

  // Alerta: back in front (screen on, back from another app): sync now, not in up to 3.5 s.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") cloudKick.current?.();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  // Tag this device's GPS with the rider who took an order here.
  useEffect(() => {
    if (deviceRiderId.current === null) {
      try {
        deviceRiderId.current = window.localStorage.getItem(DEVICE_RIDER_STORAGE_KEY);
      } catch {
        deviceRiderId.current = null;
      }
    }
    const riderId = deviceRiderId.current;
    if (!riderId) {
      setSharedLocationTarget(null);
      return;
    }
    const activeOrder = state.orders.find(
      (order) =>
        order.claimedByRiderId === riderId &&
        order.status !== "delivered" &&
        order.status !== "cancelled",
    );
    setSharedLocationTarget({ riderId, orderId: activeOrder?.id ?? null });
  }, [state.orders, setSharedLocationTarget]);

  function schedule(minDelay = SAVE_DELAY_MS) {
    if (timer.current) clearTimeout(timer.current);
    const wait = Math.max(minDelay, lastWrite.current + MIN_WRITE_GAP_MS - Date.now());
    timer.current = setTimeout(flush, wait);
  }

  async function flush() {
    timer.current = null;
    if (!dirty.current) return;
    if (localPersistenceRef.current) {
      dirty.current = false;
      setSync("saved");
      return;
    }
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
    if (localPersistenceRef.current) return;
    dirty.current = true;
    schedule();
  }

  const value = useMemo<OmnidropContextValue>(() => {
    const cartCount = Object.values(state.cart).reduce((a, b) => a + b, 0);

    /** With cloud sync on, an order the server knows is picked up and delivered through it. */
    const usesServerCustody = (orderId: string) =>
      cloudCustodyCall.current !== null && cloudVersions.current.has(orderId);

    const deliveryPinRequired = (orderId: string) =>
      usesServerCustody(orderId) && cloudCustodyFlags.current.get(orderId)?.deliveryPin === true;

    /** $OMNI credits of a completed delivery (customer, store, rider). */
    const deliveryCredits = (order: Order, at: number): OmniTokenCredit[] => {
      const orderId = order.id;
      const completedOrder: Order = {
        ...order,
        status: "delivered",
        deliveredAt: at,
      };
      const rewards = calculateOmniTokenRewards(completedOrder, at);
      const timestamp = new Date(at).toISOString();
      const credits: OmniTokenCredit[] = [];
      if (rewards.customer > 0) {
        credits.push({
          id: createId("OMNI"),
          roleKey: "customer",
          amount: rewards.customer,
          reason: "Completed order reward",
          timestamp,
          orderId,
        });
      }
      if (rewards.merchant > 0) {
        credits.push({
          id: createId("OMNI"),
          roleKey: `merchant_${order.storeId}`,
          amount: rewards.merchant,
          reason: "On-time delivery reward",
          timestamp,
          orderId,
        });
      }
      if (rewards.rider > 0 && order.riderId) {
        credits.push({
          id: createId("OMNI"),
          roleKey: `rider_${order.riderId}`,
          amount: rewards.rider,
          reason: rewards.riderRecordTime
            ? "Delivery and record-time reward"
            : "Completed delivery reward",
          timestamp,
          orderId,
        });
      }
      return credits;
    };

    /** One server check per order and action at a time (double taps share it). */
    const serverCustody = (
      order: Order,
      action: "pickup" | "deliver",
      credentials: Record<string, unknown>,
      creditsFor: (served: Order) => OmniTokenCredit[],
    ): Promise<CloudCustodyResult> => {
      const key = `${action}:${order.id}`;
      const running = custodyInFlight.current.get(key);
      if (running) return running;
      const call = cloudCustodyCall.current;
      if (!call || !order.riderId) return Promise.resolve({ ok: false, reason: "offline" });
      const task = call(
        { orderId: order.id, action, riderId: order.riderId, ...credentials },
        (served, ok) => {
          const result: Action = {
            type: "custodyResult",
            order: served,
            credits: ok ? creditsFor(served) : [],
          };
          act(result);
          latest.current = reducer(latest.current, result);
        },
      )
        .catch((): CloudCustodyResult => ({ ok: false, reason: "offline" }))
        .finally(() => custodyInFlight.current.delete(key));
      custodyInFlight.current.set(key, task);
      return task;
    };

    /**
     * Records a rider contact on the order. A message with text is also added
     * to the order chat as sent by the rider.
     */
    const recordRiderContact = (
      orderId: string,
      channel: RiderContactChannel,
      note: string | undefined,
    ): OmniActionResult => {
      if (channel !== "message" && channel !== "call") {
        return { ok: false, message: "Invalid contact channel." };
      }
      const order = latest.current.orders.find((item) => item.id === orderId);
      if (!order) {
        return { ok: false, message: "Order not found." };
      }
      if (!isDeliveryAuthorized(order) || !order.riderId) {
        return {
          ok: false,
          message: "Contact is recorded only for a picked-up order with its assigned rider.",
        };
      }
      const detail = (note ?? "").trim().slice(0, ORDER_CHAT_MAX_LENGTH);
      const at = Date.now();
      const action: Action = {
        type: "riderContact",
        orderId,
        channel,
        actor: `rider_${order.riderId}`,
        ...(detail ? { note: detail } : {}),
        at,
        ...(channel === "message" && detail
          ? {
              chatMessage: {
                id: createId("MSG"),
                sender: "rider" as const,
                text: detail,
                timestamp: new Date(at).toISOString(),
              },
            }
          : {}),
      };
      act(action);
      latest.current = reducer(latest.current, action);
      return { ok: true };
    };

    /**
     * Bloque 6B: the cart as orders (one per store), with every check of the
     * checkout, without placing them. Shared by the simulated checkout and the
     * real Pi payment. uniqueIds: ids unique across devices (paid orders).
     */
    const buildCheckout = (
      piRateLocked: number,
      options: CheckoutOptions,
      uniqueIds = false,
    ):
      | { ok: false; message: string }
      | {
          ok: true;
          orders: Order[];
          spent: number;
          freeDeliveryCouponsUsed: number;
          merchantDiscountsUsed: string[];
        } => {
      if (!platformConfigReady) {
        return { ok: false, message: "Platform configuration is still loading." };
      }
      if (!merchantOperations.ready) {
        return { ok: false, message: "Merchant catalog is still loading." };
      }
      if (!Number.isFinite(piRateLocked) || piRateLocked <= 0) {
        return { ok: false, message: "The locked Pi rate is invalid." };
      }
      if (
        options.promoDiscountPi !== undefined &&
        (!Number.isFinite(options.promoDiscountPi) ||
          options.promoDiscountPi < 0)
      ) {
        return { ok: false, message: "The promotion discount is invalid." };
      }

      let address = options.address?.trim() ?? "";
      if (!address) {
        try {
          address =
            window.localStorage
              .getItem(CUSTOMER_ADDRESS_STORAGE_KEY)
              ?.trim() ?? "";
        } catch (error) {
          console.error("Could not read the customer's saved address:", error);
          return {
            ok: false,
            message: "Could not read the saved delivery address.",
          };
        }
      }
      if (!address) address = ACTIVE_CITY.demoAddresses[0];
      const deliveryCoordinates = options.deliveryCoordinates;
      if (!deliveryCoordinates) {
        return { ok: false, message: "Confirm the delivery point on the map." };
      }

      const current = latest.current;
      const byStore = new Map<string, { productId: string; qty: number; price: number }[]>();
      for (const [productId, qty] of Object.entries(options.cart ?? current.cart)) {
        const product = getProduct(productId, merchantOperations.products);
        if (!product || qty <= 0) continue;
        if (!merchantOperations.isProductInStock(productId)) {
          return { ok: false, message: "A product in your cart is currently paused." };
        }
        const lines = byStore.get(product.storeId) ?? [];
        lines.push({ productId, qty, price: product.price });
        byStore.set(product.storeId, lines);
      }
      if (byStore.size === 0) return { ok: false, message: "Your cart is empty." };
      for (const storeId of byStore.keys()) {
        if (!isActorActive(storeId)) {
          return { ok: false, message: "A store in your cart is currently paused." };
        }
        // The store's own saturation pause also blocks new orders.
        if (merchantOperations.isStorePaused(storeId)) {
          return {
            ok: false,
            message: "A store in your cart is temporarily paused and not taking orders.",
          };
        }
      }

      const storeEntries = [...byStore.entries()];
      const selectedPromotion = options.promotionId
        ? merchantOperations.promotions.find(
            (promotion) =>
              promotion.id === options.promotionId &&
              promotion.approval === "approved",
          )
        : undefined;
      if (options.promotionId && !selectedPromotion) {
        return {
          ok: false,
          message: "This promotion is no longer available.",
        };
      }
      if (
        selectedPromotion &&
        !byStore.has(selectedPromotion.storeId)
      ) {
        return {
          ok: false,
          message: "Add an item from the promotion's store before checkout.",
        };
      }
      const productSubtotal = storeEntries.reduce(
        (sum, [, lines]) =>
          sum + lines.reduce((lineSum, line) => lineSum + line.price * line.qty, 0),
        0,
      );
      // A promotion on one product discounts only that product's units.
      const selectedStoreSubtotal = selectedPromotion
        ? round2(
            (byStore.get(selectedPromotion.storeId) ?? [])
              .filter(
                (line) =>
                  !selectedPromotion.targetProductId ||
                  line.productId === selectedPromotion.targetProductId,
              )
              .reduce((sum, line) => sum + line.price * line.qty, 0),
          )
        : 0;
      const requestedPromoDiscount = selectedPromotion
        ? selectedPromotion.kind === "discount"
          ? round2(
              (selectedStoreSubtotal * (selectedPromotion.discountPercent ?? 0)) /
                100,
            )
          : 0
        : round2(options.promoDiscountPi ?? 0);
      if (requestedPromoDiscount > round2(productSubtotal)) {
        return {
          ok: false,
          message: "The promotion discount cannot exceed the product subtotal.",
        };
      }

      const customerBenefits = {
        ...emptyOmniBenefits(),
        ...current.omniBenefits.customer,
      };
      // R3: uniqueIds is set only by checkoutWithPi (real Pi payment). There the
      // $OMNI benefits (free-delivery coupon, merchant commission discount) live
      // only on this device and the server cannot verify them, so they are not
      // applied: the server prices the order with the quote alone.
      const realPayment = uniqueIds;
      const availableDeliveryCoupons =
        realPayment || options.useFreeDeliveryReward === false
          ? 0
          : customerBenefits.freeDeliveryCoupons;
      const explicitFreeDelivery = !realPayment && options.freeDelivery === true;

      const orders: Order[] = [];
      const merchantDiscountsUsed: string[] = [];
      let spent = 0;
      let promoRemaining = requestedPromoDiscount;
      let freeDeliveryCouponsUsed = 0;
      let explicitFreeDeliveryOrders = 0;
      const now = Date.now();
      let nextNumber =
        current.orders.reduce((max, o) => {
          const n = Number(o.id.replace("OD-", ""));
          return Number.isFinite(n) ? Math.max(max, n) : max;
        }, 1000) + 1;

      for (const [index, [storeId, lines]] of storeEntries.entries()) {
        const orderNumber = nextNumber++;
        const subtotal = round2(
          lines.reduce((sum, l) => sum + l.price * l.qty, 0),
        );
        const promotionAppliesToStore =
          selectedPromotion?.storeId === storeId;
        const promoDiscountPi = selectedPromotion
          ? promotionAppliesToStore
            ? requestedPromoDiscount
            : 0
          : index === storeEntries.length - 1
            ? promoRemaining
            : Math.min(
                subtotal,
                round2(
                  (requestedPromoDiscount * subtotal) /
                    Math.max(productSubtotal, 0.01),
                ),
              );
        promoRemaining = round2(promoRemaining - promoDiscountPi);
        const discountedSubtotal = round2(subtotal - promoDiscountPi);
        const pickupStore =
          merchantOperations.getStoreDetails(storeId) ?? getStore(storeId);
        const distanceKm = pickupStore
          ? distanceBetweenKm(pickupStore.coordinates, deliveryCoordinates)
          : DEMO_DISTANCE_KM;
        const riderFeePi = calculateRiderFee(distanceKm, platformConfig);
        const promotionFreeDelivery =
          promotionAppliesToStore &&
          selectedPromotion?.kind === "free_delivery" &&
          discountedSubtotal >= freeDeliveryMinimumPi(riderFeePi, platformConfig.platformCommissionPercent);
        const couponFreeDelivery =
          !explicitFreeDelivery &&
          !promotionFreeDelivery &&
          freeDeliveryCouponsUsed < availableDeliveryCoupons;
        const freeDelivery =
          explicitFreeDelivery || promotionFreeDelivery || couponFreeDelivery;
        if (couponFreeDelivery) freeDeliveryCouponsUsed += 1;
        if (explicitFreeDelivery && !promotionFreeDelivery) {
          explicitFreeDeliveryOrders += 1;
        }
        const total = round2(
          discountedSubtotal + (freeDelivery ? 0 : riderFeePi),
        );
        spent += total;
        const merchantRoleKey = `merchant_${storeId}`;
        const merchantBenefits = {
          ...emptyOmniBenefits(),
          ...current.omniBenefits[merchantRoleKey],
        };
        const hasCommissionDiscount =
          !realPayment && merchantBenefits.merchantCommissionDiscountOrders > 0;
        if (hasCommissionDiscount) merchantDiscountsUsed.push(storeId);
        const commissionPercent = Math.max(
          0,
          platformConfig.platformCommissionPercent -
            (hasCommissionDiscount
              ? MERCHANT_COMMISSION_DISCOUNT_PERCENT
              : 0),
        );
        const platformCommissionPi = round2(
          (discountedSubtotal * commissionPercent) / 100,
        );
        // Free delivery: the customer pays no rider fee, so the platform
        // covers it from its commission (it can go negative = subsidy). This
        // keeps merchant + rider + platform equal to what the customer paid.
        const platformDeliverySubsidyPi = freeDelivery ? riderFeePi : 0;
        const platformSplitPi = round2(
          platformCommissionPi - platformDeliverySubsidyPi,
        );
        const freeDeliveryLabel =
          selectedPromotion?.title ??
          options.promoLabel?.trim() ??
          "$OMNI free-delivery reward";
        const promoLabel = [
          promoDiscountPi > 0
            ? selectedPromotion?.title ??
              options.promoLabel?.trim() ??
              "Promotion"
            : "",
          freeDelivery ? freeDeliveryLabel : "",
        ]
          .filter(Boolean)
          .join(" · ");
        const store = merchantOperations.getStoreDetails(storeId);
        // Bloque 6B: paid orders get ids unique across devices (time-based),
        // since the server creates them and refuses a repeated id.
        const orderId = uniqueIds ? uniqueOrderId(index, now) : `OD-${orderNumber}`;
        const orderPin = createPickupPin();
        orders.push({
          id: orderId,
          storeId,
          customer: userRef.current?.username ? `@${userRef.current.username}` : "You",
          address,
          ...(isValidCustomerPhone(options.customerPhone)
            ? { customerPhone: options.customerPhone.trim() }
            : {}),
          ...(store?.address ? { pickupAddress: store.address } : {}),
          items: encodeItems(lines),
          total,
          status: "new",
          claimed: false,
          pickedUp: false,
          mine: true,
          createdAt: now,
          pickupCoordinates: store?.pickupPoint ?? store?.coordinates,
          deliveryCoordinates,
          distanceKm,
          platformCommissionPercent: commissionPercent,
          pi_rate_locked: piRateLocked,
          pickupPin: orderPin,
          pickupQrToken: createPickupQrToken(orderId),
          deliveryPin: createDeliveryPin(orderPin),
          split_merchant_pi: round2(discountedSubtotal - platformCommissionPi),
          split_rider_pi: riderFeePi,
          split_admin_pi: platformSplitPi,
          ...(promoDiscountPi > 0 ? { promoDiscountPi } : {}),
          ...(promoLabel ? { promoLabel } : {}),
          ...(freeDelivery ? { freeDelivery: true } : {}),
          events: [
            {
              status: "new",
              actor: userRef.current?.username
                ? `@${userRef.current.username}`
                : "customer",
              timestamp: new Date(now).toISOString(),
              ...(platformDeliverySubsidyPi > 0
                ? {
                    note: `Envío gratis: la plataforma cubre la tarifa del Rider π ${formatPi(
                      platformDeliverySubsidyPi,
                    )} con su comisión π ${formatPi(platformCommissionPi)}.`,
                  }
                : {}),
            },
          ],
        });
      }

      if (explicitFreeDelivery) {
        freeDeliveryCouponsUsed = Math.min(
          availableDeliveryCoupons,
          explicitFreeDeliveryOrders,
        );
      }
      spent = round2(spent);
      return { ok: true, orders, spent, freeDeliveryCouponsUsed, merchantDiscountsUsed };
    };

    return {
      role,
      setRole,
      ready,
      sync,
      cloudSync,
      refusedErrandId,
      dismissRefusedErrand: () => setRefusedErrandId(null),
      retryCloudSync: () => {
        if (cloudKick.current) cloudKick.current();
        else setSyncAttempt((attempt) => attempt + 1);
      },
      loadOrderPage: (before) =>
        cloudHistoryCall.current?.(before) ?? Promise.reject(new Error("Cloud sync is off")),
      recoverPickupCode: (id) => recoverCode.current?.(id) ?? Promise.resolve(false),
      cart: state.cart,
      cartCount,
      orders: state.orders,
      supportTickets: state.supportTickets,
      balance: state.balance,
      omni: {
        balances: state.omniBalances,
        events: state.omniEvents,
        redemptions: state.omniRedemptions,
        benefits: state.omniBenefits,
      },
      getOmniBalance: (roleKey) => state.omniBalances[roleKey] ?? 0,
      setQty: (productId, qty) => {
        if (qty > (latest.current.cart[productId] ?? 0)) {
          const product = getProduct(productId, merchantOperations.products);
          if (!product || !isActorActive(product.storeId) || merchantOperations.isStorePaused(product.storeId)) return;
        }
        act({ type: "setQty", productId, qty });
      },
      clearCart: () => act({ type: "clearCart" }),
      topUp: () => act({ type: "topUp" }),
      checkout: (piRateLocked, options = {}) => {
        if (mainnetExploring) return { ok: false, message: "mainnet_blocked" };
        const built = buildCheckout(piRateLocked, options);
        if (!built.ok) return built;
        const { orders, spent, freeDeliveryCouponsUsed, merchantDiscountsUsed } = built;
        const current = latest.current;
        if (spent > current.balance) {
          return {
            ok: false,
            message: `You need ${(spent - current.balance).toFixed(2)} more Test-Pi to check out.`,
          };
        }

        act({
          type: "placeOrders",
          orders,
          spent,
          freeDeliveryCouponsUsed,
          merchantDiscountsUsed,
        });
        // Each order goes up with the server quote; the server re-checks it.
        if (options.quoteId) {
          for (const order of orders) orderQuotes.current.set(order.id, options.quoteId);
        }
        return { ok: true };
      },
      checkoutWithPi: async (piRateLocked, options) => {
        // OmniDrop for Android has no Pi SDK: nothing is reserved for a payment that cannot start.
        if (mainnetExploring || isNativeApp()) return { ok: false, reason: "payments_disabled" };
        const built = buildCheckout(piRateLocked, options, true);
        if (!built.ok) return { ok: false, reason: "checkout_invalid", message: built.message };
        const { orders, spent, freeDeliveryCouponsUsed, merchantDiscountsUsed } = built;
        const amountPi = round2(spent);
        if (amountPi <= 0) return { ok: false, reason: "amount_invalid" };
        const orderIds = orders.map((order) => order.id);
        // The server prices these orders again and the payment amount must match.
        const outcome = await startPiPayment(
          {
            amount: amountPi,
            memo: paymentMemo(orderIds),
            metadata: { app: "omnidrop", quoteId: options.quoteId, orderIds },
          },
          {
            quoteId: options.quoteId,
            orders: orders.map((order) => ({ order: sharedOrderFields(order), secrets: custodySecrets(order) })),
          },
        );
        if (outcome.status === "cancelled") {
          return { ok: false, cancelled: true, reason: outcome.reason ?? "cancelled" };
        }
        if (outcome.status === "error") return { ok: false, reason: outcome.reason, stage: outcome.stage };
        if (outcome.status === "verification_pending") {
          return {
            ok: false,
            reason: outcome.status,
            paymentId: outcome.paymentId,
            txid: outcome.txid,
            message: `Pago recibido. Estamos verificando tu pedido (Operación: ${outcome.paymentId}). No vuelvas a pagar.`,
          };
        }
        // Paid: the server created the orders. This device adds its copies (with
        // the custody codes it made) and never touches the simulated balance.
        const payment: OrderPayment = { paymentId: outcome.paymentId, txid: outcome.txid, amountPi };
        const note = `Pagado con Pi Testnet · pago ${outcome.paymentId}`;
        const paidOrders = orders.map((order) => ({
          ...order,
          payment,
          events: (order.events ?? []).map((event, index) =>
            index === 0 ? { ...event, note: event.note ? `${event.note} · ${note}` : note } : event,
          ),
        }));
        act({
          type: "placeOrders",
          orders: paidOrders,
          spent: 0,
          freeDeliveryCouponsUsed,
          merchantDiscountsUsed,
          keepCart: options.cart !== undefined,
        });
        // The cloud sync then adopts the server's copy of each order.
        for (const order of paidOrders) orderQuotes.current.set(order.id, options.quoteId);
        return { ok: true, orderIds };
      },
      realPiPayments: isTestnetEnv() && !previewMode,
      mainnetExploring,
      acceptOrder: (orderId, prepTimeMinutes) => {
        const order = latest.current.orders.find((item) => item.id === orderId);
        // Synced order created on another device: the server never shares the
        // customer's pickup code, so this store device issues its own on
        // accept and sends it to the server apart (Bloque 2).
        const issueCode =
          order !== undefined &&
          order.status === "new" &&
          order.isCourier !== true &&
          !order.pickupPin &&
          !order.pickupQrToken;
        if (issueCode) pendingPickupCodes.current.add(orderId);
        act({
          type: "accept",
          orderId,
          actor: "merchant",
          at: Date.now(),
          prepTimeMinutes: isPrepTimeOption(prepTimeMinutes)
            ? prepTimeMinutes
            : DEFAULT_PREP_TIME_MINUTES,
          ...(issueCode
            ? { pickupCode: { pin: createPickupPin(), qrToken: createPickupQrToken(orderId) } }
            : {}),
        });
      },
      addPrepDelay: (orderId, actor) => {
        const order = latest.current.orders.find((item) => item.id === orderId);
        if (!order) return { ok: false, message: "Order not found." };
        if (order.status !== "preparing") {
          return { ok: false, message: "A delay can only be reported while preparing." };
        }
        if ((order.prepDelayMinutes ?? 0) + PREP_DELAY_STEP_MINUTES > MAX_PREP_DELAY_MINUTES) {
          return {
            ok: false,
            message: `The kitchen delay is limited to ${MAX_PREP_DELAY_MINUTES} minutes.`,
          };
        }
        const action: Action = {
          type: "prepDelay",
          orderId,
          actor: actor.trim() || "merchant",
          at: Date.now(),
        };
        act(action);
        latest.current = reducer(latest.current, action);
        return { ok: true };
      },
      markReady: (orderId) =>
        act({
          type: "setStatus",
          orderId,
          status: "ready",
          actor: "merchant",
          at: Date.now(),
        }),
      claimOrder: (orderId, requestedRiderId) => {
        const riderId =
          requestedRiderId ??
          DEMO_RIDERS.find((rider) => isActorActive(rider.id))?.id;
        if (
          !riderId ||
          !DEMO_RIDERS.some((rider) => rider.id === riderId) ||
          !isActorActive(riderId)
        ) {
          return false;
        }
        const orderIsAvailable = latest.current.orders.some(
          (order) =>
            order.id === orderId &&
            CLAIMABLE_STATUSES.includes(order.status) &&
            !order.claimed,
        );
        if (!orderIsAvailable) return false;
        // This device now delivers as this rider: its shared GPS uses this id.
        deviceRiderId.current = riderId;
        try {
          window.localStorage.setItem(DEVICE_RIDER_STORAGE_KEY, riderId);
        } catch {
          // Without storage the id still applies for this session.
        }
        act({ type: "claim", orderId, riderId, at: Date.now() });
        return true;
      },
      deliveryPinRequired,
      requestQuote: async ({ address, deliveryCoordinates, promotionId, cart }) => {
        const call = cloudQuoteCall.current;
        if (!call) return { status: "unavailable" };
        const items = Object.entries(cart ?? latest.current.cart)
          .filter(([, qty]) => qty > 0)
          .map(([productId, qty]) => ({ productId, qty }));
        try {
          const response = await call({
            mode: "delivery",
            items,
            address,
            deliveryCoordinates,
            cityId: ACTIVE_CITY.id,
            ...(promotionId ? { promotionId } : {}),
          });
          return await readQuoteResponse(response);
        } catch {
          return { status: "unavailable" };
        }
      },
      requestCourierQuote: async (points) => {
        const call = cloudQuoteCall.current;
        if (!call) return { status: "unavailable" };
        try {
          return await readQuoteResponse(
            await call({ mode: "courier", ...points, cityId: ACTIVE_CITY.id }),
          );
        } catch {
          return { status: "unavailable" };
        }
      },
      confirmPickup: async (orderId, credentials = {}) => {
        const order = latest.current.orders.find((item) => item.id === orderId);
        if (!order || !order.riderId || !isActorActive(order.riderId)) return false;
        if (usesServerCustody(orderId)) {
          if (order.status !== "ready" || !order.claimed || order.pickedUp) return false;
          const pin = credentials.pin?.trim() ?? "";
          const qrToken = credentials.qrToken?.trim() ?? "";
          if (!pin && !qrToken) return false;
          const result = await serverCustody(
            order,
            "pickup",
            { ...(pin ? { pin } : {}), ...(qrToken ? { qrToken } : {}) },
            () => [],
          );
          return result.ok;
        }
        if (!isPickupAuthorized(order, credentials)) {
          return false;
        }
        const action: Action = {
          type: "pickup",
          orderId,
          actor: `rider_${order.riderId}`,
          at: Date.now(),
          pin: credentials.pin,
          qrToken: credentials.qrToken,
        };
        act(action);
        // Keep the ref in step so a repeated call before re-render is rejected.
        latest.current = reducer(latest.current, action);
        return true;
      },
      markDelivered: async (orderId, performanceBonusPi, credentials = {}) => {
        if (!Number.isFinite(performanceBonusPi) || performanceBonusPi < 0) {
          return { ok: false, message: "Invalid performance bonus." };
        }
        const order = latest.current.orders.find((item) => item.id === orderId);
        if (!order) {
          return { ok: false, message: "Order not found." };
        }
        if (order.status === "delivered") {
          return { ok: false, message: "This order was already delivered." };
        }
        if (!isDeliveryAuthorized(order)) {
          return {
            ok: false,
            message:
              "Only a picked-up order with its assigned rider can be delivered.",
          };
        }
        const pin = credentials.pin?.trim() ?? "";
        if (usesServerCustody(orderId)) {
          if ((order.deliveryPin !== undefined || deliveryPinRequired(orderId)) && !pin) {
            return { ok: false, message: "The customer's delivery PIN is required." };
          }
          const result = await serverCustody(
            order,
            "deliver",
            { performanceBonusPi: Math.max(0, round2(performanceBonusPi)), ...(pin ? { pin } : {}) },
            (served) => deliveryCredits(served, served.deliveredAt ?? Date.now()),
          );
          if (result.ok) return { ok: true };
          return {
            ok: false,
            message:
              result.reason === "invalid_credentials"
                ? "The delivery PIN does not match."
                : result.reason === "offline"
                  ? "Could not reach the sync server. Try again."
                  : `The server did not accept the delivery (${result.reason ?? "error"}).`,
          };
        }
        if (order.deliveryPin !== undefined && !pin) {
          return { ok: false, message: "The customer's delivery PIN is required." };
        }
        if (!isDeliveryPinValid(order, pin)) {
          return { ok: false, message: "The delivery PIN does not match." };
        }
        const at = Date.now();
        const credits = deliveryCredits(order, at);
        const action: Action = {
          type: "deliver",
          orderId,
          at,
          performanceBonusPi,
          credits,
          ...(pin ? { pin } : {}),
        };
        act(action);
        // Keep the ref in step so a repeated call before re-render is rejected
        // and $OMNI is credited only once.
        latest.current = reducer(latest.current, action);
        return { ok: true };
      },
      cancelOrder: (orderId, reason, actor, onlyIfNew = false) => {
        const normalizedReason = reason.trim();
        const normalizedActor = actor.trim();
        const order = latest.current.orders.find((item) => item.id === orderId);
        if (!order) {
          return { ok: false, message: "Order not found." };
        }
        if (order.status === "cancelled") {
          return { ok: false, message: "This order was already cancelled." };
        }
        if (order.status === "delivered") {
          return { ok: false, message: "This order can no longer be cancelled." };
        }
        if (order.pickedUp === true) {
          return {
            ok: false,
            message:
              "This order was already picked up and cannot be cancelled. Report an incident instead.",
          };
        }
        if (onlyIfNew && order.status !== "new") {
          return {
            ok: false,
            message: "Customers can only cancel orders that are still new.",
          };
        }
        if (!normalizedReason || !normalizedActor) {
          return {
            ok: false,
            message: "A cancellation reason and actor are required.",
          };
        }
        const action: Action = {
          type: "cancel",
          orderId,
          reason: normalizedReason,
          actor: normalizedActor,
          at: Date.now(),
          onlyIfNew,
        };
        const next = reducer(latest.current, action);
        if (next === latest.current) {
          return { ok: false, message: "This order can no longer be cancelled." };
        }
        act(action);
        // Keep the ref in step so a repeated call before re-render returns
        // ok: false and the refund is not applied twice.
        latest.current = next;
        return { ok: true };
      },
      createSupportTicket: (input) => {
        const category = input.category.trim();
        const issue = input.issue.trim();
        const details = input.details.trim();
        if (
          (input.source !== "customer" &&
            input.source !== "merchant" &&
            input.source !== "rider") ||
          !category ||
          category.length > 80 ||
          !issue ||
          issue.length > 120 ||
          !details ||
          details.length > 500
        ) {
          return {
            ok: false,
            message: "A valid category, issue, and detail are required.",
          };
        }
        if (
          input.storeId &&
          !getStore(input.storeId)
        ) {
          return { ok: false, message: "Select a valid store for this ticket." };
        }
        if (
          input.orderId &&
          !latest.current.orders.some((order) => order.id === input.orderId)
        ) {
          return { ok: false, message: "Select a valid order for this ticket." };
        }
        const ticket: SupportTicket = {
          id: createId("TICKET"),
          source: input.source,
          category,
          issue,
          details,
          createdAt: Date.now(),
          ...(input.orderId ? { orderId: input.orderId } : {}),
          ...(input.storeId ? { storeId: input.storeId } : {}),
          ...(input.riderId?.trim() ? { riderId: input.riderId.trim() } : {}),
          ...(input.priority === "urgent" ? { priority: "urgent" as const } : {}),
          ...(input.appeal === true ? { appeal: true } : {}),
        };
        act({ type: "createSupportTicket", ticket });
        return { ok: true, ticketId: ticket.id };
      },
      resolveSupportTicket: (ticketId) => {
        const ticket = latest.current.supportTickets.find(
          (item) => item.id === ticketId,
        );
        if (!ticket) {
          return { ok: false, message: "Support ticket not found." };
        }
        if (ticket.resolvedAt !== undefined) {
          return { ok: false, message: "Support ticket is already resolved." };
        }
        act({
          type: "resolveSupportTicket",
          ticketId,
          resolvedAt: Date.now(),
        });
        return { ok: true };
      },
      reviewSupportTicket: (ticketId) => {
        const ticket = latest.current.supportTickets.find((item) => item.id === ticketId);
        if (!ticket) return { ok: false, message: "Support ticket not found." };
        if (ticket.resolvedAt !== undefined) {
          return { ok: false, message: "Support ticket is already resolved." };
        }
        if (ticket.reviewStartedAt !== undefined) return { ok: true };
        act({ type: "reviewSupportTicket", ticketId, at: Date.now() });
        return { ok: true };
      },
      replySupportTicket: (ticketId, author, text) => {
        const ticket = latest.current.supportTickets.find((item) => item.id === ticketId);
        const normalizedText = text.trim();
        const normalizedAuthor = author.trim();
        if (!ticket) return { ok: false, message: "Support ticket not found." };
        if (ticket.resolvedAt !== undefined) {
          return { ok: false, message: "Support ticket is already resolved." };
        }
        if (
          !normalizedText ||
          normalizedText.length > SUPPORT_REPLY_MAX_LENGTH ||
          !normalizedAuthor ||
          normalizedAuthor.length > 60
        ) {
          return { ok: false, message: "A reply text and author are required." };
        }
        act({
          type: "replySupportTicket",
          ticketId,
          reply: {
            id: createId("REPLY"),
            author: normalizedAuthor,
            text: normalizedText,
            at: Date.now(),
          },
        });
        return { ok: true };
      },
      releaseOrder: (orderId, riderId, reason, merchantDelayed = false) => {
        const normalizedActor = `rider_${riderId.trim()}`;
        const normalizedReason = reason.trim();
        if (latest.current.orders.some((item) => item.id === orderId && item.pickedUp)) {
          return {
            ok: false,
            message:
              "This order was already picked up and cannot be released. Report an incident or request a handover.",
          };
        }
        const order = latest.current.orders.find(
          (item) =>
            item.id === orderId &&
            CLAIMABLE_STATUSES.includes(item.status) &&
            item.claimed &&
            !item.pickedUp &&
            (item.riderId === riderId ||
              (!item.riderId && riderId === DEMO_RIDERS[0].id)),
        );
        if (!order) {
          return {
            ok: false,
            message: "This order is no longer assigned to this rider.",
          };
        }
        if (!normalizedReason || !riderId.trim()) {
          return {
            ok: false,
            message: "A rider and a reassignment reason are required.",
          };
        }
        act({
          type: "release",
          orderId,
          riderId: riderId.trim(),
          actor: normalizedActor,
          note: normalizedReason,
          merchantDelayed,
          at: Date.now(),
        });
        return { ok: true };
      },
      penalizeRider: (riderId, amount, reason) => {
        const normalizedRiderId = riderId.trim();
        const normalizedReason = reason.trim();
        if (!DEMO_RIDERS.some((rider) => rider.id === normalizedRiderId)) {
          return { ok: false, message: "Select a valid rider." };
        }
        if (!Number.isFinite(amount) || amount <= 0 || !normalizedReason) {
          return {
            ok: false,
            message: "A positive token penalty and reason are required.",
          };
        }
        const roleKey = `rider_${normalizedRiderId}`;
        const amountDeducted = Math.min(
          latest.current.omniBalances[roleKey] ?? 0,
          amount,
        );
        act({
          type: "riderPenalty",
          roleKey,
          amount,
          reason: normalizedReason,
          timestamp: new Date().toISOString(),
        });
        return { ok: true, amountDeducted };
      },
      adjustMerchantOmni: (storeId, delta, reason) => {
        const normalizedReason = reason.trim();
        if (!getStore(storeId)) {
          return { ok: false, message: "Select a valid store." };
        }
        if (!Number.isInteger(delta) || delta === 0 || !normalizedReason) {
          return { ok: false, message: "A whole, non-zero $OMNI amount and a reason are required." };
        }
        const roleKey = `merchant_${storeId}`;
        const balance = latest.current.omniBalances[roleKey] ?? 0;
        if (balance + delta < 0) {
          return { ok: false, message: "Insufficient $OMNI balance." };
        }
        const action: Action = {
          type: "adjustOmni",
          roleKey,
          delta,
          reason: normalizedReason,
          timestamp: new Date().toISOString(),
        };
        act(action);
        // Keep the ref in step so a second call before re-render sees the new balance.
        latest.current = reducer(latest.current, action);
        return { ok: true };
      },
      reportRiderAtStore: (orderId) => {
        const order = latest.current.orders.find((item) => item.id === orderId);
        if (!order || getTrackingStage(order) !== 1 || isRiderAtStore(order)) return;
        const action: Action = { type: "riderAtStore", orderId, at: Date.now() };
        act(action);
        // In step at once: a second reading before the next render adds nothing.
        latest.current = reducer(latest.current, action);
      },
      logRiderContactAttempt: (orderId, channel, note) =>
        recordRiderContact(orderId, channel, note),
      sendOrderChatMessage: (orderId, sender, text) => {
        const body = text.trim();
        if (!body) return { ok: false, message: "Write a message first." };
        if (body.length > ORDER_CHAT_MAX_LENGTH) {
          return {
            ok: false,
            message: `Messages are limited to ${ORDER_CHAT_MAX_LENGTH} characters.`,
          };
        }
        if (sender === "rider") return recordRiderContact(orderId, "message", body);
        if (sender !== "customer") return { ok: false, message: "Invalid sender." };
        const order = latest.current.orders.find((item) => item.id === orderId);
        if (!order) return { ok: false, message: "Order not found." };
        if (!order.mine) {
          return { ok: false, message: "Only the customer of this order can reply." };
        }
        if (!isOrderChatOpen(order)) {
          return { ok: false, message: "The chat is open only while the order is on the way." };
        }
        const action: Action = {
          type: "customerChat",
          orderId,
          message: {
            id: createId("MSG"),
            sender: "customer",
            text: body,
            timestamp: new Date().toISOString(),
          },
        };
        act(action);
        latest.current = reducer(latest.current, action);
        return { ok: true };
      },
      createCourierOrder: (input) => {
        if (mainnetExploring) return { ok: false, message: "mainnet_blocked" };
        if (!platformConfigReady) {
          return { ok: false, message: "Platform configuration is still loading." };
        }
        const pickupAddress = input.pickupAddress.trim();
        const dropoffAddress = input.dropoffAddress.trim();
        const description = input.description.trim();
        if (!pickupAddress || !dropoffAddress || !description) {
          return {
            ok: false,
            message: "Pickup, dropoff, and description are required.",
          };
        }
        const current = latest.current;
        const feePi = round2(input.feePi);
        if (!Number.isFinite(feePi) || feePi <= 0) {
          return { ok: false, message: "The courier fee is invalid." };
        }
        // R5: with real payments the server charges the fee, so the coupon stays (like the cart, R3).
        const freeDeliveryCouponUsed =
          !(isTestnetEnv() && !previewModeRef.current) &&
          (current.omniBenefits.customer?.freeDeliveryCoupons ?? 0) > 0;
        const total = freeDeliveryCouponUsed ? 0 : feePi;
        if (total > current.balance) {
          return {
            ok: false,
            message: `You need ${(total - current.balance).toFixed(2)} more Test-Pi to create this courier order.`,
          };
        }
        const now = Date.now();
        // Unique across accounts: the server refuses a repeated id.
        const orderId = createErrandId(now);
        const actor = userRef.current?.username
          ? `@${userRef.current.username}`
          : "customer";
        const orderPin = createPickupPin();
        const order: Order = {
          id: orderId,
          storeId: "courier-express",
          customer: userRef.current?.username
            ? `@${userRef.current.username}`
            : "You",
          address: dropoffAddress,
          ...(isValidCustomerPhone(input.customerPhone)
            ? { customerPhone: input.customerPhone.trim() }
            : {}),
          pickupAddress,
          description,
          items: "",
          total,
          status: "ready",
          claimed: false,
          mine: true,
          createdAt: now,
          isCourier: true,
          distanceKm: distanceBetweenKm(input.pickupCoordinates, input.deliveryCoordinates),
          pickupCoordinates: input.pickupCoordinates,
          deliveryCoordinates: input.deliveryCoordinates,
          pi_rate_locked: platformConfig.piExchangeRate,
          pickupPin: orderPin,
          pickupQrToken: createPickupQrToken(orderId),
          deliveryPin: createDeliveryPin(orderPin),
          riderFeePi: feePi,
          split_merchant_pi: 0,
          split_rider_pi: feePi,
          split_admin_pi: 0,
          ...(freeDeliveryCouponUsed
            ? {
                freeDelivery: true,
                promoDiscountPi: 0,
                promoLabel: "$OMNI free-delivery reward",
              }
            : {}),
          events: [
            {
              status: "new",
              actor,
              timestamp: new Date(now).toISOString(),
            },
            {
              status: "ready",
              actor: "system",
              timestamp: new Date(now).toISOString(),
            },
          ],
        };
        act({
          type: "createCourier",
          order,
          spent: total,
          freeDeliveryCouponUsed,
        });
        // Sent with the server quote; the server re-checks it (Bloque 5).
        if (input.quoteId) orderQuotes.current.set(orderId, input.quoteId);
        setRefusedErrandId(null);
        return { ok: true, orderId };
      },
      redeemOmniTokens: ({ roleKey, amount, rewardType, label }) => {
        const normalizedRoleKey = roleKey.trim();
        const normalizedLabel = label.trim();
        const validMerchant =
          normalizedRoleKey.startsWith("merchant_") && getStore(normalizedRoleKey.slice("merchant_".length)) !== undefined;
        const validRider = DEMO_RIDERS.some(
          (rider) => normalizedRoleKey === `rider_${rider.id}`,
        );
        const benefit: keyof OmniBenefits | null =
          normalizedRoleKey === "customer" && rewardType === "free_delivery"
            ? "freeDeliveryCoupons"
            : validMerchant && rewardType === "commission_discount"
              ? "merchantCommissionDiscountOrders"
              : validMerchant && rewardType === "store_feature"
                ? "storeFeaturedUntil"
              : validRider && rewardType === "priority_pass"
                ? "riderPriorityPasses"
                : null;
        if (!benefit) {
          return {
            ok: false,
            message: "The reward type does not match the selected role.",
          };
        }
        if (!Number.isInteger(amount) || amount <= 0 || !normalizedLabel) {
          return {
            ok: false,
            message: "A positive whole-token amount and label are required.",
          };
        }
        const current = latest.current;
        const available = current.omniBalances[normalizedRoleKey] ?? 0;
        if (available < amount) {
          return { ok: false, message: "Insufficient $OMNI balance." };
        }
        const timestamp = new Date().toISOString();
        act({
          type: "redeem",
          benefit,
          redemption: {
            id: createId("OMNI-REDEEM"),
            roleKey: normalizedRoleKey,
            amount,
            rewardType,
            label: normalizedLabel,
            timestamp,
          },
        });
        return { ok: true };
      },
      resetPreviewDemo: (options = {}) => {
        if (!previewModeRef.current) return;
        // Ledger movements already applied stay applied, so a reset never replays them.
        const resetState: DomainState = {
          ...initialState(options.withSamples === true),
          appliedLedger: latest.current.appliedLedger ?? [],
        };
        const serialized = JSON.stringify(serialize(resetState));
        if (timer.current) clearTimeout(timer.current);
        dirty.current = false;
        latest.current = resetState;
        previewStorageBlocked.current = false;
        lastPreviewSerialized.current = serialized;
        dispatch({ type: "hydrate", state: resetState });
        setReady(true);
        // The rider also goes back to "Sin turno" (no shift, pause or schedule).
        resetDemoShiftState();
        try {
          window.localStorage.setItem(PREVIEW_STORAGE_KEY, serialized);
          setSync("saved");
        } catch (error) {
          console.error("Could not reset preview Omnidrop data:", error);
          lastPreviewSerialized.current = null;
          setSync("offline");
        }
      },
    };
    // act/schedule/flush only touch refs and stable setters, so they are safe to omit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    state,
    role,
    ready,
    sync,
    cloudSync,
    refusedErrandId,
    platformConfig,
    platformConfigReady,
    isActorActive,
    merchantOperations.getStoreDetails,
    merchantOperations.isProductInStock,
    merchantOperations.isStorePaused,
    merchantOperations.products,
    merchantOperations.ready,
    resetDemoShiftState,
    previewMode,
  ]);

  return <OmnidropContext.Provider value={value}>{children}</OmnidropContext.Provider>;
}

export function useOmnidrop() {
  const context = useContext(OmnidropContext);
  if (!context) throw new Error("useOmnidrop must be used within an OmnidropProvider");
  return context;
}
