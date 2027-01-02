"use client";

import dynamic from "next/dynamic";
import React, { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  AlarmClock,
  BadgeCheck,
  Bell,
  BellOff,
  Camera,
  Check,
  ChefHat,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  CircleHelp,
  Clock3,
  Globe,
  LayoutDashboard,
  MapPin,
  Megaphone,
  PackageCheck,
  PackageX,
  Plus,
  QrCode,
  Save,
  Star,
  Store,
  TrendingUp,
  Truck,
  Trophy,
  Users,
  Wallet,
  Trash2,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { DeliveryEstimateNotice } from "@/components/omnidrop/order-card";
import { ReportProblem, useSupportReports } from "@/components/omnidrop/report-problem";
import { SupportTicketList } from "@/components/omnidrop/support-ticket-list";
import { OrderSettlement } from "@/components/omnidrop/order-settlement";
import { Price } from "@/components/omnidrop/price";
import { LanguageSelector } from "@/components/omnidrop/language-selector";
import { NavigationPrompts } from "@/components/omnidrop/navigation-prompts";
import { OmniBackButton } from "@/components/omnidrop/omni-back-button";
import { StatusBadge } from "@/components/omnidrop/status-badge";
import {
  AD_SLOTS,
  PLACEMENT_DAYS,
  PLACEMENT_DISCOUNT_OPTIONS,
  PLACEMENT_OFFER_PROMOTION_PREFIX,
  getOfferAdDiscount,
  getPlacementTotal,
  placementWeekOptions,
  useMerchantOperations,
  usePhotoUpload,
  type AdSlotId,
  type MerchantPromotionKind,
  type PlacementDays,
} from "@/contexts/merchant-operations-context";
import { useOmniNavigation, usePageScroll } from "@/contexts/omnidrop-navigation-context";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { OwnStoreForm, OwnStoreNotice, useOwnStore } from "./own-store";
import { StoreHoursEditor, StoreHoursPanel } from "./store-hours";
import { FoodPhoto } from "@/components/omnidrop/store-menu";
import { getProductPhoto, getStoreTheme } from "@/lib/omnidrop/category-theme";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import { useRiderOperations } from "@/contexts/rider-operations-context";
import { useSubAccounts } from "@/contexts/subaccount-context";
import { useOperatorAccess } from "@/components/omnidrop/preview-access-screen";
import { storeTagline } from "@/lib/omnidrop/saved-notes";
import { useTranslation } from "@/lib/i18n";
import { formatLocale } from "@/lib/i18n/languages";
import {
  CLAIMABLE_STATUSES,
  DEFAULT_PREP_TIME_MINUTES,
  MAX_PREP_DELAY_MINUTES,
  PREP_DELAY_STEP_MINUTES,
  PREP_TIME_OPTIONS,
  STORES,
  decodeItems,
  getOnTimeDeadline,
  getPrepEstimate,
  type Coordinates,
  type Order,
  type Product,
  type Store as StoreModel,
} from "@/lib/omnidrop/data";
import { calculateOrderFinancials } from "@/lib/omnidrop/financials";
import { isOwnStoreId } from "@/lib/omnidrop/own-stores";
import { shrinkPhoto } from "@/lib/omnidrop/photo";
import { PeriodAnalyticsPanel, buildPeriodAnalytics } from "@/components/omnidrop/control-tower-view";
import { useOmnidrop } from "@/lib/omnidrop/store";
import { usePhoneAlarm } from "@/lib/omnidrop/native-alerts";
import { NotListeningNotice } from "@/components/omnidrop/alert-setup";
import { playHornAlert, showSystemNotice, useAlertSound, useNewItemAlert } from "@/lib/omnidrop/sound";
import { isMainnetBlocked } from "@/lib/system-config";

type MerchantTab = "orders" | "menu" | "promos" | "dashboard" | "store";

/** Small: every customer downloads the photos of the whole menu. */
const PRODUCT_PHOTO_SIDE = 480;
const PRODUCT_PHOTO_MAX_CHARS = 80_000;

const MERCHANT_TABS: {
  id: MerchantTab;
  labelKey: string;
  Icon: typeof Bell;
}[] = [
  { id: "orders", labelKey: "merchant.tabs.orders", Icon: Bell },
  { id: "menu", labelKey: "merchant.tabs.menu", Icon: ChefHat },
  { id: "promos", labelKey: "merchant.tabs.promos", Icon: Megaphone },
  { id: "dashboard", labelKey: "merchant.tabs.dashboard", Icon: LayoutDashboard },
  { id: "store", labelKey: "merchant.tabs.store", Icon: Store },
];

const LocationPicker = dynamic(
  () => import("@/components/omnidrop/location-picker").then((module) => module.LocationPicker),
  { ssr: false },
);

/** NAV-4: pages over a section. "orders/detail" is the only one of the counter. */
type MerchantPage = "orders/detail" | "menu/new" | "store/hours" | "store/team" | "store/account" | "help";
const MERCHANT_PAGES: readonly MerchantPage[] = [
  "orders/detail",
  "menu/new",
  "store/hours",
  "store/team",
  "store/account",
  "help",
];

/** Over a page, which stays the same: a confirmation, the language list and the map. */
const MERCHANT_OVERLAYS: readonly string[] = ["menu/remove", "store/account/language", "store/map"];

/** Title of a section or page, with the back button when there is a way back. */
function SectionHeader({ title, description }: { title: ReactNode; description?: string }) {
  return (
    <div className="flex items-center gap-3">
      <OmniBackButton />
      <div className="min-w-0">
        <h2 className="break-words text-xl font-bold">{title}</h2>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
    </div>
  );
}

/** Store help categories (keys of the texts); each becomes a ticket in /admin. */
const MERCHANT_HELP_CATEGORIES = [
  { category: "merchant.orderNumber", issue: "merchant.helpIssues.order" },
  { category: "nav.rider", issue: "merchant.helpIssues.rider" },
  { category: "rider.menuCards.payments", issue: "merchant.helpIssues.payments" },
  { category: "merchant.helpIssues.appName", issue: "merchant.helpIssues.app" },
] as const;

const INTERMEDIATE_DELIVERIES = 10;
const ADVANCED_DELIVERIES = 50;

function orderProductName(
  product: Product,
  t: (key: string) => string,
): string {
  return product.id.startsWith("custom-")
    ? product.name
    : t(`customer.catalog.products.${product.id}.name`);
}

function MerchantOrderCard({
  order,
  products,
  store,
  onAccept,
  onMarkReady,
  onAddDelay,
  onCancel,
  onOpen,
  counterMode,
}: {
  order: Order;
  products: Product[];
  store: StoreModel;
  onAccept: (prepTimeMinutes: number) => void;
  onMarkReady: () => void;
  /** Reports a +10 min kitchen delay; returns an error text or null. */
  onAddDelay: () => string | null;
  onCancel: (reason: string) => string | null;
  /** Opens the order on its own page; absent when it is already there. */
  onOpen?: () => void;
  counterMode: boolean;
}) {
  const { t, locale } = useTranslation();
  const prepTimeLabel = (minutes: number) => minutes === 2
    ? t("merchant.immediate", { minutes })
    : `${minutes} ${t("rider.minuteUnit")}`;
  const [cancelReason, setCancelReason] = useState("");
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [prepChoice, setPrepChoice] = useState<number>(DEFAULT_PREP_TIME_MINUTES);
  const [delayError, setDelayError] = useState<string | null>(null);
  const prepEstimate = getPrepEstimate(order);
  // What riders reported about this order: store closed or delayed (Help
  // Center ticket or store-problem incident) and a release before pickup.
  const { supportTickets, recoverPickupCode } = useOmnidrop();
  const [recovering, setRecovering] = useState(false);
  const [recoveryFailed, setRecoveryFailed] = useState(false);
  const { incidents } = useRiderOperations();
  const storeReports = [
    ...incidents
      .filter((incident) => incident.type === "store_problem" && incident.orderId === order.id)
      .map((incident) => incident.createdAt),
    ...supportTickets
      .filter(
        (ticket) =>
          ticket.orderId === order.id &&
          ticket.source === "rider" &&
          ticket.category === "nav.merchant",
      )
      .map((ticket) => ticket.createdAt),
  ].sort((a, b) => b - a);
  const releasedByRider =
    order.status === "ready" &&
    !order.claimed &&
    (order.previousRiderAssignments?.length ?? 0) > 0;
  const delayAtLimit =
    (order.prepDelayMinutes ?? 0) + PREP_DELAY_STEP_MINUTES > MAX_PREP_DELAY_MINUTES;
  const formatClock = (at: number) =>
    new Date(at).toLocaleTimeString(formatLocale(locale), {
      hour: "2-digit",
      minute: "2-digit",
    });
  const lines = decodeItems(order.items, products);
  const isReady = order.status === "ready";
  const pickupPin = order.pickupPin;
  const pickupQrToken = order.pickupQrToken;

  return (
    <article
      className={`flex flex-col gap-3 rounded-2xl border border-l-4 border-border bg-card p-4 shadow-sm ${
        // Status edge: new (gold), preparing (violet), ready (green), others neutral.
        order.status === "new"
          ? "border-l-pi-gold-400"
          : order.status === "preparing"
            ? "border-l-pi-violet-700"
            : order.status === "ready"
              ? "border-l-cat-greengrocer-ink"
              : "border-l-border"
      }`}
    >
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {t("merchant.orderNumber")}
          </p>
          <h4 className="mt-1 break-all font-mono text-2xl font-black tracking-tight">
            {onOpen ? (
              <button
                type="button"
                onClick={onOpen}
                className="flex min-h-11 items-center gap-1 text-start focus-visible:outline-2 focus-visible:outline-pi-violet-700"
              >
                #{order.id}
                <ChevronRight className="size-5 shrink-0 text-pi-violet-700 rtl:-scale-x-100" aria-hidden="true" />
              </button>
            ) : (
              `#${order.id}`
            )}
          </h4>
          <p className="mt-1 truncate text-sm text-muted-foreground">{store.name}</p>
        </div>
        <StatusBadge status={order.status} />
      </header>

      <ul className="flex flex-col gap-1 border-t border-border pt-3 text-sm">
        {lines.map((line) => (
          <li key={line.productId} className="flex items-start justify-between gap-3">
            <span className="min-w-0">
              <span className="font-semibold tabular-nums">{line.qty}x</span>{" "}
              {line.productId.startsWith("custom-")
                ? line.name
                : t(`customer.catalog.products.${line.productId}.name`)}
            </span>
            {!counterMode && <Price stacked amount={line.price * line.qty} className="shrink-0 text-end text-sm" />}
          </li>
        ))}
      </ul>

      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <MapPin className="size-4 shrink-0" aria-hidden="true" />
        <span className={onOpen ? "truncate" : "min-w-0 break-words"}>{order.address}</span>
      </p>

      {(storeReports.length > 0 || order.delayed === true || releasedByRider) && (
        <div
          role="status"
          className="flex flex-col gap-1 rounded-xl border border-pi-gold-400 bg-pi-gold-100 px-3 py-2 text-xs text-pi-gold-700"
        >
          {storeReports.length > 0 && (
            <p className="font-semibold">
              {t("ui.merchantView.aRiderReportedTheStoreClosedOr", { value1: formatClock(storeReports[0]) })}
            </p>
          )}
          {releasedByRider && (
            <p>
              {t("ui.merchantView.theRiderReleasedTheOrderItIs")}
            </p>
          )}
          {order.delayed === true ? (
            <p>
              {t("ui.merchantView.markedAsDelayedThisOrderDoesNot")}
            </p>
          ) : (
            storeReports.length > 0 && (
              <p>
                {t("ui.merchantView.notMarkedAsDelayedYetIfThe")}
              </p>
            )
          )}
        </div>
      )}

      {isReady && (
        <div className="grid grid-cols-[auto_1fr] items-center gap-4 rounded-xl border border-border bg-secondary/50 p-3">
          {pickupQrToken ? (
            <div className="rounded-lg bg-white p-2">
              <QRCodeSVG
                value={JSON.stringify({
                  type: "omnidrop-pickup",
                  orderId: order.id,
                  storeId: order.storeId,
                  qrToken: pickupQrToken,
                })}
                size={112}
                level="M"
                marginSize={1}
                title={t("merchant.pickupQr")}
              />
            </div>
          ) : (
            <div className="flex size-[128px] items-center justify-center rounded-lg border border-dashed border-border p-2 text-center text-xs text-muted-foreground">
              {t("ui.merchantView.noQRCode")}
            </div>
          )}
          <div>
            <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <QrCode className="size-4" aria-hidden="true" />
              {t("merchant.pickupQr")}
            </p>
            <p className="mt-2 text-xs text-muted-foreground">{t("merchant.pickupPin")}</p>
            {pickupPin ? (
              <>
                <p className="font-mono text-3xl font-black tracking-[0.2em]">{pickupPin}</p>
                <p className="mt-1 text-xs text-muted-foreground">{t("merchant.giveCodeToRider")}</p>
              </>
            ) : (
              <p role="alert" className="mt-1 text-sm font-semibold text-destructive">
                {t("ui.merchantView.thisOrderHasNoPickupPINAnd")}
              </p>
            )}
          </div>
        </div>
      )}

      {(order.status === "preparing" || isReady) && !order.isCourier && (!pickupPin || !pickupQrToken) && (
        <div>
          <button
            type="button"
            className="min-h-10 rounded-md px-2 text-sm font-semibold underline disabled:opacity-60"
            disabled={recovering}
            onClick={async () => {
              setRecovering(true);
              setRecoveryFailed(false);
              setRecoveryFailed(!(await recoverPickupCode(order.id)));
              setRecovering(false);
            }}
          >
            {recovering
              ? t("ui.merchantView.checking")
              : t("ui.merchantView.recoverPickupCode")}
          </button>
          {recoveryFailed && (
            <p role="status" className="text-xs text-destructive">
              {t("ui.merchantView.codeUnavailableTryAgain")}
            </p>
          )}
        </div>
      )}

      {!counterMode && <OrderSettlement order={order} role="merchant" />}

      {(order.status === "new" || order.status === "preparing" || order.status === "ready") && (
        <DeliveryEstimateNotice order={order} compact />
      )}

      {order.status === "new" && (
        <div className="flex flex-col gap-2">
          <p className="text-xs font-semibold text-muted-foreground">
            {t("ui.merchantView.estimatedPreparationTime")}
          </p>
          <div
            className="grid grid-cols-3 gap-1 rounded-2xl bg-secondary p-1"
            role="radiogroup"
            aria-label={t("ui.merchantView.preparationTime")}
          >
            {PREP_TIME_OPTIONS.map((minutes) => (
              <button
                key={minutes}
                type="button"
                role="radio"
                aria-checked={prepChoice === minutes}
                onClick={() => setPrepChoice(minutes)}
                className={`min-h-11 rounded-xl px-1 py-2 text-sm font-bold leading-tight tabular-nums transition-colors ${
                  prepChoice === minutes
                    ? "border border-pi-gold-400 bg-pi-violet-700 text-white shadow-sm"
                    : "text-pi-violet-900 hover:bg-card"
                }`}
              >
                {prepTimeLabel(minutes)}
              </button>
            ))}
          </div>
          <Button type="button" onClick={() => onAccept(prepChoice)} className="w-full">
            <Check className="size-4" aria-hidden="true" />
            {t("merchant.accept")} · {prepTimeLabel(prepChoice)}
          </Button>
        </div>
      )}
      {order.status === "preparing" && (
        <div className="flex flex-col gap-2">
          {prepEstimate && (
            <div
              className={`rounded-xl border px-3 py-2 text-sm ${
                prepEstimate.delayMinutes > 0
                  ? "border-pi-gold-400 bg-pi-gold-100 text-pi-gold-700"
                  : "border-border bg-secondary/50"
              }`}
            >
              <p className="flex items-center gap-1.5 font-semibold">
                <AlarmClock className="size-4" aria-hidden="true" />
                {t("ui.merchantView.readyApproxValue1Value2Min", { value1: formatClock(prepEstimate.readyAt), value2: prepEstimate.totalMinutes })}
              </p>
              {prepEstimate.delayMinutes > 0 && (
                <p className="text-xs">
                  {t("ui.merchantView.includesAValue1MinKitchenDelay", { value1: prepEstimate.delayMinutes })}
                </p>
              )}
            </div>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={delayAtLimit}
            onClick={() => setDelayError(onAddDelay())}
            className="w-full border-pi-gold-400 text-pi-gold-700 hover:bg-pi-gold-100"
          >
            <Clock3 className="size-4" aria-hidden="true" />
            {t("ui.merchantView.value1MinDelay", { value1: PREP_DELAY_STEP_MINUTES })}
          </Button>
          {(delayError || delayAtLimit) && (
            <p role={delayError ? "alert" : "status"} className="text-xs text-muted-foreground">
              {delayError ??
                (t("ui.merchantView.maximumDelayOfValue1MinReached", { value1: MAX_PREP_DELAY_MINUTES }))}
            </p>
          )}
          <Button type="button" onClick={onMarkReady} className="w-full">
            <PackageCheck className="size-4" aria-hidden="true" />
            {t("merchant.markReady")}
          </Button>
        </div>
      )}
      {(order.status === "new" || order.status === "preparing") && (
        <div className="flex flex-col gap-2">
          <label className="sr-only" htmlFor={`cancel-reason-${order.id}`}>
            {t("ui.merchantView.cancellationReason")}
          </label>
          <select
            id={`cancel-reason-${order.id}`}
            value={cancelReason}
            onChange={(event) => {
              setCancelReason(event.target.value);
              setCancelError(null);
            }}
            className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
          >
            <option value="">
              {t("ui.merchantView.selectAReason")}
            </option>
            <option value="ui.merchantView.outOfStock">
              {t("ui.merchantView.outOfStock")}
            </option>
            <option value="ui.merchantView.storeClosed">
              {t("ui.merchantView.storeClosed")}
            </option>
            <option value="ui.merchantView.excessiveDelay">
              {t("ui.merchantView.excessiveDelay")}
            </option>
          </select>
          <Button
            type="button"
            variant="outline"
            disabled={!cancelReason}
            onClick={() => {
              const error = onCancel(cancelReason);
              setCancelError(error);
            }}
            className="w-full"
          >
            <PackageX className="size-4" aria-hidden="true" />
            {t("ui.merchantView.cancelOrder")}
          </Button>
          {cancelError && (
            <p
              role="alert"
              className="text-xs text-destructive"
            >
              {cancelError}
            </p>
          )}
        </div>
      )}
    </article>
  );
}

function Metric({
  label,
  value,
  Icon,
}: {
  label: string;
  value: ReactNode;
  Icon: typeof Bell;
}) {
  return (
    <article className="rounded-2xl border border-border border-t-4 border-t-pi-gold-400 bg-card p-3 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-semibold text-muted-foreground">{label}</p>
        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-pi-violet-100 text-pi-violet-700">
          <Icon className="size-4" aria-hidden="true" />
        </span>
      </div>
      <p className="mt-2 text-lg font-extrabold tabular-nums text-pi-violet-900">{value}</p>
    </article>
  );
}

/**
 * Real admin session (no store locked by the server): a pilot store opens with
 * its code and stays open in this browser tab until "Cambiar / cerrar local".
 * Only a UI step: the server already lets an admin operate every store, and a
 * linked merchant keeps opening its own store directly.
 */
const STORE_CODES: Record<string, string> = {
  "1234": "greenleaf",
  "2345": "cornerrx",
  "3456": "risebake",
  "4567": "pawsome",
  "5678": "sparkgear",
  "6789": "polarscoop",
};
const CODE_STORE_KEY = "omnidrop.merchant.codeStore";

function readCodeStore(): string | null {
  try {
    const id = window.sessionStorage.getItem(CODE_STORE_KEY);
    return id && Object.values(STORE_CODES).includes(id) ? id : null;
  } catch {
    return null;
  }
}

function StoreCodeAccess({ onOpen }: { onOpen: (storeId: string) => void }) {
  const { t } = useTranslation();
  const [code, setCode] = useState("");
  const [wrong, setWrong] = useState(false);
  return (
    <form
      className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4"
      onSubmit={(event) => {
        event.preventDefault();
        const id = STORE_CODES[code.trim()];
        if (id) onOpen(id);
        else setWrong(true);
      }}
    >
      <h2 className="text-lg font-bold">{t("previewAccess.titles.merchant")}</h2>
      <label htmlFor="store-code" className="text-sm text-muted-foreground">
        {t("merchant.storeCode.about")}
      </label>
      <input
        id="store-code"
        inputMode="numeric"
        autoComplete="off"
        maxLength={4}
        value={code}
        onChange={(event) => {
          setCode(event.target.value);
          setWrong(false);
        }}
        className="rounded-lg border border-border bg-background px-3 py-2"
      />
      {wrong && (
        <p role="alert" className="text-sm text-destructive">
          {t("merchant.storeCode.wrong")}
        </p>
      )}
      <Button type="submit">{t("merchant.storeCode.open")}</Button>
    </form>
  );
}

export function MerchantView() {
  const {
    orders,
    acceptOrder,
    addPrepDelay,
    markReady,
    cancelOrder,
    omni,
    getOmniBalance,
    redeemOmniTokens,
    adjustMerchantOmni,
    createSupportTicket,
    supportTickets,
  } = useOmnidrop();
  const {
    products,
    promotions,
    ready: operationsReady,
    storageError: operationsStorageError,
    addProduct,
    removeProduct,
    restoreProduct,
    isProductRemoved,
    getProductImage,
    savePhoto,
    setProductInStock,
    addPromotion,
    updateStoreDetails,
    getStoreDetails,
    isProductInStock,
    placementRequests,
    requestPlacement,
    getPlacementFeaturedUntil,
    adPricing,
    getPlacementWeekUsage,
    availability,
  } = useMerchantOperations();
  const {
    config,
    isActorActive,
    storageError: configStorageError,
  } = usePlatformConfig();
  const { incidents } = useRiderOperations();
  const {
    merchantEmployeeUsername,
    ready: subAccountsReady,
    error: subAccountError,
    saveMerchantEmployee,
    merchantPreviewMode,
    setMerchantPreviewMode,
    previewAccess,
  } = useSubAccounts();
  const { locale, t } = useTranslation();
  const { previewMode } = usePiAuth();
  // Bloque 6C: a merchant verified on the server works only with its linked store.
  const { lockedStoreId, employee } = useOperatorAccess();
  const merchantView = employee ? "counter" : merchantPreviewMode;
  // Real session with no store locked by the server (an admin): opens by code.
  const codeAccess = !previewMode && !lockedStoreId;
  const [codeStoreId, setCodeStoreId] = useState(readCodeStore);
  // Demo: the store with an order waiting, the evaluator's own first and until its pickup, so the quick tour finds it.
  const [storeId, setStoreId] = useState(() => {
    const waits = (order: Order) => order.status === "new" || (order.mine && !order.pickedUp && CLAIMABLE_STATUSES.includes(order.status));
    const waiting = previewMode ? orders.filter((order) => waits(order) && STORES.some(({ id }) => id === order.storeId)) : [];
    return lockedStoreId ?? codeStoreId ?? (waiting.find((order) => order.mine) ?? waiting[0])?.storeId ?? STORES[0].id;
  });
  useEffect(() => {
    if (lockedStoreId && storeId !== lockedStoreId) setStoreId(lockedStoreId);
  }, [lockedStoreId, storeId]);
  // Free store switching is a demo feature (the jury tries several stores). A
  // real session shows only its own store; an admin opens one by its code.
  const canSwitchStore = previewMode && !lockedStoreId;
  // The store this merchant signed up (/api/stores); its employees only work in it.
  const isOwnStore = isOwnStoreId(storeId);
  const ownStore = useOwnStore(storeId, isOwnStore && !employee);
  const openCodeStore = (id: string) => {
    try {
      window.sessionStorage.setItem(CODE_STORE_KEY, id);
    } catch {
      // Storage unavailable: the store stays open until this view closes.
    }
    setCodeStoreId(id);
    setStoreId(id);
  };
  const closeCodeStore = () => {
    nav.reset(null);
    try {
      window.sessionStorage.removeItem(CODE_STORE_KEY);
    } catch {
      // Storage unavailable: nothing saved to clear.
    }
    setCodeStoreId(null);
  };
  // NAV-4: the open section and page come from the navigation stack. The root
  // is the dashboard for the owner and the orders for the counter.
  const nav = useOmniNavigation();
  const counter = merchantView === "counter";
  const rootTab: MerchantTab = counter ? "orders" : "dashboard";
  const pages = nav.screens.filter((screen) => !MERCHANT_OVERLAYS.includes(screen));
  const topPage = MERCHANT_PAGES.find((id) => id === pages[pages.length - 1]);
  const page = counter && topPage !== "orders/detail" ? undefined : topPage;
  const tab = counter
    ? rootTab
    : [...pages]
        .reverse()
        .map((screen) => MERCHANT_TABS.find(({ id }) => id === screen.split("/")[0])?.id)
        .find((id) => id !== undefined) ?? rootTab;
  usePageScroll(pages);
  const [detailOrderId, setDetailOrderId] = useState<string | null>(null);
  const [productName, setProductName] = useState("");
  const [productUnit, setProductUnit] = useState("");
  const [productPrice, setProductPrice] = useState("");
  const [productFormError, setProductFormError] = useState(false);
  // Product photo for "Agregar producto": resized data URL or an https link.
  const [productImage, setProductImage] = useState("");
  const [productImageError, setProductImageError] = useState<string | null>(null);
  const [sendingPhotoId, setSendingPhotoId] = useState<string | null>(null);
  usePhotoUpload(storeId, !previewMode);
  // Two-step removal and an undo for the last removed product.
  const [pendingRemoveId, setPendingRemoveId] = useState<string | null>(null);
  const [lastRemovedId, setLastRemovedId] = useState<string | null>(null);
  const [promotionTitle, setPromotionTitle] = useState("");
  const [promotionKind, setPromotionKind] = useState<MerchantPromotionKind>("discount");
  const [promotionDiscount, setPromotionDiscount] = useState("10");
  const [promotionFormError, setPromotionFormError] = useState(false);
  const [storeForm, setStoreForm] = useState({
    name: "",
    tagline: "",
    eta: "",
    address: "",
  });
  const [storeFormError, setStoreFormError] = useState(false);
  const [storeSaved, setStoreSaved] = useState(false);
  const [helpResult, setHelpResult] = useState<"sent" | "failed" | null>(null);
  const [merchantHelpOrderId, setMerchantHelpOrderId] = useState("");
  const [merchantHelpDetails, setMerchantHelpDetails] = useState("");
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [employeeUsername, setEmployeeUsername] = useState("");
  const [employeeSaveResult, setEmployeeSaveResult] = useState<
    "saved" | "failed" | null
  >(null);
  const [omniRewardMessage, setOmniRewardMessage] = useState<string | null>(null);
  // Featured Placement request (optional advertising, reviewed in /admin).
  const [placementDays, setPlacementDays] = useState<PlacementDays>(7);
  const [placementSlot, setPlacementSlot] = useState<AdSlotId>("category");
  // Index into placementWeekOptions(): 0 this week, 1 next week, 2 in two weeks.
  // Starts on "Esta semana" so an approved placement shows in Customer right away.
  const [placementWeekIndex, setPlacementWeekIndex] = useState(0);
  // Mandatory real offer of the campaign: link an approved promotion or define one.
  const [offerMode, setOfferMode] = useState<"linked" | "custom">("custom");
  const [linkedPromotionId, setLinkedPromotionId] = useState("");
  const [offerKind, setOfferKind] = useState<"discount" | "free_delivery">("discount");
  const [offerPercent, setOfferPercent] = useState<number>(20);
  const [offerText, setOfferText] = useState("");
  // "% OFF" scope: the whole store or one product of its catalog.
  const [offerScope, setOfferScope] = useState<"store" | "product">("store");
  const [offerProductId, setOfferProductId] = useState("");
  const [placementPayment, setPlacementPayment] = useState<"pi" | "omni">("pi");
  const [placementMessage, setPlacementMessage] = useState<string | null>(null);
  const [openOwnerSection, setOpenOwnerSection] = useState<
    "analytics" | "omni" | "financials" | "placement" | null
  >("analytics");
  const [openCounterQueue, setOpenCounterQueue] = useState<
    "new" | "preparing" | "ready" | null
  >("new");

  const stores = STORES.flatMap((baseStore) => {
    const store = getStoreDetails(baseStore.id);
    return store ? [store] : [];
  });
  // An own store is never shown as another one while it loads.
  const activeStore = getStoreDetails(storeId) ?? (isOwnStore ? undefined : stores[0]);
  const inStoreOrders = useMemo(
    () => orders
      .filter((order) => order.storeId === storeId)
      .sort((a, b) => b.createdAt - a.createdAt),
    [orders, storeId],
  );
  // "Mis reclamos": tickets this store sent to Support, and the problems of the app its account reported.
  const { reports, send: sendReport } = useSupportReports({ enabled: !previewMode && (page === "help" || counter) });
  const merchantTickets = [...supportTickets, ...reports].filter(
    (ticket) => ticket.source === "merchant" && (ticket.storeId === storeId || ticket.phone !== undefined),
  );
  const newOrders = inStoreOrders.filter((order) => order.status === "new");
  // Bloque 6D: horn when there is a new order nobody heard yet (any visible store, so
  // switching stores never sounds by itself).
  const alertSound = useAlertSound(!previewMode);
  // v1.5.1: with OmniStore the phone itself rings, for the store that is open here.
  const phoneRings = usePhoneAlarm({
    session: !previewMode,
    sound: alertSound.enabled,
    listen: codeAccess && !codeStoreId ? "" : availability(storeId, isActorActive(storeId)).status,
    store: storeId,
    waiting: newOrders.map((order) => order.id),
    busy: newOrders.length > 0,
  });
  useNewItemAlert(
    orders.filter((order) => order.status === "new").map((order) => order.id),
    alertSound.enabled && !phoneRings,
    (ids) => {
      playHornAlert();
      void showSystemNotice(t("merchant.sections.new"), ids.join(", "));
    },
  );
  // New orders waiting to be accepted, per store, for the selector badge and
  // the notice about other stores.
  const newOrderCountByStore = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const order of orders) {
      if (order.status === "new") counts[order.storeId] = (counts[order.storeId] ?? 0) + 1;
    }
    return counts;
  }, [orders]);
  const otherStoresWithNewOrders = stores.filter(
    (store) => store.id !== storeId && (newOrderCountByStore[store.id] ?? 0) > 0,
  );
  const preparingOrders = inStoreOrders.filter((order) => order.status === "preparing");
  const readyOrders = inStoreOrders.filter((order) => order.status === "ready");
  const deliveredOrders = inStoreOrders.filter((order) => order.status === "delivered");
  const cancellationCount = incidents.filter(
    (incident) =>
      incident.type === "cancellation" &&
      incident.orderId &&
      inStoreOrders.some((order) => order.id === incident.orderId),
  ).length;
  // Same clock as the customer's promise and the on-time reward
  // (getOnTimeDeadline): delivered late, still open past the promise, or
  // marked delayed by a rider release. Cancelled orders do not count.
  const delayedOrderCount = inStoreOrders.filter((order) => {
    if (order.status === "cancelled") return false;
    if (order.delayed === true) return true;
    const deadline = getOnTimeDeadline(order);
    return order.status === "delivered"
      ? (order.deliveredAt ?? order.createdAt) > deadline
      : clockNow > deadline;
  }).length;
  const deliveredCount = deliveredOrders.length;
  const partnerLevel =
    deliveredCount >= ADVANCED_DELIVERIES
      ? "advanced"
      : deliveredCount >= INTERMEDIATE_DELIVERIES
        ? "intermediate"
        : "beginner";
  const nextLevelTarget =
    partnerLevel === "beginner"
      ? INTERMEDIATE_DELIVERIES
      : partnerLevel === "intermediate"
        ? ADVANCED_DELIVERIES
        : null;
  const levelProgress =
    partnerLevel === "advanced"
      ? 100
      : partnerLevel === "intermediate"
        ? ((deliveredCount - INTERMEDIATE_DELIVERIES) /
            (ADVANCED_DELIVERIES - INTERMEDIATE_DELIVERIES)) *
          100
        : (deliveredCount / INTERMEDIATE_DELIVERIES) * 100;
  const today = new Date().toDateString();
  const todayOrders = inStoreOrders.filter(
    (order) => new Date(order.createdAt).toDateString() === today,
  );
  const calculateNet = (ordersForStore: Order[]) =>
    ordersForStore.reduce(
      (sum, order) =>
        sum + calculateOrderFinancials(order, config, products).merchantNetPi,
      0,
    );
  const todayNet = calculateNet(todayOrders);
  // Bloque 5: the store's view uses OmniDrop's commission on products (>= 0).
  // A free-delivery subsidy is the platform's cost, not the store's income.
  const merchantFinancials = (order: (typeof orders)[number]) => {
    const financials = calculateOrderFinancials(order, config, products);
    return { ...financials, platformCommissionPi: financials.commissionGrossPi };
  };
  // "Hoy" (last 24 h): same calculation as /admin. The simulated base shift
  // is added only in demo mode (Pi preview); otherwise live orders only.
  const todayAnalytics = buildPeriodAnalytics({
    storeIds: [storeId],
    orders,
    period: "today",
    commissionPercent: config.platformCommissionPercent,
    getFinancials: merchantFinancials,
    locale: formatLocale(locale),
    includeBase: previewMode,
  }).totals;
  const todayGross = Math.round(todayAnalytics.gmv * 100) / 100;
  const todayNetIncome = Math.round((todayAnalytics.gmv - todayAnalytics.commission) * 100) / 100;
  const totalNet = calculateNet(inStoreOrders);
  const activeOrdersCount =
    newOrders.length + preparingOrders.length + readyOrders.length;
  const merchantRoleKey = `merchant_${storeId}`;
  const merchantOmniBalance = getOmniBalance(merchantRoleKey);
  const storeFeaturedUntil =
    omni.benefits[merchantRoleKey]?.storeFeaturedUntil ?? null;
  const menuProducts = products.filter(
    (product) => product.storeId === storeId && !isProductRemoved(product.id),
  );
  const storePromotions = promotions.filter((promotion) => promotion.storeId === storeId);
  const visibleTabs =
    merchantView === "counter"
      ? MERCHANT_TABS.filter(({ id }) => id === "orders")
      : MERCHANT_TABS;
  const isEmployeeAccount =
    employee || (previewMode && previewAccess?.module === "merchant" && previewAccess.accessLevel === "employee");

  useEffect(() => {
    if (!activeStore) return;
    setStoreForm({
      name: activeStore.name,
      tagline: activeStore.tagline,
      eta: activeStore.eta,
      address: activeStore.address,
    });
    setStoreFormError(false);
    setStoreSaved(false);
  }, [activeStore?.address, activeStore?.eta, activeStore?.name, activeStore?.tagline, storeId]);

  useEffect(() => {
    const intervalId = window.setInterval(() => setClockNow(Date.now()), 60_000);
    return () => window.clearInterval(intervalId);
  }, []);

  // Back from a product with something typed asks first; an empty form just closes.
  const { setHold, setExitGuard } = nav;
  const productDraft =
    page === "menu/new" && Boolean(productName.trim() || productUnit.trim() || productPrice || productImage);
  useEffect(() => setHold("menu/new", productDraft ? "ask" : null), [productDraft, setHold]);

  // Android Back on the first section asks before leaving with orders to prepare.
  const ordersToPrepare =
    !(codeAccess && !codeStoreId) && newOrders.length + preparingOrders.length > 0;
  useEffect(() => setExitGuard(ordersToPrepare), [ordersToPrepare, setExitGuard]);

  function openNewProduct() {
    setProductName("");
    setProductUnit("");
    setProductPrice("");
    setProductImage("");
    setProductImageError(null);
    setProductFormError(false);
    nav.open("menu/new");
  }

  function openHelp() {
    setHelpResult(null);
    nav.open("help");
  }

  useEffect(() => {
    if (subAccountsReady) {
      setEmployeeUsername(merchantEmployeeUsername ?? "");
    }
  }, [merchantEmployeeUsername, subAccountsReady]);

  function submitProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsedPrice = Number(productPrice);
    if (!productName.trim() || !productUnit.trim() || !Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setProductFormError(true);
      return;
    }
    try {
      addProduct(
        {
          storeId,
          name: productName,
          unit: productUnit,
          price: parsedPrice,
        },
        productImage || undefined,
      );
      setHold("menu/new", null);
      nav.close("menu/new");
    } catch (error) {
      console.error("Could not add merchant product:", error);
      setProductFormError(true);
    }
  }

  /** The photo of a product, small and square, or null. */
  async function readProductImage(file: File | undefined) {
    setProductImageError(null);
    if (!file) return null;
    if (!file.type.startsWith("image/")) {
      setProductImageError(t("ui.merchantView.chooseAnImageFile"));
      return null;
    }
    try {
      return await shrinkPhoto(file, PRODUCT_PHOTO_SIDE, PRODUCT_PHOTO_MAX_CHARS, true);
    } catch {
      setProductImageError(t("ui.merchantView.theImageCouldNotBeRead"));
      return null;
    }
  }

  async function changeProductPhoto(productId: string, file: File | undefined) {
    const image = await readProductImage(file);
    if (!image) return;
    setSendingPhotoId(productId);
    if (!(await savePhoto(productId, image))) setProductImageError(t("common.notConfirmed"));
    setSendingPhotoId(null);
  }

  function submitPromotion(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const discountPercent = Number(promotionDiscount);
    if (
      !promotionTitle.trim() ||
      (promotionKind === "discount" &&
        (!Number.isFinite(discountPercent) || discountPercent < 1 || discountPercent > 90))
    ) {
      setPromotionFormError(true);
      return;
    }
    try {
      addPromotion({
        storeId,
        title: promotionTitle,
        kind: promotionKind,
        ...(promotionKind === "discount" ? { discountPercent } : {}),
      });
      setPromotionTitle("");
      setPromotionFormError(false);
    } catch (error) {
      console.error("Could not save merchant promotion:", error);
      setPromotionFormError(true);
    }
  }

  function saveStoreDetails(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      updateStoreDetails(storeId, storeForm);
      setStoreSaved(true);
      setStoreFormError(false);
    } catch (error) {
      console.error("Could not update merchant store details:", error);
      setStoreFormError(true);
      setStoreSaved(false);
    }
  }

  /** The pin is saved as soon as it is confirmed: it does not wait for the form's button. */
  function savePickupPoint(pickupPoint: Coordinates) {
    if (isOwnStore) {
      ownStore.change({ coordinates: pickupPoint });
      void ownStore.save({ coordinates: pickupPoint });
      return nav.close("store/map");
    }
    try {
      updateStoreDetails(storeId, { pickupPoint });
      setStoreSaved(true);
      setStoreFormError(false);
    } catch (error) {
      console.error("Could not save the store's pickup point:", error);
      setStoreFormError(true);
      setStoreSaved(false);
    }
    nav.close("store/map");
  }

  /** Sends a categorized ticket (order, rider, payments, app) for this store. */
  function requestMerchantHelp({ category, issue }: (typeof MERCHANT_HELP_CATEGORIES)[number]) {
    const result = createSupportTicket({
      source: "merchant",
      category,
      issue,
      details: merchantHelpDetails.trim() || issue,
      storeId,
      ...(merchantHelpOrderId ? { orderId: merchantHelpOrderId } : {}),
    });
    setHelpResult(result.ok ? "sent" : "failed");
    if (result.ok) {
      setMerchantHelpDetails("");
      setMerchantHelpOrderId("");
    }
  }

  function redeemMerchantReward(
    amount: number,
    rewardType: "commission_discount" | "store_feature",
  ) {
    const label =
      rewardType === "commission_discount"
        ? "ui.merchantView.commissionBonus"
        : "ui.merchantView.featureStoreOnHome";
    const result = redeemOmniTokens({
      roleKey: merchantRoleKey,
      amount,
      rewardType,
      label,
    });
    setOmniRewardMessage(t(result.ok ? "ui.merchantView.rewardRedeemed" : "common.redeemFailed"));
  }

  function saveMerchantEmployeeAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const saved = saveMerchantEmployee(employeeUsername);
    setEmployeeSaveResult(saved ? "saved" : "failed");
    if (saved && !employeeUsername.trim().startsWith("@")) {
      setEmployeeUsername(`@${employeeUsername.trim()}`);
    }
  }

  function switchMerchantView(view: "owner" | "counter") {
    if (isEmployeeAccount && view === "owner") return;
    setMerchantPreviewMode(view);
    nav.reset(null);
  }

  function reportKitchenDelay(orderId: string) {
    const result = addPrepDelay(orderId, `merchant_${storeId}`);
    return result.ok ? null : t("merchant.delayFailed", { minutes: MAX_PREP_DELAY_MINUTES });
  }

  function renderOrderCard(order: Order, detail = false) {
    if (!activeStore) return null;
    return (
      <MerchantOrderCard
        key={order.id}
        order={order}
        products={products}
        store={activeStore}
        onAccept={(minutes) => acceptOrder(order.id, minutes)}
        onAddDelay={() => reportKitchenDelay(order.id)}
        onMarkReady={() => markReady(order.id)}
        onOpen={
          detail
            ? undefined
            : () => {
                setDetailOrderId(order.id);
                nav.open("orders/detail");
              }
        }
        onCancel={(reason) => {
          const result = cancelOrder(
            order.id,
            reason,
            `merchant_${storeId}`,
          );
          return result.ok ? null : t("customer.orders.cancelFailed");
        }}
        counterMode={counter}
      />
    );
  }

  function renderOrderSection(
    titleKey: string,
    sectionOrders: Order[],
    emptyKey: string,
  ) {
    if (!activeStore) return null;
    return (
      <section className="flex flex-col gap-3">
        <h3 className="text-sm font-bold uppercase tracking-wide text-muted-foreground">
          {t(titleKey)} <span className="tabular-nums">({sectionOrders.length})</span>
        </h3>
        {sectionOrders.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border px-4 py-5 text-center text-sm text-muted-foreground">
            {t(emptyKey)}
          </p>
        ) : (
          sectionOrders.map((order) => renderOrderCard(order))
        )}
      </section>
    );
  }

  const hoursTitle = t("storeHours.title");

  if (codeAccess && !codeStoreId) return <StoreCodeAccess onOpen={openCodeStore} />;

  if (!activeStore) {
    return <p role="status" className="py-12 text-center text-muted-foreground">{t(isOwnStore ? "common.wait" : "merchant.noStores")}</p>;
  }

  return (
    <div className="flex flex-col gap-5">
      {/* The look of Home: which store, its state and who is working, in three lines. */}
      {!page && <header className="-mx-4 -mt-5 flex flex-col gap-2.5 rounded-b-[24px] border-b-2 border-pi-gold-400/50 bg-linear-to-b from-pi-violet-900 via-pi-violet-900 to-pi-violet-700 px-4 pb-3 pt-2.5 text-white shadow-lg">
        <div className="flex items-center gap-2">
          <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-2xl bg-white pe-2 ps-3.5 text-pi-violet-700 shadow-sm has-focus-visible:outline-2 has-focus-visible:outline-pi-gold-400">
            <Store className="hidden size-5 shrink-0 min-[360px]:block" aria-hidden="true" />
            <span className="sr-only">{t("merchant.activeStore")}</span>
            <select
              id="merchant-store-select"
              value={storeId}
              disabled={!canSwitchStore}
              onChange={(event) => {
                setStoreId(event.target.value);
                setHelpResult(null);
              }}
              className="min-h-11 min-w-0 flex-1 bg-transparent text-base font-semibold text-foreground outline-none disabled:opacity-100"
            >
              {(canSwitchStore ? stores : [activeStore]).map((store) => {
                const pending = newOrderCountByStore[store.id] ?? 0;
                return (
                  <option key={store.id} value={store.id}>
                    {pending > 0
                      ? `${store.name} · ${t("ui.merchantView.new")}: ${pending}`
                      : store.name}
                  </option>
                );
              })}
            </select>
          </label>
          {(newOrderCountByStore[storeId] ?? 0) > 0 && (
            <span
              className="flex size-6 shrink-0 items-center justify-center rounded-full bg-pi-gold-400 text-xs font-bold text-pi-violet-900"
              aria-label={
                t("ui.merchantView.value1NewOrdersInThisStore", { value1: newOrderCountByStore[storeId] })
              }
            >
              {newOrderCountByStore[storeId]}
            </span>
          )}
          <button
            type="button"
            aria-pressed={alertSound.enabled}
            aria-label={t("ui.merchantView.alertSound")}
            title={`${t("ui.merchantView.alertSound")}: ${t(alertSound.enabled ? "ui.merchantView.on" : "ui.merchantView.off")}`}
            onClick={() => alertSound.setEnabled(!alertSound.enabled)}
            className={`flex size-11 shrink-0 items-center justify-center rounded-full ${alertSound.enabled ? "bg-pi-gold-400 text-pi-violet-900" : "bg-white/10 text-white hover:bg-white/20"}`}
          >
            {alertSound.enabled
              ? <Bell className="size-5" aria-hidden="true" />
              : <BellOff className="size-5" aria-hidden="true" />}
          </button>
          {merchantView === "owner" && (
            <button
              type="button"
              onClick={openHelp}
              aria-label={t("merchant.help")}
              title={t("merchant.help")}
              className="flex size-11 shrink-0 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"
            >
              <CircleHelp className="size-5" aria-hidden="true" />
            </button>
          )}
        </div>
        {(activeStore.kycVerified || codeAccess) && (
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
            {activeStore.kycVerified && (
              <span className="flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-pi-violet-900">
                <BadgeCheck className="size-3.5 text-pi-violet-700" aria-hidden="true" />
                {t("ui.merchantView.kycVerified")}
              </span>
            )}
            {codeAccess && (
              <button type="button" onClick={closeCodeStore} className="min-h-11 rounded-xl bg-white/10 px-3 hover:bg-white/20">
                {t("merchant.storeCode.change")}
              </button>
            )}
          </div>
        )}
        {!isEmployeeAccount && (
          <div
            role="group"
            aria-label={t("merchant.previewView")}
            className="grid grid-cols-2 gap-1 rounded-2xl bg-white/10 p-1"
          >
            {([
              ["owner", Store, t("merchant.ownerView")],
              ["counter", Users, merchantEmployeeUsername
                ? `${t("merchant.counterView")} (${merchantEmployeeUsername})`
                : t("merchant.counterView")],
            ] as const).map(([view, Icon, label]) => (
              <button
                key={view}
                type="button"
                aria-pressed={merchantView === view}
                onClick={() => switchMerchantView(view)}
                className={`flex min-h-10 min-w-0 items-center justify-center gap-1.5 rounded-xl px-2 py-1 text-xs font-semibold min-[360px]:text-sm ${
                  merchantView === view ? "bg-white text-pi-violet-900 shadow-sm" : "text-white/85 hover:bg-white/10"
                }`}
              >
                <Icon className="hidden size-4 shrink-0 min-[360px]:block" aria-hidden="true" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
              </button>
            ))}
          </div>
        )}
        <StoreHoursPanel
          key={storeId}
          storeId={storeId}
          owner={merchantView === "owner"}
          preview={previewMode}
          onEditHours={() => nav.open("store/hours")}
        />
      </header>}

      {(operationsStorageError || configStorageError) && (
        <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {operationsStorageError ? t("merchant.storageError") : t("merchant.configError")}
        </p>
      )}

      {!previewMode && <NotListeningNotice />}

      {!isActorActive(storeId) && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-2xl border border-pi-gold-400/60 bg-pi-gold-100 px-3 py-2.5 text-sm text-pi-violet-900"
        >
          <Store className="size-4 shrink-0 text-pi-violet-700" aria-hidden="true" />
          <p>{t("merchant.closedNotice")}</p>
        </div>
      )}

      {!page && canSwitchStore && otherStoresWithNewOrders.length > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col gap-2 rounded-2xl border border-pi-violet-700/30 bg-pi-violet-700/10 px-3 py-2.5 text-sm"
        >
          <p className="flex items-center gap-2 font-semibold text-pi-violet-700">
            <Bell className="size-4 shrink-0 animate-pulse" aria-hidden="true" />
            {t("ui.merchantView.newOrdersInAnotherStore")}
          </p>
          <div className="flex flex-wrap gap-2">
            {otherStoresWithNewOrders.map((store) => (
              <Button
                key={store.id}
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setStoreId(store.id);
                  setHelpResult(null);
                }}
                className="gap-1.5 rounded-xl"
              >
                {t("ui.merchantView.openValue1", { value1: store.name })}
                <span className="rounded-full bg-pi-violet-700 px-1.5 text-[11px] font-bold text-white">
                  {newOrderCountByStore[store.id]}
                </span>
              </Button>
            ))}
          </div>
        </div>
      )}

      {!page && !counter && isOwnStore && (tab === "dashboard" || tab === "store") && (
        <OwnStoreNotice
          storeId={storeId}
          photo={ownStore.photo}
          onOpen={(target) => (target === "store/hours" ? nav.open(target) : nav.reset(target))}
        />
      )}

      {page === "orders/detail" && (
        <section className="flex flex-col gap-4">
          <SectionHeader title={`${t("merchant.orderNumber")} #${detailOrderId ?? ""}`} />
          {inStoreOrders.filter((order) => order.id === detailOrderId).map((order) => renderOrderCard(order, true))}
        </section>
      )}

      {page === "menu/new" && (
        <section className="flex flex-col gap-4">
          <SectionHeader title={t("merchant.addProduct")} />
          <form onSubmit={submitProduct} className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t("merchant.productName")}
              <input
                required
                maxLength={80}
                value={productName}
                onChange={(event) => setProductName(event.target.value)}
                className="rounded-lg border border-border bg-background px-3 py-2"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 text-sm font-medium">
                {t("merchant.productUnit")}
                <input
                  required
                  maxLength={30}
                  value={productUnit}
                  onChange={(event) => setProductUnit(event.target.value)}
                  className="rounded-lg border border-border bg-background px-3 py-2"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium">
                {t("merchant.productPrice")}
                <input
                  required
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={productPrice}
                  onChange={(event) => setProductPrice(event.target.value)}
                  className="rounded-lg border border-border bg-background px-3 py-2"
                />
              </label>
            </div>
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium">
                {t("ui.merchantView.productPhoto")}{" "}
                <span className="text-xs font-normal text-muted-foreground">
                  {t("ui.merchantView.recommendedHighResolutionSharpPhotoWithA")}
                </span>
              </p>
              <div className="flex items-start gap-3">
                <span className="flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-dashed border-border bg-pi-violet-50 text-[11px] text-muted-foreground">
                  {productImage ? (
                    // eslint-disable-next-line @next/next/no-img-element -- local preview of the chosen photo
                    <img src={productImage} alt="" className="size-full object-cover" />
                  ) : (
                    <span className="px-2 text-center">{t("ui.merchantView.preview")}</span>
                  )}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <input
                    type="file"
                    accept="image/*"
                    aria-label={t("ui.merchantView.uploadProductPhoto")}
                    onChange={async (event) => {
                      const image = await readProductImage(event.target.files?.[0]);
                      if (image) setProductImage(image);
                    }}
                    className="w-full text-xs file:mr-2 file:rounded-lg file:border-0 file:bg-pi-violet-700 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white"
                  />
                  {productImage && (
                    <button
                      type="button"
                      onClick={() => setProductImage("")}
                      className="w-fit text-xs font-medium text-destructive"
                    >
                      {t("ui.merchantView.removePhoto")}
                    </button>
                  )}
                </div>
              </div>
              {productImageError && (
                <p role="alert" className="text-xs text-destructive">
                  {productImageError}
                </p>
              )}
            </div>
            {productFormError && <p role="alert" className="text-sm text-destructive">{t("merchant.invalidProduct")}</p>}
            <Button type="submit" disabled={!operationsReady}>
              <Plus className="size-4" aria-hidden="true" />
              {t("merchant.addProduct")}
            </Button>
          </form>
        </section>
      )}

      {page === "store/hours" && (
        <section className="flex flex-col gap-4">
          <SectionHeader title={hoursTitle} />
          <StoreHoursEditor key={storeId} storeId={storeId} preview={previewMode} />
        </section>
      )}

      {page === "store/team" && (
        <section className="flex flex-col gap-4">
          <SectionHeader title={t("merchant.teamTitle")} description={t("merchant.teamDescription")} />
          <section aria-label={t("merchant.teamTitle")} className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm">
            <form onSubmit={saveMerchantEmployeeAccount} className="flex flex-col gap-3">
              <label className="flex flex-col gap-1 text-sm font-medium">
                {t("merchant.piUsername")}
                <input
                  required
                  type="text"
                  autoComplete="off"
                  maxLength={31}
                  pattern="@?[A-Za-z0-9_]{3,30}"
                  value={employeeUsername}
                  onChange={(event) => {
                    setEmployeeUsername(event.target.value);
                    setEmployeeSaveResult(null);
                  }}
                  placeholder="@username"
                  dir="ltr"
                  className="rounded-lg border border-border bg-background px-3 py-2"
                />
              </label>
              <p className="rounded-lg bg-secondary px-3 py-2 text-sm">
                {t("merchant.counterRole")}
              </p>
              {employeeSaveResult === "failed" && (
                <p role="alert" className="text-sm text-destructive">
                  {t("merchant.accountSaveError")}
                </p>
              )}
              {employeeSaveResult === "saved" && merchantEmployeeUsername && (
                <p role="status" className="text-sm text-muted-foreground">
                  {t("merchant.accountSaved").replace(
                    "{username}",
                    merchantEmployeeUsername,
                  )}
                </p>
              )}
              {subAccountError && (
                <p role="alert" className="text-sm text-destructive">
                  {t("merchant.accountSaveError")}
                </p>
              )}
              <Button type="submit" disabled={!subAccountsReady}>
                <Users className="size-4" aria-hidden="true" />
                {t("merchant.saveTeamAccount")}
              </Button>
            </form>
          </section>
        </section>
      )}

      {page === "store/account" && (
        <section className="flex flex-col gap-4">
          <SectionHeader title={t("merchant.personalPreferences")} />
          {/* CAB-2: the owner's language (employees use Account in the header). */}
          <section
            aria-label={t("merchant.personalPreferences")}
            className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4 shadow-sm"
          >
            <p className="text-sm font-medium">{t("header.language")}</p>
            <LanguageSelector screen="store/account/language" />
          </section>
        </section>
      )}

      {page === "help" && (
        <section className="flex flex-col gap-4">
          <SectionHeader title={t("ui.merchantView.helpForYourStore")} />
          <ReportProblem source="merchant" actorId={storeId} sound={alertSound.enabled} demo={previewMode} send={sendReport} />
          <section
            aria-label={t("ui.merchantView.helpForYourStore")}
            className="flex flex-col gap-3 rounded-2xl border border-pi-violet-700/30 bg-card p-4"
          >
            {inStoreOrders.length > 0 && (
              <label className="flex flex-col gap-1 text-xs font-semibold">
                {t("ui.merchantView.relatedOrderOptional")}
                <select
                  value={merchantHelpOrderId}
                  onChange={(event) => setMerchantHelpOrderId(event.target.value)}
                  className="rounded-lg border border-border bg-background px-3 py-2 text-sm font-normal"
                >
                  <option value="">{t("ui.merchantView.noOrder")}</option>
                  {inStoreOrders.slice(0, 15).map((order) => (
                    <option key={order.id} value={order.id}>
                      {order.id} · {t(`status.${order.status}`)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="flex flex-col gap-1 text-xs font-semibold">
              {t("ui.merchantView.tellUsMoreOptional")}
              <textarea
                value={merchantHelpDetails}
                maxLength={300}
                rows={2}
                onChange={(event) => setMerchantHelpDetails(event.target.value)}
                className="rounded-lg border border-border bg-background px-3 py-2 text-sm font-normal"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              {MERCHANT_HELP_CATEGORIES.map((category) => (
                <Button
                  key={category.issue}
                  type="button"
                  variant="outline"
                  onClick={() => requestMerchantHelp(category)}
                  className="h-auto flex-col items-start gap-0.5 whitespace-normal rounded-xl py-2 text-start"
                >
                  <span className="text-sm font-bold">
                    {t(category.category)}
                  </span>
                  <span className="text-[11px] font-normal text-muted-foreground">
                    {t(category.issue)}
                  </span>
                </Button>
              ))}
            </div>
            {helpResult && (
              <p
                role={helpResult === "sent" ? "status" : "alert"}
                className={`text-sm ${
                  helpResult === "sent" ? "text-pi-violet-700" : "text-destructive"
                }`}
              >
                {helpResult === "sent"
                  ? t("ui.merchantView.requestSentToSupportFollowItIn")
                  : t("merchant.helpFailed")}
              </p>
            )}
            <div className="flex flex-col gap-2 border-t border-border pt-3">
              <h4 className="text-sm font-semibold">
                {t("ui.merchantView.myRequests")} ({merchantTickets.length})
              </h4>
              <SupportTicketList tickets={merchantTickets} />
            </div>
          </section>
        </section>
      )}

      {tab === "orders" && !page && (
        merchantView === "counter" ? (
          <div className="flex flex-col gap-3">
            {(
              [
                {
                  id: "new" as const,
                  label: t("ui.merchantView.new"),
                  ordersList: newOrders,
                  emptyKey: "merchant.sections.emptyNew",
                  Icon: Bell,
                },
                {
                  id: "preparing" as const,
                  label: t("ui.merchantView.preparing"),
                  ordersList: preparingOrders,
                  emptyKey: "merchant.sections.emptyPreparing",
                  Icon: Clock3,
                },
                {
                  id: "ready" as const,
                  label: t("ui.merchantView.readyForPickup"),
                  ordersList: readyOrders,
                  emptyKey: "merchant.sections.emptyReady",
                  Icon: PackageCheck,
                },
              ]
            ).map(({ id, label, ordersList, emptyKey, Icon }) => {
              const isExpanded = openCounterQueue === id;
              return (
                <div
                  key={id}
                  className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm"
                >
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() =>
                      setOpenCounterQueue((current) => (current === id ? null : id))
                    }
                    className={`flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors ${
                      isExpanded
                        ? "bg-pi-violet-700 text-white"
                        : "bg-card text-foreground hover:bg-pi-violet-100/60"
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon
                        className={`size-5 shrink-0 ${
                          isExpanded ? "text-pi-gold-400" : "text-pi-violet-700"
                        }`}
                        aria-hidden="true"
                      />
                      <span className="font-bold">{label}</span>
                    </span>
                    <span className="flex items-center gap-2">
                      <span
                        className={`min-w-7 rounded-full px-2 py-0.5 text-center text-xs font-bold tabular-nums ${
                          isExpanded
                            ? "bg-pi-gold-400 text-pi-violet-900"
                            : "bg-pi-violet-100 text-pi-violet-700"
                        }`}
                      >
                        {ordersList.length}
                      </span>
                      <ChevronDown
                        className={`size-4 shrink-0 transition-transform ${
                          isExpanded ? "rotate-180" : ""
                        }`}
                        aria-hidden="true"
                      />
                    </span>
                  </button>
                  {isExpanded && (
                    <div className="flex flex-col gap-3 border-t border-border bg-pi-violet-50 p-3">
                      {ordersList.length === 0 ? (
                        <p className="rounded-xl border border-dashed border-border bg-card px-4 py-5 text-center text-sm text-muted-foreground">
                          {t(emptyKey)}
                        </p>
                      ) : (
                        ordersList.map((order) => renderOrderCard(order))
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            {/* Who is at the counter hears the alarm, and has no Help page. */}
            <ReportProblem source="merchant" actorId={storeId} sound={alertSound.enabled} demo={previewMode} send={sendReport} />
            {reports.length > 0 && (
              <>
                <h4 className="text-sm font-semibold">{t("ui.merchantView.myRequests")} ({reports.length})</h4>
                <SupportTicketList tickets={reports} />
              </>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            <SectionHeader title={t("merchant.tabs.orders")} />
            {renderOrderSection("merchant.sections.new", newOrders, "merchant.sections.emptyNew")}
            {renderOrderSection("merchant.sections.preparing", preparingOrders, "merchant.sections.emptyPreparing")}
            {renderOrderSection("merchant.sections.ready", readyOrders, "merchant.sections.emptyReady")}
            {deliveredOrders.length > 0 &&
              renderOrderSection("merchant.sections.delivered", deliveredOrders, "merchant.sections.emptyDelivered")}
          </div>
        )
      )}

      {tab === "menu" && !page && (
        <section className="flex flex-col gap-4">
          <SectionHeader title={t("merchant.menuTitle")} description={t("merchant.menuDescription")} />
          <Button type="button" className="min-h-11" disabled={!operationsReady} onClick={openNewProduct}>
            <Plus className="size-4" aria-hidden="true" />
            {t("merchant.addProduct")}
          </Button>
          {productImageError && <p role="alert" className="text-sm text-destructive">{productImageError}</p>}
          {menuProducts.length === 0 ? (
            <Empty className="rounded-2xl border border-dashed border-border">
              <EmptyHeader>
                <EmptyTitle>{t("merchant.menuEmpty")}</EmptyTitle>
                <EmptyDescription>{t("merchant.menuEmptyDescription")}</EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <ul className="flex flex-col gap-2">
              {menuProducts.map((product) => {
                const inStock = isProductInStock(product.id);
                const name = orderProductName(product, t);
                return (
                  <li key={product.id} className="flex gap-3 rounded-2xl border border-border bg-card p-3 shadow-sm">
                    <label className="relative size-20 shrink-0 cursor-pointer rounded-2xl has-disabled:opacity-50 has-focus-visible:outline-2">
                      <FoodPhoto
                        photo={getProductPhoto(product.id, storeId, activeStore.icon)}
                        src={getProductImage(product.id)}
                        theme={getStoreTheme(activeStore.icon)}
                        width={200}
                        height={200}
                        className={`size-20 rounded-2xl ${inStock ? "" : "opacity-50 grayscale"}`}
                        iconClassName="size-7"
                      />
                      <span className="absolute bottom-1 end-1 flex size-7 items-center justify-center rounded-full bg-white/95 text-pi-violet-700 shadow-sm">
                        <Camera className="size-4" aria-hidden="true" />
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        aria-label={`${t("ui.merchantView.uploadProductPhoto")}: ${name}`}
                        disabled={!operationsReady || sendingPhotoId === product.id}
                        className="sr-only"
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          // The same file again must also count.
                          event.target.value = "";
                          void changeProductPhoto(product.id, file);
                        }}
                      />
                    </label>
                    <div className="min-w-0 flex-1">
                      <p className="font-bold leading-snug text-pi-violet-900 [overflow-wrap:anywhere]">{name}</p>
                      <p className="text-xs text-muted-foreground">
                        {product.id.startsWith("custom-") ? product.unit : t(`customer.catalog.products.${product.id}.unit`)}
                      </p>
                      <Price amount={product.price} className="text-sm text-pi-violet-700" />
                      <div className="mt-1 flex min-h-11 flex-wrap items-center justify-between gap-x-2">
                        {/* Quick "Agotado" switch: on = sold out, hidden from new carts. */}
                        <button
                          type="button"
                          role="switch"
                          aria-checked={!inStock}
                          aria-label={`${t("ui.merchantView.soldOut")}: ${name}`}
                          disabled={!operationsReady}
                          onClick={() => setProductInStock(product.id, !inStock)}
                          className="flex shrink-0 items-center gap-2 rounded-full px-1 py-1 text-xs font-semibold disabled:opacity-60"
                        >
                          <span className={inStock ? "text-muted-foreground" : "text-destructive"}>
                            {t("ui.merchantView.soldOut")}
                          </span>
                          <span
                            aria-hidden="true"
                            className={`relative h-6 w-11 rounded-full transition-colors ${
                              inStock ? "bg-muted" : "bg-destructive"
                            }`}
                          >
                            <span
                              className={`absolute top-1 size-4 rounded-full bg-white transition-transform ${
                                inStock ? "translate-x-1" : "translate-x-6"
                              }`}
                            />
                          </span>
                        </button>
                        {/* Take a discontinued product off the menu (two taps; undo below). */}
                        {nav.top === "menu/remove" && pendingRemoveId === product.id ? (
                          <span className="flex shrink-0 flex-col gap-1">
                            <Button
                              type="button"
                              size="sm"
                              className="h-7 bg-destructive px-2 text-xs text-white hover:bg-destructive/90"
                              onClick={() => {
                                removeProduct(product.id);
                                nav.close("menu/remove");
                                setLastRemovedId(product.id);
                              }}
                            >
                              {t("ui.merchantView.yesRemove")}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-xs"
                              onClick={() => nav.close("menu/remove")}
                            >
                              {t("ui.appHeader.cancel")}
                            </Button>
                          </span>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={!operationsReady}
                            onClick={() => {
                              setPendingRemoveId(product.id);
                              nav.open("menu/remove");
                            }}
                            aria-label={`${t("ui.merchantView.removeFromMenu")}: ${name}`}
                            className="h-8 shrink-0 px-2 text-destructive hover:bg-destructive/10"
                          >
                            <Trash2 className="size-4" aria-hidden="true" />
                            <span className="text-xs">{t("ui.merchantView.remove")}</span>
                          </Button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {lastRemovedId && (
            <p role="status" className="flex items-center justify-between gap-2 rounded-xl bg-pi-violet-100 px-3 py-2 text-xs text-pi-violet-900">
              {t("ui.merchantView.productRemovedFromTheMenu")}
              <button
                type="button"
                onClick={() => {
                  restoreProduct(lastRemovedId);
                  setLastRemovedId(null);
                }}
                className="font-bold underline underline-offset-2"
              >
                {t("ui.merchantView.undo")}
              </button>
            </p>
          )}
        </section>
      )}

      {tab === "promos" && !page && (
        <section className="flex flex-col gap-4">
          <SectionHeader title={t("merchant.promosTitle")} description={t("merchant.promosDescription")} />
          <form onSubmit={submitPromotion} className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t("merchant.promoTitle")}
              <input
                required
                maxLength={80}
                value={promotionTitle}
                onChange={(event) => setPromotionTitle(event.target.value)}
                className="rounded-lg border border-border bg-background px-3 py-2"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t("merchant.promoType")}
              <select
                value={promotionKind}
                onChange={(event) => setPromotionKind(event.target.value as MerchantPromotionKind)}
                className="rounded-lg border border-border bg-background px-3 py-2"
              >
                <option value="discount">{t("merchant.discountOffer")}</option>
                <option value="free_delivery">{t("merchant.freeDeliveryOffer")}</option>
              </select>
            </label>
            {promotionKind === "discount" && (
              <label className="flex flex-col gap-1 text-sm font-medium">
                {t("merchant.discountPercent")}
                <input
                  required
                  type="number"
                  min="1"
                  max="90"
                  step="1"
                  value={promotionDiscount}
                  onChange={(event) => setPromotionDiscount(event.target.value)}
                  className="rounded-lg border border-border bg-background px-3 py-2"
                />
              </label>
            )}
            {promotionFormError && <p role="alert" className="text-sm text-destructive">{t("merchant.invalidPromotion")}</p>}
            <Button type="submit" disabled={!operationsReady}>
              <Megaphone className="size-4" aria-hidden="true" />
              {t("merchant.createProposal")}
            </Button>
          </form>
          <h3 className="text-sm font-bold uppercase tracking-wide text-muted-foreground">
            {t("merchant.savedProposals")} ({storePromotions.length})
          </h3>
          {storePromotions.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
              {t("merchant.noPromotions")}
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {storePromotions.map((promotion) => (
                <li key={promotion.id} className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-3">
                  <div className="min-w-0">
                    <p className="font-semibold leading-snug">{t(promotion.title)}</p>
                    <p className="text-sm text-muted-foreground">
                      {promotion.kind === "discount"
                        ? t("merchant.discountLabel").replace("{percent}", String(promotion.discountPercent))
                        : t("merchant.freeDeliveryOffer")}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-secondary px-2.5 py-1 text-xs font-medium">
                    {t(`admin.promoStatus.${promotion.approval}`)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {tab === "dashboard" && !page && (
        <section className="flex flex-col gap-4">
          <div>
            <h2 className="text-xl font-bold text-pi-violet-700">{t("merchant.salesTitle")}</h2>
            <p className="text-sm text-muted-foreground">{t("merchant.salesDescription")}</p>
          </div>

          <article className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <div className="grid grid-cols-3 gap-2 divide-x divide-border text-center">
              <div className="px-1">
                <p className="text-[11px] font-medium text-muted-foreground">
                  {t("ui.merchantView.todaySales")}
                </p>
                <p className="mt-1 text-base font-extrabold tabular-nums text-pi-violet-700">
                  <Price stacked amount={todayGross} className="text-base font-extrabold text-pi-violet-700" />
                </p>
              </div>
              <div className="px-1">
                <p className="text-[11px] font-medium text-muted-foreground">
                  {t("ui.merchantView.activeOrders")}
                </p>
                <p className="mt-1 text-base font-extrabold tabular-nums text-foreground">
                  {activeOrdersCount}
                </p>
              </div>
              <div className="px-1">
                <p className="text-[11px] font-medium text-muted-foreground">
                  {t("ui.merchantView.omniBalance")}
                </p>
                <p className="mt-1 whitespace-nowrap text-base font-extrabold tabular-nums text-pi-violet-900">
                  <span className="rounded-full bg-pi-gold-400/30 px-2 py-0.5">
                    {merchantOmniBalance}
                  </span>
                </p>
              </div>
            </div>
          </article>

          <div className="flex flex-col gap-3">
            {/* Sección 1: Analíticas y Gráficos */}
            <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
              <button
                type="button"
                aria-expanded={openOwnerSection === "analytics"}
                onClick={() =>
                  setOpenOwnerSection((current) =>
                    current === "analytics" ? null : "analytics",
                  )
                }
                className="flex w-full items-center justify-between gap-3 p-4 text-left hover:bg-pi-violet-100/40"
              >
                <span className="flex items-center gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-pi-violet-100 text-pi-violet-700">
                    <TrendingUp className="size-5" aria-hidden="true" />
                  </span>
                  <span>
                    <span className="block font-bold">
                      {t("ui.merchantView.analyticsCharts")}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {t("ui.merchantView.salesTrendInHourlyTrafficConversion")}
                    </span>
                  </span>
                </span>
                <ChevronDown
                  className={`size-5 shrink-0 text-pi-violet-700 transition-transform ${
                    openOwnerSection === "analytics" ? "rotate-180" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>
              {openOwnerSection === "analytics" && (
                <div className="border-t border-border p-3">
                  <PeriodAnalyticsPanel
                    title={t("ui.merchantView.storePerformance")}
                    storeIds={[storeId]}
                    orders={orders}
                    getFinancials={merchantFinancials}
                    commissionPercent={config.platformCommissionPercent}
                    audience="merchant"
                    showMoney
                  />
                </div>
              )}
            </section>

            {/* Sección 2: Billetera $OMNI y Canjes */}
            {merchantView === "owner" && (
              <section className="overflow-hidden rounded-2xl border border-pi-gold-400/70 bg-card shadow-sm">
                <button
                  type="button"
                  aria-expanded={openOwnerSection === "omni"}
                  onClick={() =>
                    setOpenOwnerSection((current) =>
                      current === "omni" ? null : "omni",
                    )
                  }
                  className="flex w-full items-center justify-between gap-3 p-4 text-left hover:bg-pi-gold-100/60"
                >
                  <span className="flex items-center gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-pi-gold-100 text-pi-violet-900">
                      <Wallet className="size-5 text-pi-violet-700" aria-hidden="true" />
                    </span>
                    <span>
                      <span className="block font-bold">
                        {t("ui.merchantView.omniWalletRedemptions")}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {merchantOmniBalance} $OMNI {t("ui.merchantView.available")}
                      </span>
                    </span>
                  </span>
                  <ChevronDown
                    className={`size-5 shrink-0 text-pi-violet-700 transition-transform ${
                      openOwnerSection === "omni" ? "rotate-180" : ""
                    }`}
                    aria-hidden="true"
                  />
                </button>
                {openOwnerSection === "omni" && (
                  <div className="flex flex-col gap-3 border-t border-pi-gold-400/40 p-4">
                    <div className="flex items-center justify-between rounded-xl bg-pi-gold-100 px-3.5 py-2.5">
                      <span className="text-xs font-semibold text-pi-violet-900">
                        {t("ui.merchantView.storeBalance")}
                      </span>
                      <span className="whitespace-nowrap text-lg font-black tabular-nums text-pi-violet-700">
                        {merchantOmniBalance} $OMNI
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">{t("legal.privacy.text43")}</p>
                    {storeFeaturedUntil && storeFeaturedUntil > Date.now() && (
                      <p className="rounded-xl border border-pi-gold-400/60 bg-pi-gold-400/20 px-3 py-2 text-xs font-medium text-pi-violet-900">
                        {t("ui.merchantView.storeFeaturedUntilValue1", { value1: new Date(storeFeaturedUntil).toISOString().slice(0, 10) })}
                      </p>
                    )}
                    <div className="flex flex-col gap-2.5">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={merchantOmniBalance < 20}
                        onClick={() => redeemMerchantReward(20, "commission_discount")}
                        className="h-auto min-h-11 w-full justify-start whitespace-normal rounded-xl border-pi-violet-700/30 px-3.5 py-2.5 text-left text-sm font-semibold"
                      >
                        {t("ui.merchantView.20OMNICommissionBonus")}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={merchantOmniBalance < 15}
                        onClick={() => redeemMerchantReward(15, "store_feature")}
                        className="h-auto min-h-11 w-full justify-start whitespace-normal rounded-xl border-pi-gold-400 px-3.5 py-2.5 text-left text-sm font-semibold"
                      >
                        {t("ui.merchantView.15OMNIFeatureStoreOnHome")}
                      </Button>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      {t("ui.merchantView.theBonusReducesTheNextCommissionBy")}
                    </p>
                    {omniRewardMessage && (
                      <p role="status" className="text-xs font-medium text-pi-violet-700">
                        {omniRewardMessage}
                      </p>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* Featured Placement (optional advertising). Admin approves it in
                /admin; then the store is listed first in Customer until the
                end date. DEMO: nothing is charged. In Mainnet there are no
                payments yet, so nobody is offered to pay for it. */}
            {merchantView === "owner" && (previewMode || !isMainnetBlocked()) && (() => {
              const featuredUntil = getPlacementFeaturedUntil(storeId);
              const storeRequests = placementRequests.filter((request) => request.storeId === storeId);
              const pendingRequest = storeRequests.find((request) => request.approval === "pending");
              const lastReviewed = storeRequests.find((request) => request.approval !== "pending");
              const formatDay = (timestamp: number) =>
                new Date(timestamp).toLocaleDateString(formatLocale(locale), { day: "numeric", month: "short" });
              return (
                <section
                  aria-labelledby="merchant-placement-title"
                  className="overflow-hidden rounded-2xl border border-pi-gold-400/70 bg-card shadow-sm"
                >
                  {/* Collapsed by default: the header shows the campaign status. */}
                  <button
                    type="button"
                    aria-expanded={openOwnerSection === "placement"}
                    onClick={() =>
                      setOpenOwnerSection((current) => (current === "placement" ? null : "placement"))
                    }
                    className="flex w-full items-center justify-between gap-3 p-4 text-left hover:bg-pi-gold-100/40"
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-pi-violet-900 text-pi-gold-400">
                        <Megaphone className="size-5" aria-hidden="true" />
                      </span>
                      <span className="min-w-0">
                        <span id="merchant-placement-title" className="block font-bold">
                          {t("ui.merchantView.featuredPlacementPiAdvertising")}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {pendingRequest
                            ? t("ui.merchantView.requestPendingApproval")
                            : featuredUntil !== null
                              ? t("ui.merchantView.liveUntilValue1", { value1: formatDay(featuredUntil) })
                              : t("ui.merchantView.noActiveCampaignFromValue17Days", { value1: adPricing.promos.pricePi7d })}
                        </span>
                      </span>
                    </span>
                    <ChevronDown
                      className={`size-5 shrink-0 text-pi-violet-700 transition-transform ${
                        openOwnerSection === "placement" ? "rotate-180" : ""
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                  {openOwnerSection === "placement" && (
                  <div className="flex flex-col gap-3 border-t border-pi-gold-400/40 p-4">
                  <p className="text-xs text-muted-foreground">
                    {t("ui.merchantView.optionalOnceAdminApprovesItYourStore")}
                  </p>
                  {featuredUntil !== null && (
                    <p role="status" className="rounded-xl bg-pi-violet-100 px-3 py-2 text-xs font-semibold text-pi-violet-700">
                      {t("ui.merchantView.featuredUntilValue1", { value1: formatDay(featuredUntil) })}
                    </p>
                  )}
                  {pendingRequest ? (
                    <p role="status" className="rounded-xl bg-pi-gold-100 px-3 py-2 text-xs font-semibold text-pi-gold-700">
                      {[
                        t("ui.merchantView.requestPendingApproval"),
                        ...(pendingRequest.slot ? [t(`adSlots.${pendingRequest.slot}.name`)] : []),
                        ...(pendingRequest.weekStart ? [formatDay(pendingRequest.weekStart)] : []),
                        `${pendingRequest.days} ${t("ui.merchantView.days")}`,
                        ...(pendingRequest.totalAmount !== undefined
                          ? [`${pendingRequest.totalAmount} ${pendingRequest.paymentPreference === "pi" ? "π" : "$OMNI"}`]
                          : []),
                      ].join(" · ")}
                    </p>
                  ) : (
                    <>
                      {lastReviewed?.approval === "rejected" && (
                        <p className="text-xs text-destructive">
                          {t("ui.merchantView.yourLastRequestWasRejectedYouCan")}
                          {lastReviewed.rejectionNote && (
                            <span className="block font-semibold">
                              {t("ui.merchantView.reason")}{" "}
                              {lastReviewed.rejectionNote}
                            </span>
                          )}
                        </p>
                      )}
                      {(() => {
                        const weeks = placementWeekOptions();
                        const weekName = new Intl.RelativeTimeFormat(formatLocale(locale), { numeric: "auto" });
                        const weekFullFor = (slot: AdSlotId, week: number) => {
                          const usage = getPlacementWeekUsage(slot, week);
                          return usage.booked >= usage.cap;
                        };
                        // If the chosen week is full for this placement, use the first week with a spot.
                        const firstFreeIndex = weeks.findIndex((week) => !weekFullFor(placementSlot, week));
                        const weekIndex =
                          weekFullFor(placementSlot, weeks[placementWeekIndex] ?? weeks[0]) && firstFreeIndex >= 0
                            ? firstFreeIndex
                            : placementWeekIndex;
                        const weekStart = weeks[weekIndex] ?? weeks[0];
                        // Weeks the chosen length covers must all have a free spot.
                        const coveredWeeks = weeks.filter(
                          (week) => week >= weekStart && week < weekStart + placementDays * 86_400_000,
                        );
                        const weekFull = (slot: AdSlotId, week: number) => {
                          const usage = getPlacementWeekUsage(slot, week);
                          return usage.booked >= usage.cap;
                        };
                        const selectionFull = coveredWeeks.some((week) => weekFull(placementSlot, week));
                        const baseTotal = getPlacementTotal(adPricing[placementSlot], placementDays, placementPayment);
                        const linkedPromotion = promotions.find(
                          (promotion) =>
                            promotion.id === linkedPromotionId &&
                            promotion.storeId === storeId &&
                            promotion.approval === "approved",
                        );
                        // A chosen % or free delivery is enough; the short text is optional.
                        // "One product" also needs the product.
                        const targetProduct =
                          offerMode === "custom" && offerKind === "discount" && offerScope === "product"
                            ? menuProducts.find((product) => product.id === offerProductId)
                            : undefined;
                        const offerValid =
                          offerMode === "linked"
                            ? linkedPromotion !== undefined
                            : !(offerKind === "discount" && offerScope === "product" && !targetProduct);
                        // Better customer offer → cheaper ad (30% OFF → -30%, 25% → -20%, 20% → -10%).
                        const chosenKind = offerMode === "linked" && linkedPromotion ? linkedPromotion.kind : offerKind;
                        const chosenPercent =
                          offerMode === "linked" && linkedPromotion ? linkedPromotion.discountPercent : offerPercent;
                        const adDiscount = offerValid ? getOfferAdDiscount(chosenKind, chosenPercent) : 0;
                        const total = getPlacementTotal(adPricing[placementSlot], placementDays, placementPayment, adDiscount);
                        const otherCurrency = placementPayment === "pi" ? "omni" : "pi";
                        const otherTotal = getPlacementTotal(adPricing[placementSlot], placementDays, otherCurrency, adDiscount);
                        const formatAmount = (amount: number, currency: "pi" | "omni") =>
                          currency === "pi" ? `${amount} π` : `${amount} $OMNI`;
                        return (
                          <>
                            <fieldset className="flex flex-col gap-2">
                              <legend className="pb-1 text-xs font-semibold text-muted-foreground">
                                {t("ui.merchantView.1Placement")}
                              </legend>
                              {AD_SLOTS.map((slot) => {
                                const pricing = adPricing[slot];
                                const usage = getPlacementWeekUsage(slot, weekStart);
                                const selected = placementSlot === slot;
                                return (
                                  <button
                                    key={slot}
                                    type="button"
                                    aria-pressed={selected}
                                    onClick={() => setPlacementSlot(slot)}
                                    className={`flex items-start justify-between gap-2 rounded-xl border p-2.5 text-left ${
                                      selected ? "border-pi-violet-700 bg-pi-violet-50 ring-1 ring-pi-violet-700" : "border-border bg-card"
                                    }`}
                                  >
                                    <span className="min-w-0">
                                      <span className="block text-sm font-semibold">{t(`adSlots.${slot}.name`)}</span>
                                      <span className="block text-xs text-muted-foreground">{t(`adSlots.${slot}.about`)}</span>
                                    </span>
                                    <span className="shrink-0 text-right text-xs">
                                      <span className="block font-bold text-pi-violet-700">
                                        {pricing.pricePi7d} π · {pricing.priceOmni7d} $OMNI
                                      </span>
                                      <span className="block text-muted-foreground">{t("ui.merchantView.per7Days")}</span>
                                      <span
                                        className={`block font-medium ${usage.booked >= usage.cap ? "text-destructive" : "text-muted-foreground"}`}
                                      >
                                        {usage.booked >= usage.cap
                                          ? t("ui.merchantView.weekFull")
                                          : t("ui.merchantView.value1OfValue2SpotsFree", { value1: usage.cap - usage.booked, value2: usage.cap })}
                                      </span>
                                    </span>
                                  </button>
                                );
                              })}
                            </fieldset>

                            <fieldset className="flex flex-col gap-1">
                              <legend className="pb-1 text-xs font-semibold text-muted-foreground">
                                {t("ui.merchantView.2StartWeekSchedule")}
                              </legend>
                              <div className="grid grid-cols-3 gap-2">
                                {weeks.map((week, index) => {
                                  const full = weekFull(placementSlot, week);
                                  const usage = getPlacementWeekUsage(placementSlot, week);
                                  return (
                                    <button
                                      key={week}
                                      type="button"
                                      aria-pressed={weekIndex === index}
                                      disabled={full}
                                      onClick={() => setPlacementWeekIndex(index)}
                                      className={`rounded-xl border px-1.5 py-2 text-center text-xs disabled:cursor-not-allowed disabled:opacity-60 ${
                                        weekIndex === index && !full
                                          ? "border-pi-violet-700 bg-pi-violet-700 text-white"
                                          : "border-border bg-card"
                                      }`}
                                    >
                                      <span className="block font-semibold first-letter:uppercase">{weekName.format(index, "week")}</span>
                                      <span className="block">{formatDay(week)}</span>
                                      <span className="block font-medium">
                                        {full
                                          ? t("ui.merchantView.full")
                                          : t("ui.merchantView.value1Free", { value1: usage.cap - usage.booked })}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            </fieldset>

                            <div role="group" aria-label={t("ui.merchantView.3Length")} className="grid grid-cols-3 gap-2">
                              {PLACEMENT_DAYS.map((days) => (
                                <Button
                                  key={days}
                                  type="button"
                                  size="sm"
                                  variant={placementDays === days ? "default" : "outline"}
                                  aria-pressed={placementDays === days}
                                  onClick={() => setPlacementDays(days)}
                                  className="rounded-xl"
                                >
                                  {t("ui.merchantView.value1Days", { value1: days })}
                                </Button>
                              ))}
                            </div>
                            <div role="group" aria-label={t("ui.merchantView.4Payment")} className="grid grid-cols-2 gap-2">
                              {(["pi", "omni"] as const).map((method) => (
                                <Button
                                  key={method}
                                  type="button"
                                  size="sm"
                                  variant={placementPayment === method ? "default" : "outline"}
                                  aria-pressed={placementPayment === method}
                                  onClick={() => setPlacementPayment(method)}
                                  className="rounded-xl"
                                >
                                  {method === "pi" ? "Pi" : "$OMNI"}
                                </Button>
                              ))}
                            </div>

                            {(() => {
                              // Approved promotions of this store that can back the ad.
                              const linkable = promotions.filter(
                                (promotion) =>
                                  promotion.storeId === storeId &&
                                  promotion.approval === "approved" &&
                                  !promotion.id.startsWith(PLACEMENT_OFFER_PROMOTION_PREFIX),
                              );
                              return (
                                <fieldset className="flex flex-col gap-2 rounded-xl border border-pi-gold-400/60 bg-pi-gold-100/40 p-2.5">
                                  <legend className="px-1 text-xs font-semibold text-pi-violet-900">
                                    {t("merchant.placement.campaignOffer")}
                                  </legend>
                                  <p className="text-[11px] text-muted-foreground">
                                    {t("merchant.placement.offerHint")}
                                  </p>
                                  <div className="grid grid-cols-2 gap-2">
                                    {(["custom", "linked"] as const).map((mode) => (
                                      <Button
                                        key={mode}
                                        type="button"
                                        size="sm"
                                        variant={offerMode === mode ? "default" : "outline"}
                                        aria-pressed={offerMode === mode}
                                        onClick={() => setOfferMode(mode)}
                                        className="h-auto rounded-xl px-2 py-1.5 text-xs"
                                      >
                                        {mode === "custom" ? t("merchant.placement.defineOffer") : t("merchant.placement.usePromo")}
                                      </Button>
                                    ))}
                                  </div>
                                  {offerMode === "linked" ? (
                                    linkable.length === 0 ? (
                                      <p className="text-xs text-pi-gold-700">
                                        {t("merchant.placement.noPromos")}
                                      </p>
                                    ) : (
                                      <select
                                        value={linkedPromotionId}
                                        onChange={(event) => setLinkedPromotionId(event.target.value)}
                                        aria-label={t("ui.merchantView.linkedPromotion")}
                                        className="rounded-lg border border-border bg-background px-2 py-1.5 text-sm"
                                      >
                                        <option value="">{t("merchant.placement.choosePromo")}</option>
                                        {linkable.map((promotion) => (
                                          <option key={promotion.id} value={promotion.id}>
                                            {promotion.kind === "discount"
                                              ? `${promotion.discountPercent}% OFF`
                                              : t("customer.promotions.freeDelivery")}
                                            {" · "}
                                            {t(promotion.title)}
                                          </option>
                                        ))}
                                      </select>
                                    )
                                  ) : (
                                    <>
                                      <div className="grid grid-cols-5 gap-1">
                                        {PLACEMENT_DISCOUNT_OPTIONS.map((percent) => (
                                          <Button
                                            key={percent}
                                            type="button"
                                            size="sm"
                                            variant={offerKind === "discount" && offerPercent === percent ? "default" : "outline"}
                                            aria-pressed={offerKind === "discount" && offerPercent === percent}
                                            onClick={() => {
                                              setOfferKind("discount");
                                              setOfferPercent(percent);
                                            }}
                                            className="h-auto rounded-lg px-1 py-1.5 text-xs"
                                          >
                                            {percent}%
                                          </Button>
                                        ))}
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant={offerKind === "free_delivery" ? "default" : "outline"}
                                          aria-pressed={offerKind === "free_delivery"}
                                          onClick={() => setOfferKind("free_delivery")}
                                          className="h-auto rounded-lg px-1 py-1.5 text-[11px] leading-tight"
                                        >
                                          {t("customer.promotions.freeDelivery")}
                                        </Button>
                                      </div>
                                      {offerKind === "discount" && (
                                        <div className="flex flex-col gap-1.5">
                                          <div className="grid grid-cols-2 gap-2">
                                            {(["store", "product"] as const).map((scope) => (
                                              <Button
                                                key={scope}
                                                type="button"
                                                size="sm"
                                                variant={offerScope === scope ? "default" : "outline"}
                                                aria-pressed={offerScope === scope}
                                                onClick={() => setOfferScope(scope)}
                                                className="h-auto rounded-lg px-2 py-1.5 text-xs"
                                              >
                                                {scope === "store"
                                                  ? t("ui.merchantView.wholeStore")
                                                  : t("ui.merchantView.oneProduct")}
                                              </Button>
                                            ))}
                                          </div>
                                          {offerScope === "product" && (
                                            <select
                                              value={offerProductId}
                                              onChange={(event) => setOfferProductId(event.target.value)}
                                              aria-label={t("ui.merchantView.productOnOffer")}
                                              className="rounded-lg border border-border bg-background px-2 py-1.5 text-sm"
                                            >
                                              <option value="">{t("ui.merchantView.chooseAProduct")}</option>
                                              {menuProducts.map((product) => (
                                                <option key={product.id} value={product.id}>
                                                  {product.name} · π {product.price.toFixed(2)}
                                                </option>
                                              ))}
                                            </select>
                                          )}
                                        </div>
                                      )}
                                      <label className="text-xs font-medium">
                                        {t("merchant.placement.offerTextLabel")}{" "}
                                        <span className="font-normal text-muted-foreground">({t("ui.merchantView.optional")})</span>
                                        <input
                                          value={offerText}
                                          onChange={(event) => setOfferText(event.target.value)}
                                          maxLength={60}
                                          placeholder={t("merchant.placement.offerTextPlaceholder")}
                                          className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm font-normal"
                                        />
                                      </label>
                                    </>
                                  )}
                                </fieldset>
                              );
                            })()}

                            <div className="flex flex-col gap-0.5 rounded-xl bg-pi-violet-900 px-3 py-2 text-sm text-white">
                              <p className="flex items-center justify-between gap-2">
                                <span className="text-xs text-white/80">
                                  {t(`adSlots.${placementSlot}.name`)} · {placementDays} {t("ui.merchantView.days")}
                                </span>
                                <span className="shrink-0 font-bold text-pi-gold-400">
                                  {adDiscount > 0 && (
                                    <span className="mr-1 font-medium text-white/60 line-through">
                                      {formatAmount(baseTotal, placementPayment)}
                                    </span>
                                  )}
                                  {formatAmount(total, placementPayment)}
                                </span>
                              </p>
                              {adDiscount > 0 && (
                                <p className="text-[11px] font-semibold text-pi-gold-400">
                                  {t("ui.merchantView.value1ForOfferingValue2OFF", { value1: Math.round(adDiscount * 100), value2: chosenPercent })}
                                </p>
                              )}
                              <p className="text-[11px] text-white/70">
                                {t("ui.merchantView.equals")}{" "}
                                {formatAmount(otherTotal, otherCurrency)}
                              </p>
                            </div>
                            <p className="text-[11px] text-muted-foreground">
                              {t("ui.merchantView.offerBonus20OFF1025OFF")}
                            </p>
                            {placementPayment === "omni" && total > merchantOmniBalance && (
                              <p className="text-xs text-pi-gold-700">
                                {t("merchant.placement.omniInsufficient").replace("{balance}", String(merchantOmniBalance))}
                              </p>
                            )}
                            {offerValid && (() => {
                              const previewBadge =
                                (offerMode === "linked" && linkedPromotion ? linkedPromotion.kind : offerKind) === "discount"
                                  ? t("common.percentOff").replace(
                                      "{pct}",
                                      String(offerMode === "linked" && linkedPromotion ? linkedPromotion.discountPercent : offerPercent),
                                    )
                                  : t("customer.promotions.freeDelivery");
                              const previewText =
                                offerMode === "linked" && linkedPromotion ? t(linkedPromotion.title) : offerText.trim();
                              return (
                                <div className="flex flex-col gap-1">
                                  <p className="text-xs font-semibold text-muted-foreground">
                                    {t("merchant.placement.preview")} · {t(`adSlots.${placementSlot}.name`)}
                                  </p>
                                  <div className="relative overflow-hidden rounded-2xl bg-linear-to-br from-pi-violet-900 to-pi-violet-700 p-3 text-white shadow-md">
                                    <span className="inline-block rounded-full border border-pi-gold-400 bg-pi-violet-900/85 px-2.5 py-0.5 text-xs font-extrabold text-pi-gold-400">
                                      {previewBadge}
                                    </span>
                                    <p className="mt-2 line-clamp-1 text-base font-extrabold">
                                      {targetProduct
                                        ? targetProduct.name
                                        : previewText
                                          ? `${activeStore.name} · ${previewText}`
                                          : activeStore.name}
                                    </p>
                                    <p className="line-clamp-1 text-xs text-white/80">
                                      {targetProduct ? activeStore.name : storeTagline(activeStore, t)}
                                    </p>
                                  </div>
                                </div>
                              );
                            })()}
                            {!offerValid && (
                              <p className="text-xs text-pi-gold-700">
                                {t("merchant.placement.offerRequired")}
                              </p>
                            )}
                            {selectionFull && (
                              <p className="text-xs text-destructive">
                                {t("ui.merchantView.aWeekInThatPeriodIsFull")}
                              </p>
                            )}

                            <Button
                              type="button"
                              disabled={
                                !operationsReady ||
                                selectionFull ||
                                !offerValid ||
                                (placementPayment === "omni" && total > merchantOmniBalance)
                              }
                              onClick={() => {
                                // Paid with $OMNI: debit now (refunded by /admin if it rejects).
                                const chargeOmni = placementPayment === "omni";
                                if (chargeOmni) {
                                  const debit = adjustMerchantOmni(
                                    storeId,
                                    -Math.round(total),
                                    "ui.controlTowerView.featuredPositioning",
                                  );
                                  if (!debit.ok) {
                                    setPlacementMessage(
                                      t("merchant.placement.omniInsufficient").replace("{balance}", String(merchantOmniBalance)),
                                    );
                                    return;
                                  }
                                }
                                try {
                                  requestPlacement(storeId, {
                                    slot: placementSlot,
                                    weekStart,
                                    days: placementDays,
                                    paymentPreference: placementPayment,
                                    offer:
                                      offerMode === "linked" && linkedPromotion
                                        ? { kind: linkedPromotion.kind, text: linkedPromotion.title, promotionId: linkedPromotion.id }
                                        : offerKind === "discount"
                                          ? {
                                              kind: "discount",
                                              discountPercent: offerPercent,
                                              text: offerText.trim(),
                                              ...(targetProduct ? { targetProductId: targetProduct.id } : {}),
                                            }
                                          : { kind: "free_delivery", text: offerText.trim() },
                                    omniCharged: chargeOmni,
                                  });
                                  setPlacementMessage(
                                    chargeOmni
                                      ? t("merchant.placement.omniCharged").replace("{amount}", String(Math.round(total)))
                                      : t("merchant.placement.sent"),
                                  );
                                } catch (error) {
                                  // Not created: give the $OMNI back.
                                  if (chargeOmni) {
                                    adjustMerchantOmni(storeId, Math.round(total), "tower.ads.refund");
                                  }
                                  setPlacementMessage(
                                    error instanceof Error && error.message === "DUPLICATE_PLACEMENT"
                                      ? t("merchant.placement.duplicate")
                                      : t("merchant.placement.failed"),
                                  );
                                }
                              }}
                              className="w-full bg-pi-violet-700 text-white hover:bg-pi-violet-600"
                            >
                              {t("ui.merchantView.requestFeaturedPlacement")}
                            </Button>
                          </>
                        );
                      })()}
                    </>
                  )}
                  {placementMessage && (
                    <p role="status" className="text-xs font-medium text-pi-violet-700">
                      {placementMessage}
                    </p>
                  )}
                  <p className="text-xs text-muted-foreground">
                    {t("ui.merchantView.demoNothingIsChargedYetTheRequest")}
                  </p>
                  <button
                    type="button"
                    onClick={openHelp}
                    className="w-fit text-left text-xs font-medium text-pi-violet-700 underline-offset-2 hover:underline"
                  >
                    {t("ui.merchantView.operationalQuestionAboutYourCampaignWriteTo")}
                  </button>
                  </div>
                  )}
                </section>
              );
            })()}

            {/* Sección 3: Detalle Financiero y Liquidaciones */}
            <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
              <button
                type="button"
                aria-expanded={openOwnerSection === "financials"}
                onClick={() =>
                  setOpenOwnerSection((current) =>
                    current === "financials" ? null : "financials",
                  )
                }
                className="flex w-full items-center justify-between gap-3 p-4 text-left hover:bg-pi-violet-100/40"
              >
                <span className="flex items-center gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-pi-violet-100 text-pi-violet-700">
                    <CircleDollarSign className="size-5" aria-hidden="true" />
                  </span>
                  <span>
                    <span className="block font-bold">
                      {t("ui.merchantView.financialDetailsSettlements")}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {t("ui.merchantView.accumulatedNetOperationalStatusPartnerLevel")}
                    </span>
                  </span>
                </span>
                <ChevronDown
                  className={`size-5 shrink-0 text-pi-violet-700 transition-transform ${
                    openOwnerSection === "financials" ? "rotate-180" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>
              {openOwnerSection === "financials" && (
                <div className="flex flex-col gap-4 border-t border-border p-4">
                  <div className="grid grid-cols-2 gap-3">
                    <Metric label={t("merchant.todayNet")} value={<Price amount={todayNetIncome} className="text-base" />} Icon={CircleDollarSign} />
                    <Metric label={t("merchant.totalNet")} value={<Price amount={totalNet} className="text-base" />} Icon={Wallet} />
                    <Metric label={t("merchant.totalOrders")} value={inStoreOrders.length} Icon={Truck} />
                    <Metric label={t("merchant.completedOrders")} value={deliveredOrders.length} Icon={Check} />
                  </div>
                  <div className="flex flex-col gap-2">
                    <h3 className="text-sm font-bold">{t("merchant.currentStatus")}</h3>
                    <div className="grid grid-cols-3 gap-2">
                      <Metric
                        label={t("merchant.cancelledCount")}
                        value={cancellationCount}
                        Icon={PackageX}
                      />
                      <Metric
                        label={t("merchant.delayedCount")}
                        value={delayedOrderCount}
                        Icon={AlarmClock}
                      />
                      <Metric label={t("merchant.rating")} value="—" Icon={Star} />
                    </div>
                    <p className="text-xs text-muted-foreground">{t("merchant.noRatings")}</p>
                  </div>
                  <div className="flex flex-col gap-2 rounded-xl border border-border bg-pi-violet-50 p-3">
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="flex items-center gap-2 text-sm font-bold">
                        <Trophy className="size-4 text-pi-gold-400" aria-hidden="true" />
                        {t("merchant.partnerLevel")}
                      </h3>
                      <span className="rounded-full bg-pi-violet-100 px-2.5 py-1 text-xs font-semibold text-pi-violet-700">
                        {t(`merchant.level.${partnerLevel}`)}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {t("merchant.levelProgress").replace("{count}", String(deliveredCount))}
                    </p>
                    <div
                      role="progressbar"
                      aria-label={t("merchant.partnerLevel")}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(levelProgress)}
                      className="h-2 overflow-hidden rounded-full bg-white"
                    >
                      <div
                        className="h-full rounded-full bg-pi-violet-700 transition-[width]"
                        style={{ width: `${levelProgress}%` }}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {nextLevelTarget === null
                        ? t("merchant.maxLevel")
                        : t("merchant.levelRemaining").replace(
                            "{count}",
                            String(nextLevelTarget - deliveredCount),
                          )}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {t("merchant.levelThresholds")}
                    </p>
                  </div>
                </div>
              )}
            </section>
          </div>
        </section>
      )}

      {tab === "store" && !page && (
        <section className="flex flex-col gap-4">
          <SectionHeader title={t("merchant.storeTabTitle")} description={t("merchant.storeTabDescription")} />
          {isOwnStore ? <OwnStoreForm storeId={storeId} state={ownStore} onMap={() => nav.open("store/map")} /> : (
          <form onSubmit={saveStoreDetails} className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
            <h3 className="font-bold">{t("merchant.storeDetails")}</h3>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t("merchant.storeName")}
              <input
                required
                maxLength={80}
                value={storeForm.name}
                onChange={(event) => setStoreForm((current) => ({ ...current, name: event.target.value }))}
                className="rounded-lg border border-border bg-background px-3 py-2"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t("merchant.storeDescription")}
              <input
                required
                maxLength={80}
                value={storeForm.tagline}
                onChange={(event) => setStoreForm((current) => ({ ...current, tagline: event.target.value }))}
                className="rounded-lg border border-border bg-background px-3 py-2"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t("merchant.estimatedTime")}
              <input
                required
                maxLength={80}
                value={storeForm.eta}
                onChange={(event) => setStoreForm((current) => ({ ...current, eta: event.target.value }))}
                className="rounded-lg border border-border bg-background px-3 py-2"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium">
              {t("merchant.address")}
              <textarea
                required
                maxLength={160}
                rows={2}
                value={storeForm.address}
                onChange={(event) => setStoreForm((current) => ({ ...current, address: event.target.value }))}
                className="resize-y rounded-lg border border-border bg-background px-3 py-2"
              />
            </label>
            <Button
              type="button"
              variant="outline"
              disabled={!operationsReady}
              onClick={() => nav.open("store/map")}
              className={`h-auto min-h-11 w-full whitespace-normal font-semibold ${
                activeStore?.pickupPoint
                  ? "border-pi-violet-700/40 text-pi-violet-700"
                  : "border-pi-gold-400 bg-pi-gold-100 text-pi-violet-900"
              }`}
            >
              {activeStore?.pickupPoint
                ? <Check className="size-4" aria-hidden="true" />
                : <MapPin className="size-4" aria-hidden="true" />}
              {t(activeStore?.pickupPoint ? "customer.point.confirmed" : "customer.point.mark")}
            </Button>
            {storeFormError && <p role="alert" className="text-sm text-destructive">{t("merchant.invalidStoreDetails")}</p>}
            {storeSaved && !operationsStorageError && (
              <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
                <Check className="size-4" aria-hidden="true" />
                {t("merchant.storeSaved")}
              </p>
            )}
            <Button type="submit" disabled={!operationsReady}>
              <Save className="size-4" aria-hidden="true" />
              {t("merchant.saveStoreDetails")}
            </Button>
          </form>
          )}
          <ul className="overflow-hidden rounded-2xl border border-border bg-card">
            {(
              [
                ["store/hours", hoursTitle, Clock3],
                ["store/team", t("merchant.teamTitle"), Users],
                ["store/account", t("merchant.personalPreferences"), Globe],
              ] as const
            ).map(([id, label, Icon]) => (
              <li key={id} className="border-b border-border last:border-0">
                <button
                  type="button"
                  onClick={() => nav.open(id)}
                  className="flex min-h-14 w-full items-center gap-3 px-4 text-start font-medium hover:bg-pi-violet-50"
                >
                  <Icon className="size-5 shrink-0 text-pi-violet-700" aria-hidden="true" />
                  <span className="min-w-0 flex-1">{label}</span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground rtl:-scale-x-100" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Sheet open={nav.top === "store/map"} onOpenChange={(open) => !open && nav.close("store/map")}>
        <SheetContent
          side="bottom"
          closeLabel={t("picker.close")}
          className="mx-auto h-[92dvh] max-w-md gap-3 rounded-t-3xl p-4 pb-[calc(1rem+var(--omni-bottom-safe))]"
        >
          <SheetHeader className="flex-row items-center gap-3 p-0 pr-8 text-left">
            <OmniBackButton />
            <SheetTitle className="min-w-0 text-pi-violet-700">{t("customer.point.mark")}</SheetTitle>
          </SheetHeader>
          <LocationPicker
            address={(isOwnStore ? ownStore.form?.address ?? "" : storeForm.address).trim()}
            initial={isOwnStore ? ownStore.form?.coordinates ?? null : activeStore?.pickupPoint ?? activeStore?.coordinates ?? null}
            onConfirm={savePickupPoint}
          />
        </SheetContent>
      </Sheet>

      <NavigationPrompts exitText={t("nav.exitStore")} />

      <nav
        aria-label={t("merchant.navigation")}
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card pb-[var(--omni-bottom-safe)]"
      >
        <ul className={`mx-auto grid max-w-md gap-1 px-2 py-1.5 max-[359px]:gap-0 max-[359px]:px-0.5 ${
          visibleTabs.length === 1 ? "grid-cols-1" : "grid-cols-5"
        }`}>
          {visibleTabs.map(({ id, labelKey, Icon }) => (
            <li key={id}>
              <button
                type="button"
                onClick={() => nav.reset(id === rootTab ? null : id)}
                aria-current={tab === id ? "page" : undefined}
                className={`flex min-h-14 w-full flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-semibold ${
                  tab === id ? "bg-pi-violet-700 text-white" : "text-muted-foreground hover:bg-pi-violet-100"
                }`}
              >
                <Icon className="size-5" aria-hidden="true" />
                <span className="max-w-full text-center leading-none hyphens-auto [hyphenate-limit-chars:11] [overflow-wrap:anywhere]">{t(labelKey)}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
