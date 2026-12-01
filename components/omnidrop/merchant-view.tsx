"use client";

import React, { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  AlarmClock,
  BadgeCheck,
  Bell,
  Check,
  ChefHat,
  ChevronDown,
  CircleDollarSign,
  CircleHelp,
  Clock3,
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
import { DeliveryEstimateNotice } from "@/components/omnidrop/order-card";
import { SupportTicketList } from "@/components/omnidrop/support-ticket-list";
import { OrderSettlement } from "@/components/omnidrop/order-settlement";
import { Price } from "@/components/omnidrop/price";
import { StatusBadge } from "@/components/omnidrop/status-badge";
import {
  AD_SLOTS,
  PLACEMENT_DAYS,
  getPlacementTotal,
  placementWeekOptions,
  useMerchantOperations,
  type AdSlotId,
  type MerchantPromotionKind,
  type PlacementDays,
} from "@/contexts/merchant-operations-context";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import { useRiderOperations } from "@/contexts/rider-operations-context";
import { useSubAccounts } from "@/contexts/subaccount-context";
import { useTranslation } from "@/lib/i18n";
import {
  DEFAULT_PREP_TIME_MINUTES,
  MAX_PREP_DELAY_MINUTES,
  PREP_DELAY_STEP_MINUTES,
  PREP_TIME_OPTIONS,
  getPrepTimeLabel,
  STORES,
  decodeItems,
  getOnTimeDeadline,
  getPrepEstimate,
  type Order,
  type Product,
  type Store as StoreModel,
} from "@/lib/omnidrop/data";
import { calculateOrderFinancials } from "@/lib/omnidrop/financials";
import { PeriodAnalyticsPanel, buildPeriodAnalytics } from "@/components/omnidrop/control-tower-view";
import { useOmnidrop } from "@/lib/omnidrop/store";

type MerchantTab = "orders" | "menu" | "promos" | "dashboard" | "store";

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

/** Store help categories; each becomes a ticket in /admin. */
type MerchantHelpCategoryId = "order" | "rider" | "payments" | "app";
const MERCHANT_HELP_CATEGORIES: {
  id: MerchantHelpCategoryId;
  label: string;
  labelEn: string;
  issue: string;
  details: string;
}[] = [
  {
    id: "order",
    label: "Pedido",
    labelEn: "Order",
    issue: "Problema con un pedido",
    details: "El comercio reporta un problema con un pedido.",
  },
  {
    id: "rider",
    label: "Rider",
    labelEn: "Rider",
    issue: "Problema con un rider",
    details: "El comercio reporta un problema con un rider (retiro, trato o demora).",
  },
  {
    id: "payments",
    label: "Pagos",
    labelEn: "Payments",
    issue: "Consulta de pagos o comisiones",
    details: "El comercio consulta sobre pagos en Pi, comisiones o $OMNI.",
  },
  {
    id: "app",
    label: "App",
    labelEn: "App",
    issue: "Falla en la app",
    details: "El comercio reporta una falla en la app.",
  },
];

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
  counterMode,
  language,
  t,
}: {
  order: Order;
  products: Product[];
  store: StoreModel;
  onAccept: (prepTimeMinutes: number) => void;
  onMarkReady: () => void;
  /** Reports a +10 min kitchen delay; returns an error text or null. */
  onAddDelay: () => string | null;
  onCancel: (reason: string) => string | null;
  counterMode: boolean;
  language: "es" | "en";
  t: (key: string) => string;
}) {
  const [cancelReason, setCancelReason] = useState("");
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [prepChoice, setPrepChoice] = useState<number>(DEFAULT_PREP_TIME_MINUTES);
  const [delayError, setDelayError] = useState<string | null>(null);
  const prepEstimate = getPrepEstimate(order);
  // What riders reported about this order: store closed or delayed (Help
  // Center ticket or store-problem incident) and a release before pickup.
  const { supportTickets } = useOmnidrop();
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
          ticket.category === "Comercio",
      )
      .map((ticket) => ticket.createdAt),
  ].sort((a, b) => b - a);
  const releasedByRider =
    order.status === "ready" &&
    !order.claimed &&
    (order.previousRiderAssignments?.length ?? 0) > 0;
  const formatReportTime = (at: number) =>
    new Date(at).toLocaleTimeString(language === "es" ? "es-AR" : "en-US", {
      hour: "2-digit",
      minute: "2-digit",
    });
  const delayAtLimit =
    (order.prepDelayMinutes ?? 0) + PREP_DELAY_STEP_MINUTES > MAX_PREP_DELAY_MINUTES;
  const formatClock = (at: number) =>
    new Date(at).toLocaleTimeString(language === "es" ? "es-AR" : "en-US", {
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
            #{order.id}
          </h4>
          <p className="mt-1 truncate text-sm text-muted-foreground">{store.name}</p>
        </div>
        <StatusBadge status={order.status} />
      </header>

      <ul className="flex flex-col gap-1 border-t border-border pt-3 text-sm">
        {lines.map((line) => (
          <li key={line.productId} className="flex items-center justify-between gap-3">
            <span className="min-w-0 truncate">
              <span className="font-semibold tabular-nums">{line.qty}x</span>{" "}
              {line.productId.startsWith("custom-")
                ? line.name
                : t(`customer.catalog.products.${line.productId}.name`)}
            </span>
            {!counterMode && <Price amount={line.price * line.qty} className="text-sm" />}
          </li>
        ))}
      </ul>

      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <MapPin className="size-4 shrink-0" aria-hidden="true" />
        <span className="truncate">{order.address}</span>
      </p>

      {(storeReports.length > 0 || order.delayed === true || releasedByRider) && (
        <div
          role="status"
          className="flex flex-col gap-1 rounded-xl border border-pi-gold-400 bg-pi-gold-100 px-3 py-2 text-xs text-pi-gold-700"
        >
          {storeReports.length > 0 && (
            <p className="font-semibold">
              {language === "es"
                ? `⚠️ Un rider reportó comercio cerrado o demora (${formatReportTime(storeReports[0])}).`
                : `⚠️ A rider reported the store closed or delayed (${formatReportTime(storeReports[0])}).`}
            </p>
          )}
          {releasedByRider && (
            <p>
              {language === "es"
                ? "El rider liberó el pedido: vuelve a estar disponible para otro rider."
                : "The rider released the order: it is available to another rider again."}
            </p>
          )}
          {order.delayed === true ? (
            <p>
              {language === "es"
                ? "Quedó marcado como demorado: este pedido no suma el premio de puntualidad ($OMNI)."
                : "Marked as delayed: this order does not earn the on-time reward ($OMNI)."}
            </p>
          ) : (
            storeReports.length > 0 && (
              <p>
                {language === "es"
                  ? "Todavía no quedó marcado como demorado. Si el rider espera 4 min y lo libera, se marca."
                  : "Not marked as delayed yet. If the rider waits 4 min and releases it, it will be."}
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
              {language === "es" ? "Sin código QR" : "No QR code"}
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
                {language === "es"
                  ? "Este pedido no tiene PIN de retiro y no puede retirarse."
                  : "This order has no pickup PIN and cannot be picked up."}
              </p>
            )}
          </div>
        </div>
      )}

      {!counterMode && <OrderSettlement order={order} role="merchant" />}

      {(order.status === "new" || order.status === "preparing" || order.status === "ready") && (
        <DeliveryEstimateNotice order={order} compact />
      )}

      {order.status === "new" && (
        <div className="flex flex-col gap-2">
          <p className="text-xs font-semibold text-muted-foreground">
            {language === "es" ? "Tiempo estimado de preparación" : "Estimated preparation time"}
          </p>
          <div
            className="grid grid-cols-3 gap-1 rounded-2xl bg-secondary p-1"
            role="radiogroup"
            aria-label={language === "es" ? "Tiempo de preparación" : "Preparation time"}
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
                {getPrepTimeLabel(minutes, language)}
              </button>
            ))}
          </div>
          <Button type="button" onClick={() => onAccept(prepChoice)} className="w-full">
            <Check className="size-4" aria-hidden="true" />
            {t("merchant.accept")} · {getPrepTimeLabel(prepChoice, language)}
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
                {language === "es"
                  ? `Listo aprox. ${formatClock(prepEstimate.readyAt)} · ${prepEstimate.totalMinutes} min`
                  : `Ready approx. ${formatClock(prepEstimate.readyAt)} · ${prepEstimate.totalMinutes} min`}
              </p>
              {prepEstimate.delayMinutes > 0 && (
                <p className="text-xs">
                  {language === "es"
                    ? `Incluye demora en cocina de +${prepEstimate.delayMinutes} min.`
                    : `Includes a +${prepEstimate.delayMinutes} min kitchen delay.`}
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
            {language === "es"
              ? `+${PREP_DELAY_STEP_MINUTES} min Demora`
              : `+${PREP_DELAY_STEP_MINUTES} min Delay`}
          </Button>
          {(delayError || delayAtLimit) && (
            <p role={delayError ? "alert" : "status"} className="text-xs text-muted-foreground">
              {delayError ??
                (language === "es"
                  ? `Llegaste al máximo de ${MAX_PREP_DELAY_MINUTES} min de demora.`
                  : `Maximum delay of ${MAX_PREP_DELAY_MINUTES} min reached.`)}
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
            {language === "es" ? "Motivo de cancelación" : "Cancellation reason"}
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
              {language === "es" ? "Seleccioná el motivo" : "Select a reason"}
            </option>
            <option value={language === "es" ? "Sin stock" : "Out of stock"}>
              {language === "es" ? "Sin stock" : "Out of stock"}
            </option>
            <option value={language === "es" ? "Local cerrado" : "Store closed"}>
              {language === "es" ? "Local cerrado" : "Store closed"}
            </option>
            <option value={language === "es" ? "Demora excesiva" : "Excessive delay"}>
              {language === "es" ? "Demora excesiva" : "Excessive delay"}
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
            {language === "es" ? "Cancelar pedido" : "Cancel order"}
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
    createSupportTicket,
    supportTickets,
  } = useOmnidrop();
  const {
    products,
    promotions,
    ready: operationsReady,
    storageError: operationsStorageError,
    addProduct,
    setProductInStock,
    addPromotion,
    updateStoreDetails,
    getStoreDetails,
    isProductInStock,
    getStorePause,
    pauseStore,
    resumeStore,
    isStoreClosed,
    closeStore,
    openStore,
    placementRequests,
    requestPlacement,
    getPlacementFeaturedUntil,
    adPricing,
    getPlacementWeekUsage,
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
    merchantPreviewMode: merchantView,
    setMerchantPreviewMode,
    previewAccess,
  } = useSubAccounts();
  const { language, t } = useTranslation();
  const [storeId, setStoreId] = useState(STORES[0].id);
  const [tab, setTab] = useState<MerchantTab>("dashboard");
  const [productName, setProductName] = useState("");
  const [productUnit, setProductUnit] = useState("");
  const [productPrice, setProductPrice] = useState("");
  const [productFormError, setProductFormError] = useState(false);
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
  const [merchantHelpOpen, setMerchantHelpOpen] = useState(false);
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
  const [placementPayment, setPlacementPayment] = useState<"pi" | "omni">("pi");
  const [placementMessage, setPlacementMessage] = useState<string | null>(null);
  const [openOwnerSection, setOpenOwnerSection] = useState<
    "analytics" | "omni" | "financials" | null
  >("analytics");
  const [openCounterQueue, setOpenCounterQueue] = useState<
    "new" | "preparing" | "ready" | null
  >("new");

  const stores = STORES.flatMap((baseStore) => {
    const store = getStoreDetails(baseStore.id);
    return store ? [store] : [];
  });
  const activeStore = getStoreDetails(storeId) ?? stores[0];
  const inStoreOrders = useMemo(
    () => orders
      .filter((order) => order.storeId === storeId)
      .sort((a, b) => b.createdAt - a.createdAt),
    [orders, storeId],
  );
  // "Mis reclamos": tickets this store sent to Support.
  const merchantTickets = supportTickets.filter(
    (ticket) => ticket.source === "merchant" && ticket.storeId === storeId,
  );
  const newOrders = inStoreOrders.filter((order) => order.status === "new");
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
  // "Hoy" (last 24 h): same calculation as /admin (simulated base shift + live orders).
  const todayAnalytics = buildPeriodAnalytics({
    storeIds: [storeId],
    orders,
    period: "today",
    commissionPercent: config.platformCommissionPercent,
    getFinancials: (order) => calculateOrderFinancials(order, config, products),
    locale: language === "es" ? "es-AR" : "en-US",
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
  const menuProducts = products.filter((product) => product.storeId === storeId);
  const storePromotions = promotions.filter((promotion) => promotion.storeId === storeId);
  const visibleTabs =
    merchantView === "counter"
      ? MERCHANT_TABS.filter(({ id }) => id === "orders")
      : MERCHANT_TABS;
  const isEmployeeAccount =
    previewAccess?.module === "merchant" &&
    previewAccess.accessLevel === "employee";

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

  useEffect(() => {
    setTab(merchantView === "counter" ? "orders" : "dashboard");
  }, [merchantView]);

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
      addProduct({
        storeId,
        name: productName,
        unit: productUnit,
        price: parsedPrice,
      });
      setProductName("");
      setProductUnit("");
      setProductPrice("");
      setProductFormError(false);
    } catch (error) {
      console.error("Could not add merchant product:", error);
      setProductFormError(true);
    }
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

  /** Sends a categorized ticket (Pedido, Rider, Pagos, App) for this store. */
  function requestMerchantHelp(categoryId: MerchantHelpCategoryId) {
    const category = MERCHANT_HELP_CATEGORIES.find((item) => item.id === categoryId);
    if (!category) return;
    const extra = merchantHelpDetails.trim();
    const result = createSupportTicket({
      source: "merchant",
      category: category.label,
      issue: category.issue,
      details: (extra ? `${category.details} · Comercio: ${extra}` : category.details).slice(0, 500),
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
        ? language === "es"
          ? "Bonificación de comisión"
          : "Commission bonus"
        : language === "es"
          ? "Destacar local en portada"
          : "Feature store on home";
    const result = redeemOmniTokens({
      roleKey: merchantRoleKey,
      amount,
      rewardType,
      label,
    });
    setOmniRewardMessage(
      result.ok
        ? language === "es"
          ? "Canje aplicado."
          : "Reward redeemed."
        : language === "es"
          ? "No se pudo canjear."
          : result.message ?? "Could not redeem reward.",
    );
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
    setTab(view === "counter" ? "orders" : "dashboard");
  }

  function reportKitchenDelay(orderId: string) {
    const result = addPrepDelay(orderId, `merchant_${storeId}`);
    if (result.ok) return null;
    return language === "es"
      ? "No se pudo registrar la demora (solo mientras se prepara, hasta 60 min)."
      : result.message ?? "Could not record the delay.";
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
          sectionOrders.map((order) => (
            <MerchantOrderCard
              key={order.id}
              order={order}
              products={products}
              store={activeStore}
              onAccept={(minutes) => acceptOrder(order.id, minutes)}
              onAddDelay={() => reportKitchenDelay(order.id)}
              onMarkReady={() => markReady(order.id)}
              onCancel={(reason) => {
                const result = cancelOrder(
                  order.id,
                  reason,
                  `merchant_${storeId}`,
                );
                return result.ok
                  ? null
                  : language === "es"
                    ? "No se pudo cancelar el pedido."
                    : result.message ?? "Could not cancel order.";
              }}
              counterMode={merchantView === "counter"}
              language={language}
              t={t}
            />
          ))
        )}
      </section>
    );
  }

  if (!activeStore) {
    return <p role="status" className="py-12 text-center text-muted-foreground">{t("merchant.noStores")}</p>;
  }

  return (
    <div className="flex flex-col gap-5">
      {(operationsStorageError || configStorageError) && (
        <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {operationsStorageError ? t("merchant.storageError") : t("merchant.configError")}
        </p>
      )}

      {!isActorActive(storeId) && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-2xl border border-pi-gold-400/60 bg-pi-gold-100 px-3 py-2.5 text-sm text-pi-violet-900"
        >
          <Store className="size-4 shrink-0 text-pi-violet-700" aria-hidden="true" />
          <p>{t("merchant.closedNotice")}</p>
        </div>
      )}

      {otherStoresWithNewOrders.length > 0 && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-col gap-2 rounded-2xl border border-pi-violet-700/30 bg-pi-violet-700/10 px-3 py-2.5 text-sm"
        >
          <p className="flex items-center gap-2 font-semibold text-pi-violet-700">
            <Bell className="size-4 shrink-0 animate-pulse" aria-hidden="true" />
            {language === "es"
              ? "Hay pedidos nuevos en otro local"
              : "New orders in another store"}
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
                {language === "es" ? `Ver ${store.name}` : `Open ${store.name}`}
                <span className="rounded-full bg-pi-violet-700 px-1.5 text-[11px] font-bold text-white">
                  {newOrderCountByStore[store.id]}
                </span>
              </Button>
            ))}
          </div>
        </div>
      )}

      <header className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <Store className="size-5 text-pi-violet-700" aria-hidden="true" />
          <label className="sr-only" htmlFor="merchant-store-select">{t("merchant.activeStore")}</label>
          <select
            id="merchant-store-select"
            value={storeId}
            onChange={(event) => {
              setStoreId(event.target.value);
              setHelpResult(null);
            }}
            className="min-w-0 flex-1 rounded-2xl border border-border bg-card px-3 py-2.5 text-base font-semibold shadow-xs"
          >
            {stores.map((store) => {
              const pending = newOrderCountByStore[store.id] ?? 0;
              return (
                <option key={store.id} value={store.id}>
                  {pending > 0
                    ? `${store.name} · ${pending} ${
                        language === "es"
                          ? pending === 1 ? "nuevo" : "nuevos"
                          : "new"
                      }`
                    : store.name}
                </option>
              );
            })}
          </select>
          {(newOrderCountByStore[storeId] ?? 0) > 0 && (
            <span
              className="flex size-6 shrink-0 items-center justify-center rounded-full bg-pi-violet-700 text-xs font-bold text-white"
              aria-label={
                language === "es"
                  ? `${newOrderCountByStore[storeId]} pedidos nuevos en este local`
                  : `${newOrderCountByStore[storeId]} new orders in this store`
              }
            >
              {newOrderCountByStore[storeId]}
            </span>
          )}
          {activeStore.kycVerified && (
            <span className="flex shrink-0 items-center gap-1 rounded-full border border-pi-gold-400/60 bg-pi-gold-400/20 px-2.5 py-1 text-[10px] font-semibold text-pi-violet-900">
              <BadgeCheck className="size-3.5 text-pi-violet-700" aria-hidden="true" />
              {language === "es" ? "Verificado KYC" : "KYC Verified"}
            </span>
          )}
          {merchantView === "owner" && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setMerchantHelpOpen((open) => !open);
                setHelpResult(null);
              }}
              aria-expanded={merchantHelpOpen}
              className="shrink-0 gap-1.5 rounded-xl px-2.5"
            >
              <CircleHelp className="size-4 text-pi-violet-700" aria-hidden="true" />
              {t("merchant.help")}
            </Button>
          )}
        </div>
        {!isEmployeeAccount && (
          <div
            role="group"
            aria-label={t("merchant.previewView")}
            className="grid grid-cols-2 gap-2"
          >
            <Button
              type="button"
              size="sm"
              variant={merchantView === "owner" ? "default" : "outline"}
              onClick={() => switchMerchantView("owner")}
              className={
                merchantView === "owner"
                  ? "rounded-xl bg-pi-violet-700 text-white hover:bg-pi-violet-600"
                  : "rounded-xl"
              }
            >
              <Store className="size-4" aria-hidden="true" />
              {t("merchant.ownerView")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={merchantView === "counter" ? "default" : "outline"}
              onClick={() => switchMerchantView("counter")}
              className={
                merchantView === "counter"
                  ? "rounded-xl bg-pi-violet-700 text-white hover:bg-pi-violet-600"
                  : "rounded-xl"
              }
            >
              <Users className="size-4" aria-hidden="true" />
              {merchantEmployeeUsername
                ? `${t("merchant.counterView")} (${merchantEmployeeUsername})`
                : t("merchant.counterView")}
            </Button>
          </div>
        )}
        {(() => {
          // Store status chosen by the merchant: Open, Paused by demand
          // (15/30 min or manual) or Closed. Paused and Closed stop new orders
          // in Customer and at checkout; accepted orders continue. The Admin
          // suspension (closedNotice above) is separate and only Admin lifts it.
          const pause = getStorePause(storeId);
          const closed = isStoreClosed(storeId);
          const status: "open" | "paused" | "closed" = closed ? "closed" : pause ? "paused" : "open";
          const es = language === "es";
          const statusLabels = {
            open: es ? "Abierto" : "Open",
            paused: es ? "Pausado por demanda" : "Paused (demand)",
            closed: es ? "Cerrado" : "Closed",
          };
          const tone =
            status === "open"
              ? "border-border bg-card"
              : status === "paused"
                ? "border-pi-gold-400 bg-pi-gold-100"
                : "border-pi-violet-700/30 bg-pi-violet-100";
          return (
            <section
              aria-labelledby="merchant-store-status"
              className={`flex flex-col gap-3 rounded-2xl border px-4 py-3 shadow-sm ${tone}`}
            >
              <div>
                <h3 id="merchant-store-status" className="font-semibold text-pi-violet-900">
                  {es ? "Estado del local" : "Store status"}
                </h3>
                <p role="status" className="text-xs text-muted-foreground">
                  {status === "open"
                    ? es
                      ? "Recibís pedidos nuevos."
                      : "You are taking new orders."
                    : status === "closed"
                      ? es
                        ? "Cerrado: no aparecés disponible ni recibís pedidos nuevos hasta que abras."
                        : "Closed: you are not available and get no new orders until you open."
                      : pause?.until === null
                        ? es
                          ? "Pausado: sin pedidos nuevos hasta que reanudes."
                          : "Paused: no new orders until you resume."
                        : es
                          ? `Pausado: sin pedidos nuevos hasta las ${new Date(pause?.until ?? 0).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })}.`
                          : `Paused: no new orders until ${new Date(pause?.until ?? 0).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}.`}
                  {status !== "open" &&
                    (es ? " Los pedidos ya aceptados siguen su curso." : " Orders already accepted continue.")}
                </p>
              </div>
              <div role="group" aria-label={es ? "Estado del local" : "Store status"} className="grid grid-cols-3 gap-1 rounded-xl bg-white/70 p-1">
                {(["open", "paused", "closed"] as const).map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={status === option}
                    disabled={!operationsReady}
                    onClick={() => {
                      if (option === "open") openStore(storeId);
                      // Paused starts as manual; 15/30 min shortcuts below.
                      if (option === "paused" && status !== "paused") {
                        openStore(storeId);
                        pauseStore(storeId, null);
                      }
                      if (option === "closed") closeStore(storeId);
                    }}
                    className={`min-h-10 rounded-lg px-1 text-xs font-semibold leading-tight transition-colors disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pi-violet-700 ${
                      status === option
                        ? "bg-pi-violet-700 text-white shadow-sm"
                        : "text-pi-violet-700 hover:bg-pi-violet-50"
                    }`}
                  >
                    {statusLabels[option]}
                  </button>
                ))}
              </div>
              {status === "paused" && (
                <div className="grid grid-cols-3 gap-2">
                  {([15, 30, null] as const).map((minutes) => (
                    <Button
                      key={String(minutes)}
                      type="button"
                      size="sm"
                      variant={pause?.until === null && minutes === null ? "default" : "outline"}
                      disabled={!operationsReady}
                      onClick={() => pauseStore(storeId, minutes)}
                      className="rounded-xl"
                    >
                      {minutes === null ? (es ? "Manual" : "Manual") : `${minutes} min`}
                    </Button>
                  ))}
                </div>
              )}
              {status !== "open" && (
                <Button
                  type="button"
                  disabled={!operationsReady}
                  onClick={() => (status === "paused" ? resumeStore(storeId) : openStore(storeId))}
                  className="w-full bg-pi-violet-700 text-white hover:bg-pi-violet-600"
                >
                  {status === "paused"
                    ? es ? "Reanudar recepción de pedidos" : "Resume taking orders"
                    : es ? "Abrir el local" : "Open the store"}
                </Button>
              )}
            </section>
          );
        })()}
        {merchantView === "owner" && merchantHelpOpen && (
          <section
            aria-labelledby="merchant-help-title"
            className="flex flex-col gap-3 rounded-2xl border border-pi-violet-700/30 bg-card p-4"
          >
            <div className="flex items-start justify-between gap-2">
              <h3 id="merchant-help-title" className="text-sm font-bold text-pi-violet-700">
                {language === "es" ? "Ayuda para tu local" : "Help for your store"}
              </h3>
              <button
                type="button"
                onClick={() => setMerchantHelpOpen(false)}
                className="text-xs font-semibold text-muted-foreground underline underline-offset-2"
              >
                {language === "es" ? "Cerrar" : "Close"}
              </button>
            </div>
            {inStoreOrders.length > 0 && (
              <label className="flex flex-col gap-1 text-xs font-semibold">
                {language === "es" ? "Pedido relacionado (opcional)" : "Related order (optional)"}
                <select
                  value={merchantHelpOrderId}
                  onChange={(event) => setMerchantHelpOrderId(event.target.value)}
                  className="rounded-lg border border-border bg-background px-3 py-2 text-sm font-normal"
                >
                  <option value="">{language === "es" ? "Sin pedido" : "No order"}</option>
                  {inStoreOrders.slice(0, 15).map((order) => (
                    <option key={order.id} value={order.id}>
                      {order.id} · {t(`status.${order.status}`)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="flex flex-col gap-1 text-xs font-semibold">
              {language === "es" ? "Contanos más (opcional)" : "Tell us more (optional)"}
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
                  key={category.id}
                  type="button"
                  variant="outline"
                  onClick={() => requestMerchantHelp(category.id)}
                  className="h-auto flex-col items-start gap-0.5 whitespace-normal rounded-xl py-2 text-left"
                >
                  <span className="text-sm font-bold">
                    {language === "es" ? category.label : category.labelEn}
                  </span>
                  <span className="text-[11px] font-normal text-muted-foreground">
                    {category.issue}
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
                  ? language === "es"
                    ? "Reclamo enviado a Soporte. Seguilo en \"Mis reclamos\"."
                    : "Request sent to Support. Follow it in \"My requests\"."
                  : t("merchant.helpFailed")}
              </p>
            )}
            <div className="flex flex-col gap-2 border-t border-border pt-3">
              <h4 className="text-sm font-semibold">
                {language === "es" ? "Mis reclamos" : "My requests"} ({merchantTickets.length})
              </h4>
              <SupportTicketList tickets={merchantTickets} />
            </div>
          </section>
        )}
      </header>

      {tab === "orders" && (
        merchantView === "counter" ? (
          <div className="flex flex-col gap-3">
            {(
              [
                {
                  id: "new" as const,
                  label: language === "es" ? "Nuevos" : "New",
                  ordersList: newOrders,
                  emptyKey: "merchant.sections.emptyNew",
                  Icon: Bell,
                },
                {
                  id: "preparing" as const,
                  label: language === "es" ? "En preparación" : "Preparing",
                  ordersList: preparingOrders,
                  emptyKey: "merchant.sections.emptyPreparing",
                  Icon: Clock3,
                },
                {
                  id: "ready" as const,
                  label: language === "es" ? "Listos para retirar" : "Ready for pickup",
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
                        ordersList.map((order) => (
                          <MerchantOrderCard
                            key={order.id}
                            order={order}
                            products={products}
                            store={activeStore}
                            onAccept={(minutes) => acceptOrder(order.id, minutes)}
                            onAddDelay={() => reportKitchenDelay(order.id)}
                            onMarkReady={() => markReady(order.id)}
                            onCancel={(reason) => {
                              const result = cancelOrder(
                                order.id,
                                reason,
                                `merchant_${storeId}`,
                              );
                              return result.ok
                                ? null
                                : language === "es"
                                  ? "No se pudo cancelar el pedido."
                                  : result.message ?? "Could not cancel order.";
                            }}
                            counterMode={true}
                            language={language}
                            t={t}
                          />
                        ))
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            {renderOrderSection("merchant.sections.new", newOrders, "merchant.sections.emptyNew")}
            {renderOrderSection("merchant.sections.preparing", preparingOrders, "merchant.sections.emptyPreparing")}
            {renderOrderSection("merchant.sections.ready", readyOrders, "merchant.sections.emptyReady")}
            {deliveredOrders.length > 0 &&
              renderOrderSection("merchant.sections.delivered", deliveredOrders, "merchant.sections.emptyDelivered")}
          </div>
        )
      )}

      {tab === "menu" && (
        <section className="flex flex-col gap-4">
          <div>
            <h2 className="text-xl font-bold">{t("merchant.menuTitle")}</h2>
            <p className="text-sm text-muted-foreground">{t("merchant.menuDescription")}</p>
          </div>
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
                  <li key={product.id} className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-3">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{name}</p>
                      <p className="text-sm text-muted-foreground">{product.unit}</p>
                      <Price amount={product.price} className="text-sm" />
                    </div>
                    {/* Quick "Agotado" switch: on = sold out, hidden from new carts. */}
                    <button
                      type="button"
                      role="switch"
                      aria-checked={!inStock}
                      aria-label={`${language === "es" ? "Agotado" : "Sold out"}: ${name}`}
                      disabled={!operationsReady}
                      onClick={() => setProductInStock(product.id, !inStock)}
                      className="flex shrink-0 items-center gap-2 rounded-full px-1 py-1 text-xs font-semibold disabled:opacity-60"
                    >
                      <span className={inStock ? "text-muted-foreground" : "text-destructive"}>
                        {language === "es" ? "Agotado" : "Sold out"}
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
                  </li>
                );
              })}
            </ul>
          )}
          <form onSubmit={submitProduct} className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
            <h3 className="font-bold">{t("merchant.addProduct")}</h3>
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
            {productFormError && <p role="alert" className="text-sm text-destructive">{t("merchant.invalidProduct")}</p>}
            <Button type="submit" disabled={!operationsReady}>
              <Plus className="size-4" aria-hidden="true" />
              {t("merchant.addProduct")}
            </Button>
          </form>
        </section>
      )}

      {tab === "promos" && (
        <section className="flex flex-col gap-4">
          <div>
            <h2 className="text-xl font-bold">{t("merchant.promosTitle")}</h2>
            <p className="text-sm text-muted-foreground">{t("merchant.promosDescription")}</p>
          </div>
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
                    <p className="truncate font-semibold">{promotion.title}</p>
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

      {tab === "dashboard" && (
        <section className="flex flex-col gap-4">
          <div>
            <h2 className="text-xl font-bold text-pi-violet-700">{t("merchant.salesTitle")}</h2>
            <p className="text-sm text-muted-foreground">{t("merchant.salesDescription")}</p>
          </div>

          <article className="rounded-2xl border border-border bg-card p-4 shadow-sm">
            <div className="grid grid-cols-3 gap-2 divide-x divide-border text-center">
              <div className="px-1">
                <p className="text-[11px] font-medium text-muted-foreground">
                  {language === "es" ? "Ventas Hoy" : "Today Sales"}
                </p>
                <p className="mt-1 text-base font-extrabold tabular-nums text-pi-violet-700">
                  <Price amount={todayGross} className="text-base font-extrabold text-pi-violet-700" />
                </p>
              </div>
              <div className="px-1">
                <p className="text-[11px] font-medium text-muted-foreground">
                  {language === "es" ? "Pedidos Activos" : "Active Orders"}
                </p>
                <p className="mt-1 text-base font-extrabold tabular-nums text-foreground">
                  {activeOrdersCount}
                </p>
              </div>
              <div className="px-1">
                <p className="text-[11px] font-medium text-muted-foreground">
                  {language === "es" ? "Saldo $OMNI" : "$OMNI Balance"}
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
                      {language === "es" ? "Analíticas y Gráficos" : "Analytics & Charts"}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {language === "es"
                        ? "Evolución en π, tráfico por hora y conversión"
                        : "Sales trend in π, hourly traffic & conversion"}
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
                    title={language === "es" ? "Rendimiento del local" : "Store performance"}
                    storeIds={[storeId]}
                    orders={orders}
                    getFinancials={(order) => calculateOrderFinancials(order, config, products)}
                    commissionPercent={config.platformCommissionPercent}
                    audience="merchant"
                    showMoney
                    language={language}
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
                        {language === "es" ? "Billetera $OMNI y Canjes" : "$OMNI Wallet & Redemptions"}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {merchantOmniBalance} $OMNI {language === "es" ? "disponibles" : "available"}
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
                        {language === "es" ? "Saldo del local" : "Store balance"}
                      </span>
                      <span className="whitespace-nowrap text-lg font-black tabular-nums text-pi-violet-700">
                        {merchantOmniBalance} $OMNI
                      </span>
                    </div>
                    {storeFeaturedUntil && storeFeaturedUntil > Date.now() && (
                      <p className="rounded-xl border border-pi-gold-400/60 bg-pi-gold-400/20 px-3 py-2 text-xs font-medium text-pi-violet-900">
                        {language === "es"
                          ? `Local destacado hasta ${new Date(storeFeaturedUntil).toISOString().slice(0, 10)}`
                          : `Store featured until ${new Date(storeFeaturedUntil).toISOString().slice(0, 10)}`}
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
                        {language === "es"
                          ? "20 $OMNI - Bonificación de comisión"
                          : "20 $OMNI - Commission bonus"}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={merchantOmniBalance < 15}
                        onClick={() => redeemMerchantReward(15, "store_feature")}
                        className="h-auto min-h-11 w-full justify-start whitespace-normal rounded-xl border-pi-gold-400 px-3.5 py-2.5 text-left text-sm font-semibold"
                      >
                        {language === "es"
                          ? "15 $OMNI - Destacar local en portada"
                          : "15 $OMNI - Feature store on home"}
                      </Button>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      {language === "es"
                        ? "La bonificación reduce 1 punto porcentual en la próxima comisión; destacar dura 7 días."
                        : "The bonus reduces the next commission by 1 percentage point; featuring lasts 7 days."}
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
                end date. DEMO: nothing is charged. */}
            {merchantView === "owner" && (() => {
              const es = language === "es";
              const featuredUntil = getPlacementFeaturedUntil(storeId);
              const storeRequests = placementRequests.filter((request) => request.storeId === storeId);
              const pendingRequest = storeRequests.find((request) => request.approval === "pending");
              const lastReviewed = storeRequests.find((request) => request.approval !== "pending");
              const formatDay = (timestamp: number) =>
                new Date(timestamp).toLocaleDateString(es ? "es-AR" : "en-US", { day: "numeric", month: "short" });
              return (
                <section
                  aria-labelledby="merchant-placement-title"
                  className="flex flex-col gap-3 rounded-2xl border border-pi-gold-400/70 bg-card p-4 shadow-sm"
                >
                  <div className="flex items-start gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-pi-violet-900 text-pi-gold-400">
                      <Megaphone className="size-5" aria-hidden="true" />
                    </span>
                    <div>
                      <h3 id="merchant-placement-title" className="font-bold">
                        {es ? "Posicionamiento Destacado (Publicidad Pi)" : "Featured Placement (Pi advertising)"}
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        {es
                          ? "Opcional: tras la aprobación de Admin, tu local aparece primero en el listado de Cliente con la insignia Destacado."
                          : "Optional: once Admin approves it, your store is listed first in Customer with the Featured badge."}
                      </p>
                    </div>
                  </div>
                  {featuredUntil !== null && (
                    <p role="status" className="rounded-xl bg-pi-violet-100 px-3 py-2 text-xs font-semibold text-pi-violet-700">
                      {es ? `Destacado activo hasta el ${formatDay(featuredUntil)}.` : `Featured until ${formatDay(featuredUntil)}.`}
                    </p>
                  )}
                  {pendingRequest ? (
                    <p role="status" className="rounded-xl bg-pi-gold-100 px-3 py-2 text-xs font-semibold text-pi-gold-700">
                      {es
                        ? `Solicitud de ${pendingRequest.days} días${pendingRequest.slot ? ` en ${adPricing[pendingRequest.slot].label}` : ""}${pendingRequest.weekStart ? ` desde el ${formatDay(pendingRequest.weekStart)}` : ""}${pendingRequest.totalAmount !== undefined ? ` · total ${pendingRequest.paymentPreference === "pi" ? `${pendingRequest.totalAmount} π` : `${pendingRequest.totalAmount} $OMNI`}` : ""} pendiente de aprobación en /admin.`
                        : `${pendingRequest.days}-day request pending approval in /admin.`}
                    </p>
                  ) : (
                    <>
                      {lastReviewed?.approval === "rejected" && (
                        <p className="text-xs text-destructive">
                          {es ? "Tu última solicitud fue rechazada. Podés enviar otra." : "Your last request was rejected. You can send another."}
                        </p>
                      )}
                      {(() => {
                        const weeks = placementWeekOptions();
                        const weekLabels = es
                          ? ["Esta semana", "Próxima semana", "En 2 semanas"]
                          : ["This week", "Next week", "In 2 weeks"];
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
                        const total = getPlacementTotal(adPricing[placementSlot], placementDays, placementPayment);
                        return (
                          <>
                            <fieldset className="flex flex-col gap-2">
                              <legend className="pb-1 text-xs font-semibold text-muted-foreground">
                                {es ? "1. Ubicación" : "1. Placement"}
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
                                      <span className="block text-sm font-semibold">{pricing.label}</span>
                                      <span className="block text-xs text-muted-foreground">{pricing.description}</span>
                                    </span>
                                    <span className="shrink-0 text-right text-xs">
                                      <span className="block font-bold text-pi-violet-700">
                                        {pricing.pricePi7d} π · {pricing.priceOmni7d} $OMNI
                                      </span>
                                      <span className="block text-muted-foreground">{es ? "por 7 días" : "per 7 days"}</span>
                                      <span
                                        className={`block font-medium ${usage.booked >= usage.cap ? "text-destructive" : "text-muted-foreground"}`}
                                      >
                                        {usage.booked >= usage.cap
                                          ? es ? "Semana completa" : "Week full"
                                          : es
                                            ? `${usage.cap - usage.booked} de ${usage.cap} cupos libres`
                                            : `${usage.cap - usage.booked} of ${usage.cap} spots free`}
                                      </span>
                                    </span>
                                  </button>
                                );
                              })}
                            </fieldset>

                            <fieldset className="flex flex-col gap-1">
                              <legend className="pb-1 text-xs font-semibold text-muted-foreground">
                                {es ? "2. Semana de inicio (agenda)" : "2. Start week (schedule)"}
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
                                      <span className="block font-semibold">{weekLabels[index]}</span>
                                      <span className="block">{formatDay(week)}</span>
                                      <span className="block font-medium">
                                        {full
                                          ? es ? "Completa" : "Full"
                                          : es
                                            ? `${usage.cap - usage.booked} libres`
                                            : `${usage.cap - usage.booked} free`}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            </fieldset>

                            <div role="group" aria-label={es ? "3. Duración" : "3. Length"} className="grid grid-cols-3 gap-2">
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
                                  {es ? `${days} días` : `${days} days`}
                                </Button>
                              ))}
                            </div>
                            <div role="group" aria-label={es ? "4. Medio de pago" : "4. Payment"} className="grid grid-cols-2 gap-2">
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

                            <p className="flex items-center justify-between gap-2 rounded-xl bg-pi-violet-900 px-3 py-2 text-sm text-white">
                              <span className="text-xs text-white/80">
                                {adPricing[placementSlot].label} · {placementDays} {es ? "días" : "days"}
                              </span>
                              <span className="shrink-0 font-bold text-pi-gold-400">
                                {placementPayment === "pi" ? `${total} π` : `${total} $OMNI`}
                              </span>
                            </p>
                            {placementPayment === "omni" && total > merchantOmniBalance && (
                              <p className="text-xs text-pi-gold-700">
                                {es
                                  ? `Tu saldo es ${merchantOmniBalance} $OMNI: no alcanza para este total.`
                                  : `Your balance is ${merchantOmniBalance} $OMNI: not enough for this total.`}
                              </p>
                            )}
                            {selectionFull && (
                              <p className="text-xs text-destructive">
                                {es
                                  ? "Alguna semana de ese período está completa para esta ubicación. Elegí otra semana o duración."
                                  : "A week in that period is full for this placement. Pick another week or length."}
                              </p>
                            )}

                            <Button
                              type="button"
                              disabled={
                                !operationsReady ||
                                selectionFull ||
                                (placementPayment === "omni" && total > merchantOmniBalance)
                              }
                              onClick={() => {
                                try {
                                  requestPlacement(storeId, {
                                    slot: placementSlot,
                                    weekStart,
                                    days: placementDays,
                                    paymentPreference: placementPayment,
                                  });
                                  setPlacementMessage(
                                    es ? "Solicitud enviada a /admin." : "Request sent to /admin.",
                                  );
                                } catch {
                                  setPlacementMessage(
                                    es ? "No se pudo enviar la solicitud: esa semana ya está completa." : "The request could not be sent: that week is full.",
                                  );
                                }
                              }}
                              className="w-full bg-pi-violet-700 text-white hover:bg-pi-violet-600"
                            >
                              {es ? "Solicitar Posicionamiento Destacado" : "Request Featured Placement"}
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
                    {es
                      ? "Demo: todavía no se cobra. La solicitud registra ubicación, semana, duración, medio de pago y total; la agenda incluye reservas simuladas de otros locales."
                      : "Demo: nothing is charged yet. The request records placement, week, length, payment and total; the schedule includes simulated bookings of other stores."}
                  </p>
                  <button
                    type="button"
                    onClick={() => setMerchantHelpOpen(true)}
                    className="w-fit text-left text-xs font-medium text-pi-violet-700 underline-offset-2 hover:underline"
                  >
                    {es
                      ? "¿Tenés una consulta operativa sobre tu campaña? Escribir a Soporte"
                      : "Operational question about your campaign? Write to Support"}
                  </button>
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
                      {language === "es"
                        ? "Detalle Financiero y Liquidaciones"
                        : "Financial Details & Settlements"}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {language === "es"
                        ? "Neto acumulado, estado operativo y nivel de socio"
                        : "Accumulated net, operational status & partner level"}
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

      {tab === "store" && (
        <section className="flex flex-col gap-4">
          <div>
            <h2 className="text-xl font-bold">{t("merchant.storeTabTitle")}</h2>
            <p className="text-sm text-muted-foreground">{t("merchant.storeTabDescription")}</p>
          </div>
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
          <section aria-labelledby="merchant-team" className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm">
            <div>
              <h3 id="merchant-team" className="flex items-center gap-2 font-bold">
                <Users className="size-4 text-pi-violet-700" aria-hidden="true" />
                {t("merchant.teamTitle")}
              </h3>
              <p className="mt-1 text-sm text-muted-foreground">
                {t("merchant.teamDescription")}
              </p>
            </div>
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
                  placeholder="@mostrador"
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

      <nav
        aria-label={t("merchant.navigation")}
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card pb-[env(safe-area-inset-bottom)]"
      >
        <ul className={`mx-auto grid max-w-md gap-1 px-2 py-1.5 ${
          visibleTabs.length === 1 ? "grid-cols-1" : "grid-cols-5"
        }`}>
          {visibleTabs.map(({ id, labelKey, Icon }) => (
            <li key={id}>
              <button
                type="button"
                onClick={() => setTab(id)}
                aria-current={tab === id ? "page" : undefined}
                className={`flex min-h-14 w-full flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-semibold ${
                  tab === id ? "bg-pi-violet-700 text-white" : "text-muted-foreground hover:bg-pi-violet-100"
                }`}
              >
                <Icon className="size-5" aria-hidden="true" />
                <span className="leading-none">{t(labelKey)}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
