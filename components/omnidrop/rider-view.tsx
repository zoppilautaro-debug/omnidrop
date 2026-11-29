"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  BadgeCheck,
  Bike,
  Bell,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock3,
  CreditCard,
  ArrowLeft,
  Headphones,
  MapPinned,
  MapPin,
  Menu,
  MessageSquare,
  Pause,
  Phone,
  Play,
  Settings,
  TrendingUp,
  UserRound,
  Wallet,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useOmnidrop } from "@/lib/omnidrop/store";
import {
  DeliveryEstimateNotice,
  OrderChatThread,
  PrepEstimateNotice,
} from "@/components/omnidrop/order-card";
import {
  DEMO_RIDERS,
  RIDER_QUICK_MESSAGES,
  RIDER_ZONES,
  SHIFT_BANDS,
  SHIFT_WEEK_DAYS,
  formatPi,
  getDemoRiderPosition,
  getRiderContactAttempts,
  getRiderZoneName,
  getStore,
  type DeliveryVehicle,
  type Order,
  type RiderContactChannel,
  type RiderZoneId,
} from "@/lib/omnidrop/data";
import {
  useRiderOperations,
  DEFAULT_RIDER_PROFILE,
  type PauseMinutes,
  type ShiftStartSource,
  type RiderVehicle,
} from "@/contexts/rider-operations-context";
import {
  usePlatformConfig,
  type PlatformConfig,
} from "@/contexts/platform-config-context";
import { calculateOrderFinancials } from "@/lib/omnidrop/financials";
import { useTranslation } from "@/lib/i18n";
import { usePiAuth } from "@/contexts/pi-auth-context";
import type { Coordinates } from "@/lib/omnidrop/data";

const RiderMap = dynamic(
  () => import("@/components/omnidrop/rider-map").then((module) => module.RiderMap),
  { ssr: false, loading: () => <div className="absolute inset-0 animate-pulse bg-secondary" /> },
);

/** Demo rider location in central Mar del Plata, used when live GPS is unavailable. */
const DEMO_RIDER_START: Coordinates = { latitude: -38.0055, longitude: -57.5426 };

const WEEKDAYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

/** "20:00 – 00:00" for a band start time and its duration. */
function formatShiftRange(startTime: string, durationHours: number): string {
  const [hour, minute] = startTime.split(":").map(Number);
  const endHour = (hour + durationHours) % 24;
  return `${startTime} – ${String(endHour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function formatDurationShort(milliseconds: number): string {
  const totalMinutes = Math.floor(Math.max(0, milliseconds) / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours} h ${minutes} min` : `${minutes} min`;
}

const PERFORMANCE_LEVELS = [
  { key: "bronze", minPoints: 0, bonusPi: 0 },
  { key: "silver", minPoints: 50, bonusPi: 0.05 },
  { key: "gold", minPoints: 150, bonusPi: 0.1 },
  { key: "platinum", minPoints: 300, bonusPi: 0.2 },
] as const;
const RIDER_OPERATIONS_STORAGE_KEY = "rider_operations";
const RIDER_METRICS_STORAGE_KEY = "rider_metrics";
const RIDER_ISSUE_POINT_PENALTY = 20;
const RIDER_ISSUE_OMNI_PENALTY = 5;
const STORE_WAIT_MS = 4 * 60 * 1000;

type RiderMenuPage =
  | "home"
  | "messages"
  | "hours"
  | "balance"
  | "payments"
  | "profile"
  | "performance"
  | "settings";

type RiderMetricEvent = {
  id: string;
  orderId: string;
  kind: "accepted" | "rejected" | "penalty" | "ticket";
  createdAt: number;
  reason?: string;
};

interface RiderLocalMetric {
  accepted: number;
  rejected: number;
  penaltyPoints: number;
  events: RiderMetricEvent[];
}

type RiderLocalMetrics = Record<string, RiderLocalMetric>;

function parseRiderMetrics(value: unknown): RiderLocalMetrics {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const parsed = value as Record<string, unknown>;
  const result: RiderLocalMetrics = {};
  for (const [riderId, raw] of Object.entries(parsed)) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const metric = raw as Record<string, unknown>;
    result[riderId] = {
      accepted:
        typeof metric.accepted === "number" &&
        Number.isInteger(metric.accepted) &&
        metric.accepted >= 0
          ? metric.accepted
          : 0,
      rejected:
        typeof metric.rejected === "number" &&
        Number.isInteger(metric.rejected) &&
        metric.rejected >= 0
          ? metric.rejected
          : 0,
      penaltyPoints:
        typeof metric.penaltyPoints === "number" &&
        Number.isFinite(metric.penaltyPoints) &&
        metric.penaltyPoints >= 0
          ? metric.penaltyPoints
          : 0,
      events: Array.isArray(metric.events)
        ? metric.events.flatMap((entry): RiderMetricEvent[] => {
            if (
              !entry ||
              typeof entry !== "object" ||
              typeof (entry as Record<string, unknown>).id !== "string" ||
              typeof (entry as Record<string, unknown>).orderId !== "string" ||
              typeof (entry as Record<string, unknown>).createdAt !== "number" ||
              !["accepted", "rejected", "penalty", "ticket"].includes(
                String((entry as Record<string, unknown>).kind),
              )
            ) {
              return [];
            }
            const event = entry as Record<string, unknown>;
            return [{
              id: event.id as string,
              orderId: event.orderId as string,
              kind: event.kind as RiderMetricEvent["kind"],
              createdAt: event.createdAt as number,
              ...(typeof event.reason === "string"
                ? { reason: event.reason }
                : {}),
            }];
          })
        : [],
    };
  }
  return result;
}

/**
 * Metrics live in their own key, so starting or ending a shift (which rewrites
 * `rider_operations`) never touches level or acceptance bonus. Metrics saved
 * by older versions inside `rider_operations.riderMetrics` are migrated once.
 */
function readRiderMetrics(): RiderLocalMetrics {
  if (typeof window === "undefined") return {};
  try {
    const own = window.localStorage.getItem(RIDER_METRICS_STORAGE_KEY);
    if (own !== null) return parseRiderMetrics(JSON.parse(own));
    const legacy = window.localStorage.getItem(RIDER_OPERATIONS_STORAGE_KEY);
    if (!legacy) return {};
    const data: unknown = JSON.parse(legacy);
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new Error("Rider operations data has an invalid format.");
    }
    return parseRiderMetrics(
      (data as Record<string, unknown>).riderMetrics,
    );
  } catch (error) {
    console.error("Could not read Rider acceptance metrics:", error);
    return {};
  }
}

function saveRiderMetrics(metrics: RiderLocalMetrics) {
  window.localStorage.setItem(RIDER_METRICS_STORAGE_KEY, JSON.stringify(metrics));
}

const RIDER_MENU_CARDS = [
  { page: "messages", icon: MessageSquare, label: "messages" },
  { page: "hours", icon: Clock3, label: "hoursConnected" },
  { page: "balance", icon: Wallet, label: "balance" },
  { page: "payments", icon: CreditCard, label: "payments" },
] as const;

const RIDER_MENU_LINKS = [
  { page: "profile", icon: UserRound, label: "profile" },
  { page: "performance", icon: TrendingUp, label: "performance" },
  { page: "settings", icon: Settings, label: "settings" },
] as const;

type RiderHelpIssue =
  | "store_closed"
  | "store_not_ready"
  | "missing_product"
  | "customer_no_response"
  | "customer_unsafe"
  | "customer_problem"
  | "vehicle_mechanical"
  | "accident"
  | "payout"
  | "shift";

const RIDER_HELP_OPTIONS: {
  id: RiderHelpIssue;
  categoryKey: string;
  issueKey: string;
  protocolKey: string;
  special?: "store_delay" | "own_problem";
}[] = [
  {
    id: "store_closed",
    categoryKey: "rider.help.categories.store",
    issueKey: "rider.help.issues.storeClosed",
    protocolKey: "rider.help.protocols.storeClosed",
  },
  {
    id: "store_not_ready",
    categoryKey: "rider.help.categories.store",
    issueKey: "rider.help.issues.storeNotReady",
    protocolKey: "rider.help.protocols.storeNotReady",
    special: "store_delay",
  },
  {
    id: "missing_product",
    categoryKey: "rider.help.categories.store",
    issueKey: "rider.help.issues.missingProduct",
    protocolKey: "rider.help.protocols.missingProduct",
  },
  {
    id: "customer_no_response",
    categoryKey: "rider.help.categories.customer",
    issueKey: "rider.help.issues.customerNoResponse",
    protocolKey: "rider.help.protocols.customerNoResponse",
  },
  {
    id: "customer_unsafe",
    categoryKey: "rider.help.categories.customer",
    issueKey: "rider.help.issues.customerUnsafe",
    protocolKey: "rider.help.protocols.customerUnsafe",
  },
  {
    id: "customer_problem",
    categoryKey: "rider.help.categories.customer",
    issueKey: "rider.help.issues.customerProblem",
    protocolKey: "rider.help.protocols.customerProblem",
  },
  {
    id: "vehicle_mechanical",
    categoryKey: "rider.help.categories.vehicle",
    issueKey: "rider.help.issues.vehicleMechanical",
    protocolKey: "rider.help.protocols.vehicleMechanical",
    special: "own_problem",
  },
  {
    id: "accident",
    categoryKey: "rider.help.categories.vehicle",
    issueKey: "rider.help.issues.accident",
    protocolKey: "rider.help.protocols.accident",
  },
  {
    id: "payout",
    categoryKey: "rider.help.categories.operations",
    issueKey: "rider.help.issues.payout",
    protocolKey: "rider.help.protocols.payout",
  },
  {
    id: "shift",
    categoryKey: "rider.help.categories.operations",
    issueKey: "rider.help.issues.shift",
    protocolKey: "rider.help.protocols.shift",
  },
];

function getPerformance(
  orders: Order[],
  riderId: string,
  penaltyPoints: number,
) {
  const completedDeliveries = orders.filter(
    (order) =>
      order.status === "delivered" &&
      order.claimed &&
      (order.riderId === riderId ||
        (!order.riderId && riderId === DEMO_RIDERS[0].id)),
  );
  const punctualDeliveries = completedDeliveries.filter(
    (order) =>
      typeof order.claimedAt === "number" &&
      typeof order.deliveredAt === "number" &&
      order.deliveredAt >= order.claimedAt &&
      order.deliveredAt - order.claimedAt <= 45 * 60 * 1000,
  ).length;
  const points = Math.max(
    0,
    completedDeliveries.length * 5 +
      punctualDeliveries * 10 -
      penaltyPoints,
  );
  const level =
    [...PERFORMANCE_LEVELS].reverse().find((item) => points >= item.minPoints) ??
    PERFORMANCE_LEVELS[0];
  const nextLevel =
    PERFORMANCE_LEVELS.find((item) => item.minPoints > points) ?? null;
  const progressPercent = nextLevel
    ? Math.min(
        100,
        ((points - level.minPoints) / (nextLevel.minPoints - level.minPoints)) *
          100,
      )
    : 100;
  return {
    points,
    level,
    nextLevel,
    progressPercent,
    completedDeliveries: completedDeliveries.length,
    punctualDeliveries,
  };
}

function isRiderVehicle(value: string): value is RiderVehicle {
  return value === "bike" || value === "motorcycle" || value === "car";
}

function formatConnectionTime(milliseconds: number, t: (key: string) => string) {
  const totalMinutes = Math.floor(Math.max(0, milliseconds) / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${hours} ${t("rider.hourUnit")} ${minutes} ${t("rider.minuteUnit")}`;
}

function formatRiderDate(timestamp: number, language: string) {
  return new Date(timestamp).toLocaleDateString(
    language === "es" ? "es-AR" : "en-US",
    { year: "numeric", month: "short", day: "numeric" },
  );
}

function getDistanceMeters(first: Coordinates, second: Coordinates): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const earthRadiusMeters = 6_371_000;
  const latitudeDelta = radians(second.latitude - first.latitude);
  const longitudeDelta = radians(second.longitude - first.longitude);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(first.latitude)) *
      Math.cos(radians(second.latitude)) *
      Math.sin(longitudeDelta / 2) ** 2;
  return earthRadiusMeters * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

function RiderTaskCard({
  order,
  config,
  bonusPi,
  t,
  language,
  statusLabel,
  action,
  secondaryAction,
  estimateVehicle,
  extra,
}: {
  order: Order;
  config: PlatformConfig;
  bonusPi: number;
  t: (key: string) => string;
  language: "es" | "en";
  statusLabel: string;
  action?: {
    label: string;
    Icon: LucideIcon;
    onClick: () => void;
    disabled?: boolean;
    variant?: "default" | "outline";
  };
  secondaryAction?: {
    label: string;
    Icon: LucideIcon;
    onClick: () => void;
    disabled?: boolean;
  };
  extra?: ReactNode;
  /** Shows the total delivery estimate with this vehicle (offered orders). */
  estimateVehicle?: DeliveryVehicle;
}) {
  const store = getStore(order.storeId);
  const financials = calculateOrderFinancials(order, config);
  const realizedBonus =
    order.status === "delivered" ? order.riderPerformanceBonusPi ?? 0 : bonusPi;
  const earnings = financials.riderFeePi + realizedBonus;

  return (
    <article className="rounded-2xl border border-border/80 bg-background/95 p-3 shadow-sm">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="truncate text-sm font-bold">
            {order.isCourier
              ? language === "es"
                ? "Mandado Express"
                : "Express Errand"
              : store?.name ?? t("orders.storeFallback")}
          </h4>
          <p className="text-xs text-muted-foreground">
            {t("orders.orderLabel").replace("{id}", order.id)}
          </p>
          {order.isCourier && (
            <span className="mt-1 inline-flex rounded-full bg-[#FBB44A]/25 px-2 py-0.5 text-[10px] font-bold text-amber-900">
              {language === "es" ? "MANDADO EXPRESS" : "EXPRESS ERRAND"}
            </span>
          )}
        </div>
        <span className="shrink-0 rounded-full bg-secondary px-2.5 py-1 text-[11px] font-semibold">
          {statusLabel}
        </span>
      </header>

      {order.isCourier ? (
        <div className="mt-2 flex flex-col gap-1 text-xs text-muted-foreground">
          <p className="flex items-start gap-1.5">
            <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span>{order.pickupAddress}</span>
          </p>
          <p className="flex items-start gap-1.5">
            <MapPinned className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span>{order.address}</span>
          </p>
          {order.description && (
            <p className="pl-5">{order.description}</p>
          )}
        </div>
      ) : (
        <p className="mt-2 flex items-center gap-1.5 truncate text-xs text-muted-foreground">
          <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
          {order.pickedUp ? order.address : store?.address}
        </p>
      )}

      {estimateVehicle && !order.isCourier && (
        <DeliveryEstimateNotice order={order} vehicle={estimateVehicle} compact />
      )}

      <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-secondary/70 px-3 py-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold">{t("rider.estimatedReward")}</p>
          <p className="truncate text-[11px] text-muted-foreground">
            {t("rider.baseReward")} π {formatPi(financials.riderFeePi)} +{" "}
            {t("rider.performanceBonus")} π {formatPi(realizedBonus)}
          </p>
        </div>
        <p className="shrink-0 text-base font-bold tabular-nums">
          π {formatPi(earnings)}
        </p>
      </div>

      {extra}

      {action && secondaryAction ? (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button
            type="button"
            variant={action.variant ?? "default"}
            onClick={action.onClick}
            disabled={action.disabled}
            className="w-full"
          >
            <action.Icon className="size-4" aria-hidden="true" />
            {action.label}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={secondaryAction.onClick}
            disabled={secondaryAction.disabled}
            className="w-full"
          >
            <secondaryAction.Icon className="size-4" aria-hidden="true" />
            {secondaryAction.label}
          </Button>
        </div>
      ) : action ? (
        <Button
          type="button"
          variant={action.variant ?? "default"}
          onClick={action.onClick}
          disabled={action.disabled}
          className="mt-3 w-full"
        >
          <action.Icon className="size-4" aria-hidden="true" />
          {action.label}
        </Button>
      ) : null}
    </article>
  );
}

export function RiderView() {
  const {
    orders,
    claimOrder,
    confirmPickup,
    markDelivered,
    releaseOrder,
    penalizeRider,
    redeemOmniTokens,
    getOmniBalance,
    createSupportTicket,
    logRiderContactAttempt,
  } = useOmnidrop();
  const { previewMode } = usePiAuth();
  const { config, isActorActive } = usePlatformConfig();
  const {
    isOnline,
    connectedSince,
    totalConnectedMs,
    weeklySchedule,
    storageError,
    incidents,
    riderProfiles,
    preferences,
    pausedUntil,
    highDemand,
    getShiftStatus,
    startShift,
    endShift,
    pauseShift,
    resumeShift,
    simulateShiftStart,
    setHighDemand,
    bookings,
    shiftSlots,
    bookSlot,
    offerSwap,
    cancelSwap,
    simulateSwapTaken,
    getWeeklyHistory,
    reportIncident,
    updateRiderProfile,
    signIndependentAgreement,
    updatePreferences,
  } = useRiderOperations();
  const { language, setLanguage, t } = useTranslation();
  const pickedUpReleaseNotice =
    language === "es"
      ? "El pedido ya fue retirado del comercio y no se puede liberar. Reportá un incidente o pedí un relevo."
      : "This order was already picked up from the store and cannot be released. Report an incident or request a handover.";

  const [selectedRouteOrderId, setSelectedRouteOrderId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPage, setMenuPage] = useState<RiderMenuPage>("home");
  const [helpOpen, setHelpOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const [incidentReported, setIncidentReported] = useState(false);
  const [scheduleTab, setScheduleTab] = useState<"available" | "mine" | "history">(
    "available",
  );
  const [scheduleDay, setScheduleDay] = useState(() => new Date().getDay());
  const [scheduleZone, setScheduleZone] = useState<RiderZoneId | "all">("all");
  // "Mis horarios" has its own filters and starts showing every shift.
  const [mineDay, setMineDay] = useState<number | "all">("all");
  const [mineZone, setMineZone] = useState<RiderZoneId | "all">("all");
  const [scheduleNotice, setScheduleNotice] = useState<string | null>(null);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [riderMetrics, setRiderMetrics] = useState<RiderLocalMetrics>({});
  const [riderMetricsReady, setRiderMetricsReady] = useState(false);
  const [riderMetricsError, setRiderMetricsError] = useState(false);
  const [pickupPinInputs, setPickupPinInputs] = useState<Record<string, string>>({});
  const [deliveryPinInputs, setDeliveryPinInputs] = useState<Record<string, string>>({});
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [contactNotice, setContactNotice] = useState<{ orderId: string; text: string } | null>(
    null,
  );
  const [omniRedeemMessage, setOmniRedeemMessage] = useState<string | null>(null);
  const [helpReason, setHelpReason] = useState<
    "store_delay" | "own_problem" | null
  >(null);
  const [helpSelection, setHelpSelection] = useState<RiderHelpIssue | null>(null);
  const [storeWait, setStoreWait] = useState<{
    orderId: string | null;
    arrivedAt: number | null;
    waitStartedAt: number | null;
  }>({ orderId: null, arrivedAt: null, waitStartedAt: null });
  const [riderLocation, setRiderLocation] = useState<Coordinates>(DEMO_RIDER_START);
  const [riderHasLiveGps, setRiderHasLiveGps] = useState(false);
  // GPS follows the shift: it turns on when the shift starts and off when it
  // ends. Without permission or support the demo location is used.
  useEffect(() => {
    const applyFallback = () => {
      setRiderLocation(DEMO_RIDER_START);
      setRiderHasLiveGps(false);
    };
    if (!isOnline || typeof navigator === "undefined" || !navigator.geolocation) {
      applyFallback();
      return;
    }
    let watchId: number | null = null;
    try {
      watchId = navigator.geolocation.watchPosition(
        (position) => {
          setRiderLocation({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          });
          setRiderHasLiveGps(true);
        },
        applyFallback,
        { enableHighAccuracy: true, maximumAge: 5_000, timeout: 12_000 },
      );
    } catch (error) {
      console.warn("Could not start rider GPS; using the demo location.", error);
      applyFallback();
    }
    return () => {
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    };
  }, [isOnline]);
  const [selectedRiderId, setSelectedRiderId] = useState(DEMO_RIDERS[0].id);
  const activeRiders = DEMO_RIDERS.filter((rider) => isActorActive(rider.id));
  const riderProfile =
    riderProfiles[selectedRiderId] ?? DEFAULT_RIDER_PROFILE;
  const selectedRider =
    DEMO_RIDERS.find((rider) => rider.id === selectedRiderId) ?? DEMO_RIDERS[0];

  const belongsToSelectedRider = (order: Order) =>
    order.riderId === selectedRiderId ||
    (!order.riderId && selectedRiderId === DEMO_RIDERS[0].id);
  const myDeliveries = orders.filter(
    (order) =>
      order.status === "ready" &&
      order.claimed &&
      belongsToSelectedRider(order),
  );
  // Orders this rider rejected (saved in their metrics) leave only their own
  // list; the order stays "ready" for the store and the other riders.
  const rejectedOrderIds = new Set(
    (riderMetrics[selectedRiderId]?.events ?? [])
      .filter((event) => event.kind === "rejected")
      .map((event) => event.orderId),
  );
  const available = orders.filter(
    (order) =>
      order.status === "ready" && !order.claimed && !rejectedOrderIds.has(order.id),
  );
  const preparingOrders = orders.filter(
    (order) => order.status === "preparing" && !order.isCourier,
  );
  const completedOrders = orders.filter(
    (order) =>
      order.status === "delivered" &&
      order.claimed &&
      belongsToSelectedRider(order),
  );
  const completed = completedOrders.slice(0, 6);
  const selectedRouteOrder =
    myDeliveries.find((order) => order.id === selectedRouteOrderId) ??
    myDeliveries[0] ??
    null;
  const pickupCoordinates = selectedRouteOrder
    ? selectedRouteOrder.pickupCoordinates ??
      getStore(selectedRouteOrder.storeId)?.coordinates
    : undefined;
  const storeWaitForSelectedOrder =
    selectedRouteOrder &&
    storeWait.orderId === selectedRouteOrder.id &&
    storeWait.waitStartedAt !== null;
  const storeWaitRemainingMs = storeWaitForSelectedOrder
    ? Math.max(0, STORE_WAIT_MS - (clockNow - (storeWait.waitStartedAt ?? clockNow)))
    : STORE_WAIT_MS;
  const canReassignForStoreDelay =
    Boolean(storeWaitForSelectedOrder && storeWait.arrivedAt !== null) &&
    storeWaitRemainingMs === 0 &&
    !selectedRouteOrder?.pickedUp;
  const selectedRiderMetrics =
    riderMetrics[selectedRiderId] ?? {
      accepted: 0,
      rejected: 0,
      penaltyPoints: 0,
      events: [],
    };
  const performance = useMemo(
    () =>
      getPerformance(
        orders,
        selectedRiderId,
        selectedRiderMetrics.penaltyPoints,
      ),
    [orders, selectedRiderId, selectedRiderMetrics.penaltyPoints],
  );
  const acceptanceCount =
    selectedRiderMetrics.accepted + selectedRiderMetrics.rejected;
  const acceptancePercent =
    acceptanceCount > 0
      ? Math.round((selectedRiderMetrics.accepted / acceptanceCount) * 100)
      : 100;
  const riderOmniRoleKey = `rider_${selectedRiderId}`;
  const riderOmniBalance = getOmniBalance(riderOmniRoleKey);
  const activeBonusPercent =
    config.riderBaseFeePi > 0
      ? (performance.level.bonusPi / config.riderBaseFeePi) * 100
      : null;
  const earnedBalancePi = useMemo(
    () =>
      completedOrders.reduce((total, order) => {
        const financials = calculateOrderFinancials(order, config);
        return (
          total +
          financials.riderFeePi +
          (order.riderPerformanceBonusPi ?? 0)
        );
      }, 0),
    [completedOrders, config],
  );
  const claimedOrderCount = orders.filter(
    (order) => order.claimed && belongsToSelectedRider(order),
  ).length;
  const completionPercent =
    claimedOrderCount > 0
      ? Math.round((completedOrders.length / claimedOrderCount) * 100)
      : 0;
  // Shift rules use the demo-adjusted clock; everything else uses real time.
  const shiftStatus = getShiftStatus(clockNow);
  const isPaused = isOnline && pausedUntil !== null && clockNow < pausedUntil;
  const isDelivering = isOnline && !isPaused;
  const pauseRemainingSeconds = isPaused
    ? Math.max(0, Math.ceil(((pausedUntil ?? clockNow) - clockNow) / 1000))
    : 0;
  const pauseCountdown = `${String(Math.floor(pauseRemainingSeconds / 60)).padStart(2, "0")}:${String(
    pauseRemainingSeconds % 60,
  ).padStart(2, "0")}`;
  const shiftNow = shiftStatus.shiftNow;
  // Current shift or the next one that has not ended (several per day allowed).
  const nextShift = shiftStatus.window;
  const connectedMs =
    totalConnectedMs +
    (isOnline && connectedSince !== null
      ? Math.max(0, clockNow - connectedSince)
      : 0);
  const messages = useMemo(() => {
    const items: { id: string; title: string; detail: string }[] = [];

    if (preferences.inAppOrderUpdates) {
      for (const order of myDeliveries) {
        items.push({
          id: `route-${order.id}`,
          title: t(
            order.pickedUp
              ? "rider.noticeDeliverOrder"
              : "rider.noticePickupOrder",
          ).replace("{id}", order.id),
          detail: order.pickedUp
            ? order.address
            : order.pickupAddress ?? getStore(order.storeId)?.address ?? "",
        });
      }
      if (isDelivering && activeRiders.length > 0) {
        for (const order of available) {
          items.push({
            id: `ready-${order.id}`,
            title: t("rider.noticeReadyOrder").replace("{id}", order.id),
            detail: order.isCourier
              ? order.pickupAddress ?? ""
              : getStore(order.storeId)?.name ?? "",
          });
        }
      }
    }

    if (preferences.shiftReminders && nextShift) {
      items.push({
        id: "next-shift",
        title: t("rider.noticeNextShift"),
        detail: t("rider.nextShiftAt")
          .replace(
            "{day}",
            t(`rider.weekdays.${WEEKDAYS[nextShift.shift.dayOfWeek]}`),
          )
          .replace("{time}", nextShift.shift.startTime)
          .replace("{hours}", String(nextShift.shift.durationHours)),
      });
    }

    if (storageError || riderMetricsError) {
      items.push({
        id: "storage-error",
        title: t("rider.noticeStorageError"),
        detail: t("rider.errorStorage"),
      });
    }

    return items;
  }, [
    activeRiders.length,
    available,
    isDelivering,
    myDeliveries,
    nextShift,
    preferences.inAppOrderUpdates,
    preferences.shiftReminders,
    riderMetricsError,
    storageError,
    t,
  ]);

  useEffect(() => {
    const intervalId = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(intervalId);
  }, []);

  useEffect(() => {
    setRiderMetrics(readRiderMetrics());
    setRiderMetricsReady(true);
  }, []);

  useEffect(() => {
    if (!riderMetricsReady) return;
    try {
      saveRiderMetrics(riderMetrics);
      setRiderMetricsError(false);
    } catch (error) {
      console.error("Could not save Rider acceptance metrics:", error);
      setRiderMetricsError(true);
    }
  }, [riderMetrics, riderMetricsReady]);

  useEffect(() => {
    setStoreWait({
      orderId: selectedRouteOrder?.id ?? null,
      arrivedAt: null,
      waitStartedAt: null,
    });
    setHelpReason(null);
    setHelpSelection(null);
  }, [selectedRouteOrder?.id]);

  useEffect(() => {
    if (
      !selectedRouteOrder ||
      selectedRouteOrder.pickedUp ||
      !riderHasLiveGps ||
      !pickupCoordinates ||
      getDistanceMeters(riderLocation, pickupCoordinates) > 150
    ) {
      return;
    }
    setStoreWait((current) =>
      current.orderId === selectedRouteOrder.id && current.arrivedAt !== null
        ? current
        : {
            orderId: selectedRouteOrder.id,
            arrivedAt: Date.now(),
            waitStartedAt: Date.now(),
          },
    );
  }, [
    pickupCoordinates,
    riderHasLiveGps,
    riderLocation,
    selectedRouteOrder,
  ]);

  function openSchedule(tab: "available" | "mine" | "history" = "available") {
    setScheduleTab(tab);
    setScheduleNotice(null);
    setScheduleOpen(true);
  }

  function handleBookSlot(slotId: string) {
    const result = bookSlot(slotId);
    if (!result.ok) {
      setScheduleNotice(result.message ?? "No se pudo agendar el horario.");
      return;
    }
    setScheduleNotice(null);
    setScheduleTab("mine");
  }

  function handleSwap(bookingId: string, action: "offer" | "cancel" | "simulate") {
    const result =
      action === "offer"
        ? offerSwap(bookingId)
        : action === "cancel"
          ? cancelSwap(bookingId)
          : simulateSwapTaken(bookingId);
    setScheduleNotice(
      result.ok
        ? action === "simulate"
          ? "Otro rider tomó tu turno. Quedaste liberado sin penalidad."
          : null
        : result.message ?? "No se pudo actualizar el swap.",
    );
  }

  /**
   * "high_demand": top Start button (free delivery). "scheduled": the button in
   * the booked shift card. No source (side menu): whichever way is allowed.
   */
  function beginShift(source?: ShiftStartSource) {
    setClockNow(Date.now());
    if (!startShift(source)) {
      setActionNotice(
        language === "es"
          ? source === "high_demand"
            ? "Comenzar libre solo se habilita con alta demanda."
            : source === "scheduled"
              ? "Tu turno se puede comenzar desde 30 min antes del horario agendado."
              : "Todavía no podés comenzar: se habilita desde 30 min antes de tu turno agendado o con alta demanda."
          : source === "high_demand"
            ? "Free start is only available during high demand."
            : source === "scheduled"
              ? "Your shift can be started from 30 min before its booked time."
              : "You cannot start yet: starting opens 30 min before your booked shift or during high demand.",
      );
      return;
    }
    setActionNotice(null);
  }

  /** Ending the shift is blocked while the rider still has an assigned order. */
  function requestEndShift() {
    setStatusMenuOpen(false);
    if (myDeliveries.length > 0) {
      setActionNotice(
        language === "es"
          ? "Tenés un pedido activo. Completalo o resolvelo en Ayuda antes de finalizar el turno."
          : "You have an active order. Complete it or resolve it through Help before ending your shift.",
      );
      return;
    }
    endShift();
    setActionNotice(null);
  }

  function requestPause(minutes: PauseMinutes) {
    setStatusMenuOpen(false);
    setClockNow(Date.now());
    if (!pauseShift(minutes)) {
      setActionNotice(
        language === "es"
          ? "No se pudo pausar: el turno no está iniciado."
          : "Could not pause: your shift has not started.",
      );
      return;
    }
    setActionNotice(null);
  }

  function requestResume() {
    setStatusMenuOpen(false);
    setClockNow(Date.now());
    resumeShift();
    setActionNotice(null);
  }

  function runShiftSimulation() {
    setClockNow(Date.now());
    if (!simulateShiftStart()) {
      setActionNotice(
        language === "es"
          ? "Agendá un turno primero para poder simularlo."
          : "Schedule a shift first to simulate it.",
      );
      return;
    }
    setActionNotice(null);
  }

  function finishDelivery(order: Order) {
    // The bonus follows the rider assigned to the order, not whoever is
    // selected on screen.
    const assignedRiderId = order.riderId;
    if (!assignedRiderId) {
      setActionNotice(
        language === "es"
          ? "El pedido no tiene un repartidor asignado y no se puede entregar."
          : "This order has no assigned rider and cannot be delivered.",
      );
      return;
    }
    const assignedPerformance = getPerformance(
      orders,
      assignedRiderId,
      riderMetrics[assignedRiderId]?.penaltyPoints ?? 0,
    );
    const result = markDelivered(order.id, assignedPerformance.level.bonusPi, {
      pin: deliveryPinInputs[order.id] ?? "",
    });
    if (!result.ok) {
      setActionNotice(
        language === "es"
          ? order.deliveryPin
            ? "No se pudo confirmar la entrega: el PIN del cliente no coincide o el pedido no está listo para entregar."
            : "No se pudo marcar como entregado: el pedido debe estar retirado, sin entregar y con su repartidor asignado."
          : result.message ?? "Could not mark the order as delivered.",
      );
      return;
    }
    setDeliveryPinInputs((current) => ({ ...current, [order.id]: "" }));
    setActionNotice(null);
    setClockNow(Date.now());
  }

  function recordRiderMetric(
    riderId: string,
    kind: RiderMetricEvent["kind"],
    orderId: string,
    reason?: string,
  ) {
    setRiderMetrics((current) => {
      const previous = current[riderId] ?? {
        accepted: 0,
        rejected: 0,
        penaltyPoints: 0,
        events: [],
      };
      return {
        ...current,
        [riderId]: {
          accepted: previous.accepted + (kind === "accepted" ? 1 : 0),
          rejected: previous.rejected + (kind === "rejected" ? 1 : 0),
          penaltyPoints:
            previous.penaltyPoints +
            (kind === "penalty" ? RIDER_ISSUE_POINT_PENALTY : 0),
          events: [
            {
              id: `RO-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
              orderId,
              kind,
              createdAt: Date.now(),
              ...(reason ? { reason } : {}),
            },
            ...previous.events,
          ].slice(0, 100),
        },
      };
    });
  }

  function acceptAvailableOrder(order: Order) {
    if (!isDelivering) {
      setActionNotice(
        language === "es"
          ? isPaused
            ? "Estás en pausa. Reanudá el turno para aceptar pedidos."
            : "Tocá Comenzar para iniciar tu turno y aceptar pedidos."
          : isPaused
            ? "You are paused. Resume your shift to accept orders."
            : "Tap Start to begin your shift and accept orders.",
      );
      return;
    }
    if (!isActorActive(selectedRiderId)) {
      setActionNotice(
        language === "es"
          ? "Este Rider está pausado y no puede aceptar pedidos."
          : "This rider is paused and cannot accept orders.",
      );
      return;
    }
    if (!claimOrder(order.id, selectedRiderId)) {
      setActionNotice(
        language === "es"
          ? "El pedido ya no está disponible."
          : "This order is no longer available.",
      );
      return;
    }
    recordRiderMetric(selectedRiderId, "accepted", order.id);
    setSelectedRouteOrderId(order.id);
    setActionNotice(null);
  }

  function rejectAvailableOrder(order: Order) {
    recordRiderMetric(
      selectedRiderId,
      "rejected",
      order.id,
      language === "es" ? "Pedido rechazado" : "Order rejected",
    );
    setActionNotice(
      language === "es"
        ? `Rechazaste ${order.id}: ya no aparece en tu lista y sigue disponible para otro rider.`
        : `You rejected ${order.id}: it leaves your list and stays available to other riders.`,
    );
  }

  function handlePickupConfirmation(order: Order) {
    setSelectedRouteOrderId(order.id);
    const enteredPin = pickupPinInputs[order.id] ?? "";
    if (!confirmPickup(order.id, { pin: enteredPin })) {
      setActionNotice(
        language === "es"
          ? "No se pudo confirmar el retiro: el PIN no coincide o el pedido no está disponible para retiro."
          : "Pickup could not be confirmed: the PIN does not match or the order is not available for pickup.",
      );
      return;
    }
    setPickupPinInputs((current) => ({ ...current, [order.id]: "" }));
    setStoreWait({ orderId: order.id, arrivedAt: null, waitStartedAt: null });
    setActionNotice(null);
  }

  function confirmArrivalAtStore() {
    if (!selectedRouteOrder) return;
    const now = Date.now();
    setStoreWait({
      orderId: selectedRouteOrder.id,
      arrivedAt: now,
      waitStartedAt: now,
    });
  }

  function simulateFourMinuteWait() {
    if (!selectedRouteOrder || storeWait.arrivedAt === null) return;
    const now = Date.now();
    setStoreWait((current) => ({
      orderId: selectedRouteOrder.id,
      arrivedAt: current.arrivedAt,
      waitStartedAt: now - STORE_WAIT_MS,
    }));
    setClockNow(now);
  }

  function createRiderSupportTicket(issueId: RiderHelpIssue) {
    const option = RIDER_HELP_OPTIONS.find((item) => item.id === issueId);
    if (!option) {
      return {
        ok: false,
        message:
          language === "es"
            ? "Seleccioná un motivo de ayuda válido."
            : "Select a valid support issue.",
      };
    }
    const orderId = selectedRouteOrder?.id;
    const result = createSupportTicket({
      source: "rider",
      category: option.categoryKey,
      issue: option.issueKey,
      details: t(option.protocolKey),
      ...(orderId ? { orderId } : {}),
      ...(selectedRouteOrder && !selectedRouteOrder.isCourier
        ? { storeId: selectedRouteOrder.storeId }
        : {}),
    });
    if (!result.ok) return result;
    if (issueId === "store_closed" || issueId === "missing_product") {
      reportIncident("store_problem", orderId);
    } else if (
      issueId === "customer_unsafe" ||
      issueId === "accident" ||
      issueId === "customer_problem"
    ) {
      reportIncident("safety", orderId);
    }
    setIncidentReported(true);
    setActionNotice(
      language === "es"
        ? `Ticket categorizado ${result.ticketId} enviado a Admin.`
        : `Categorized ticket ${result.ticketId} sent to Admin.`,
    );
    return result;
  }

  function completeReassignment(reason: "store_delay" | "own_problem") {
    if (!selectedRouteOrder) return;
    if (selectedRouteOrder.pickedUp) {
      setActionNotice(pickedUpReleaseNotice);
      return;
    }
    if (reason === "store_delay" && !canReassignForStoreDelay) {
      setActionNotice(
        language === "es"
          ? "Confirmá la llegada al local y completá 4 minutos de espera."
          : "Confirm arrival at the store and complete the 4-minute wait.",
      );
      return;
    }
    const ownProblem = reason === "own_problem";
    const note =
      reason === "store_delay"
        ? language === "es"
          ? "Demora del comercio: pedido no listo tras 4 minutos."
          : "Store delay: order not ready after 4 minutes."
        : language === "es"
          ? "Reasignado por problema propio del Rider."
          : "Reassigned due to rider vehicle/personal issue.";
    const released = releaseOrder(
      selectedRouteOrder.id,
      selectedRiderId,
      note,
      reason === "store_delay",
    );
    if (!released.ok) {
      setActionNotice(
        language === "es"
          ? "No se pudo reasignar el pedido."
          : released.message ?? "Could not reassign the order.",
      );
      return;
    }

    if (reason === "store_delay") {
      reportIncident("store_problem", selectedRouteOrder.id);
      recordRiderMetric(selectedRiderId, "ticket", selectedRouteOrder.id, note);
      const ticket = createRiderSupportTicket("store_not_ready");
      setActionNotice(
        ticket.ok
          ? language === "es"
          ? "Pedido liberado sin penalidad. La demora quedó registrada para el comercio."
          : "Order released without penalty. The store delay was recorded."
          : language === "es"
            ? "Pedido liberado sin penalidad, pero no se pudo guardar el ticket de soporte."
            : "Order released without penalty, but the support ticket could not be saved.",
      );
    } else {
      reportIncident("safety", selectedRouteOrder.id);
      recordRiderMetric(selectedRiderId, "penalty", selectedRouteOrder.id, note);
      const penalty = penalizeRider(
        selectedRiderId,
        RIDER_ISSUE_OMNI_PENALTY,
        note,
      );
      const ticket = createRiderSupportTicket(
        helpSelection === "vehicle_mechanical"
          ? "vehicle_mechanical"
          : "customer_problem",
      );
      setActionNotice(
        ticket.ok
          ? language === "es"
          ? `Pedido reasignado: -${RIDER_ISSUE_POINT_PENALTY} puntos y -${penalty.amountDeducted ?? 0} $OMNI.`
          : `Order reassigned: -${RIDER_ISSUE_POINT_PENALTY} points and -${penalty.amountDeducted ?? 0} $OMNI.`
          : language === "es"
            ? "Pedido reasignado y penalidad aplicada, pero no se pudo guardar el ticket."
            : "Order reassigned and penalty applied, but the ticket could not be saved.",
      );
    }
    setHelpOpen(false);
    setHelpReason(null);
    setHelpSelection(null);
    setIncidentReported(true);
  }

  function redeemRiderPriorityPass() {
    const result = redeemOmniTokens({
      roleKey: riderOmniRoleKey,
      amount: 25,
      rewardType: "priority_pass",
      label:
        language === "es"
          ? "Pase de Prioridad en Pedidos"
          : "Order Priority Pass",
    });
    setOmniRedeemMessage(
      result.ok
        ? language === "es"
          ? "Pase de prioridad activado."
          : "Priority pass activated."
        : language === "es"
          ? "No se pudo canjear el pase."
          : result.message ?? "Could not redeem the pass.",
    );
  }

  const upcomingShiftMessage = nextShift
    ? nextShift.startsAt <= shiftNow
      ? language === "es"
        ? `Turno en curso · Zona ${getRiderZoneName(nextShift.shift.zone)}`
        : `Shift in progress · ${getRiderZoneName(nextShift.shift.zone)}`
      : Math.ceil((nextShift.startsAt - shiftNow) / 60_000) <= 30
      ? t("rider.nextShiftIn").replace(
          "{minutes}",
          String(Math.max(0, Math.ceil((nextShift.startsAt - shiftNow) / 60_000))),
        )
      : t("rider.nextShiftAt")
          .replace(
            "{day}",
            t(`rider.weekdays.${WEEKDAYS[nextShift.shift.dayOfWeek]}`),
          )
          .replace("{time}", nextShift.shift.startTime)
          .replace("{hours}", String(nextShift.shift.durationHours))
    : t("rider.noShiftScheduled");

  const shiftWindow = shiftStatus.window;
  const shiftWindowLabel = shiftWindow
    ? `${t(`rider.weekdays.${WEEKDAYS[shiftWindow.shift.dayOfWeek]}`)} · ${
        shiftWindow.shift.startTime
      } · ${shiftWindow.shift.durationHours} ${t("rider.hours")}`
    : null;
  const shiftZoneName = shiftWindow ? getRiderZoneName(shiftWindow.shift.zone) : null;
  const shiftReady = shiftStatus.canStartScheduledShift;
  const minutesToShift = Math.max(
    0,
    Math.ceil(((shiftWindow?.startsAt ?? shiftNow) - shiftNow) / 60_000),
  );
  const shiftHighlight =
    shiftStatus.reason === "in_shift"
      ? language === "es"
        ? `Tu turno ya comenzó · Zona ${shiftZoneName}.`
        : `Your shift has started · ${shiftZoneName}.`
      : shiftStatus.reason === "starts_soon"
        ? language === "es"
          ? `Empieza en ${minutesToShift} min · Zona ${shiftZoneName}.`
          : `Starts in ${minutesToShift} min · ${shiftZoneName}.`
        : null;
  // Hint for the top Start button, which is only for high-demand free delivery.
  const shiftStartHint = shiftStatus.canStartHighDemand
    ? language === "es"
      ? "🔥 Alta demanda activa: Comenzar inicia reparto libre, sin turno."
      : "🔥 High demand is on: Start begins free delivery, no shift needed."
    : language === "es"
      ? shiftWindow
        ? "Comenzar es solo con alta demanda. Tu turno se inicia desde su tarjeta."
        : "Comenzar es solo con alta demanda. Tocá Agendar para reservar un turno."
      : shiftWindow
        ? "Start is only for high demand. Your shift starts from its card."
        : "Start is only for high demand. Tap Schedule to book a shift.";

  const tx = (es: string, en: string) => (language === "es" ? es : en);
  const weekDayIndex = (dayOfWeek: number) =>
    SHIFT_WEEK_DAYS.findIndex((day) => day.dayOfWeek === dayOfWeek);
  const bandIndex = (band: string) => SHIFT_BANDS.findIndex((item) => item.id === band);
  const dayName = (dayOfWeek: number) =>
    language === "es"
      ? SHIFT_WEEK_DAYS.find((day) => day.dayOfWeek === dayOfWeek)?.name ?? ""
      : t(`rider.weekdays.${WEEKDAYS[dayOfWeek]}`);
  const dayShort = (dayOfWeek: number) =>
    language === "es"
      ? SHIFT_WEEK_DAYS.find((day) => day.dayOfWeek === dayOfWeek)?.short ?? ""
      : WEEKDAYS[dayOfWeek].slice(0, 2);
  const bandName = (band: string) => {
    const names: Record<string, [string, string]> = {
      morning: ["Mañana", "Morning"],
      midday: ["Mediodía", "Midday"],
      afternoon: ["Tarde", "Afternoon"],
      night: ["Noche", "Night"],
    };
    const [es, en] = names[band] ?? [band, band];
    return tx(es, en);
  };
  const demandLabel = (demand: "high" | "medium" | "low") =>
    demand === "high"
      ? tx("Alta demanda", "High demand")
      : demand === "low"
        ? tx("Demanda baja", "Low demand")
        : tx("Demanda media", "Medium demand");

  const formatContactTime = (at: number) =>
    new Date(at).toLocaleTimeString(language === "es" ? "es-AR" : "en-US", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });

  function recordContact(order: Order, channel: RiderContactChannel, note?: string) {
    setSelectedRouteOrderId(order.id);
    const result = logRiderContactAttempt(order.id, channel, note);
    if (!result.ok) {
      setContactNotice({
        orderId: order.id,
        text: tx(
          "No se pudo registrar el contacto: el pedido tiene que estar retirado y asignado a vos.",
          result.message ?? "Could not record the contact.",
        ),
      });
      return false;
    }
    const time = formatContactTime(Date.now());
    setContactNotice({
      orderId: order.id,
      text:
        channel === "message"
          ? tx(`Mensaje enviado y registrado a las ${time}.`, `Message sent and recorded at ${time}.`)
          : tx(
              `Intento de llamada registrado a las ${time}.`,
              `Call attempt recorded at ${time}.`,
            ),
    });
    return true;
  }

  /** A quick message is logged as a contact attempt and shown in the chat. */
  function sendQuickMessage(order: Order, message: string) {
    recordContact(order, "message", message);
  }

  /** Opens the phone dialer when the order has a number; demo simulates it. */
  function callCustomer(order: Order) {
    if (order.customerPhone) {
      if (!recordContact(order, "call")) return;
      window.location.href = `tel:${order.customerPhone.replace(/[^\d+]/g, "")}`;
      return;
    }
    if (previewMode) {
      recordContact(order, "call", "Llamada simulada (demo): el pedido no tiene teléfono cargado");
    }
  }

  /**
   * Delivery stage: two-way chat with the customer (quick messages above the
   * free text field) and the call button. Every rider message and call is
   * logged on the order as a contact attempt.
   */
  function renderContactPanel(order: Order) {
    const calls = getRiderContactAttempts(order).filter((attempt) => attempt.channel === "call");
    const canCall = Boolean(order.customerPhone) || previewMode;
    return (
      <div className="mt-3 flex flex-col gap-2 rounded-xl border border-violet-200 bg-violet-50/70 p-3 dark:border-violet-800 dark:bg-violet-950/40">
        <p className="text-xs font-semibold text-violet-900 dark:text-violet-100">
          {tx("Contactar al cliente", "Contact the customer")}
        </p>
        <OrderChatThread
          order={order}
          viewer="rider"
          onSent={() =>
            setContactNotice({
              orderId: order.id,
              text: tx(
                `Mensaje enviado y registrado a las ${formatContactTime(Date.now())}.`,
                `Message sent and recorded at ${formatContactTime(Date.now())}.`,
              ),
            })
          }
          beforeInput={
            <div
              className="flex flex-wrap gap-1.5"
              role="group"
              aria-label={tx("Mensajes rápidos", "Quick messages")}
            >
              {RIDER_QUICK_MESSAGES.map((message) => (
                <button
                  key={message}
                  type="button"
                  onClick={() => sendQuickMessage(order, message)}
                  className="rounded-full border border-violet-200 bg-violet-50 px-3 py-1.5 text-left text-xs font-medium text-violet-900 hover:bg-violet-100 dark:border-violet-800 dark:bg-violet-950 dark:text-violet-100"
                >
                  {message}
                </button>
              ))}
            </div>
          }
        />
        <Button
          type="button"
          size="sm"
          disabled={!canCall}
          onClick={() => callCustomer(order)}
          className="rounded-xl bg-violet-600 text-white hover:bg-violet-700"
        >
          <Phone className="size-4" aria-hidden="true" />
          {order.customerPhone || !previewMode
            ? tx("Llamar al cliente", "Call customer")
            : tx("Llamar (Demo)", "Call (Demo)")}
        </Button>
        {!canCall && (
          <p className="text-[11px] text-muted-foreground">
            {tx(
              "Este pedido no tiene teléfono cargado. Usá el chat.",
              "This order has no phone number. Use the chat.",
            )}
          </p>
        )}
        {contactNotice?.orderId === order.id && (
          <p role="status" className="text-xs font-semibold text-violet-800 dark:text-violet-200">
            {contactNotice.text}
          </p>
        )}
        {calls.length > 0 && (
          <ol className="flex flex-col gap-1 border-t border-violet-200 pt-2 text-[11px] text-muted-foreground dark:border-violet-800">
            {calls.slice(-4).map((attempt) => (
              <li key={`${attempt.at}-${attempt.channel}`}>
                <span className="font-semibold tabular-nums">{formatContactTime(attempt.at)}</span>
                {" · "}
                {attempt.note ??
                  (attempt.channel === "call" ? tx("Llamada", "Call") : tx("Mensaje", "Message"))}
              </li>
            ))}
          </ol>
        )}
      </div>
    );
  }

  /** Violet day strip; with `withAll`, a leading "Todos" shows every day. */
  function renderDayFilter<T extends number | "all">(
    value: T,
    onChange: (day: T) => void,
    withAll: boolean,
  ) {
    const options = [
      ...(withAll ? (["all"] as const) : []),
      ...SHIFT_WEEK_DAYS.map(({ dayOfWeek }) => dayOfWeek),
    ] as T[];
    return (
      <div
        className={`grid gap-1 ${withAll ? "grid-cols-8" : "grid-cols-7"}`}
        role="group"
        aria-label={tx("Día", "Day")}
      >
        {options.map((day) => (
          <button
            key={String(day)}
            type="button"
            aria-pressed={value === day}
            aria-label={day === "all" ? tx("Todos los días", "Every day") : dayName(day as number)}
            onClick={() => onChange(day)}
            className={`rounded-xl py-2 font-bold ${
              day === "all" ? "text-[10px]" : "text-xs uppercase"
            } ${
              value === day
                ? "bg-violet-600 text-white"
                : "bg-white text-violet-800 ring-1 ring-violet-200 dark:bg-violet-950 dark:text-violet-200 dark:ring-violet-800"
            }`}
          >
            {day === "all" ? tx("Todos", "All") : dayShort(day as number)}
          </button>
        ))}
      </div>
    );
  }

  /** Violet zone pills: Todas, Centro, Güemes, Playa Grande. */
  function renderZoneFilter(
    value: RiderZoneId | "all",
    onChange: (zone: RiderZoneId | "all") => void,
  ) {
    return (
      <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label={tx("Zona", "Zone")}>
        {(["all", ...RIDER_ZONES.map((zone) => zone.id)] as const).map((zone) => (
          <button
            key={zone}
            type="button"
            aria-pressed={value === zone}
            onClick={() => onChange(zone)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${
              value === zone
                ? "bg-violet-700 text-white"
                : "border border-violet-200 bg-white text-violet-800 dark:border-violet-800 dark:bg-violet-950 dark:text-violet-200"
            }`}
          >
            {zone === "all" ? tx("Todas", "All") : getRiderZoneName(zone)}
          </button>
        ))}
      </div>
    );
  }

  /**
   * Demo-only simulations grouped in one discreet block, closed by default:
   * shift start, high demand and another rider taking an offered swap.
   */
  function renderDemoTools() {
    if (!previewMode) return null;
    const swapOffers = bookings.filter((booking) => booking.offeredForSwap);
    const canSimulateShift = !isOnline && shiftWindow !== null && !shiftReady;
    return (
      <details className="rounded-xl border border-dashed border-violet-300 bg-white/60 text-xs text-violet-900 dark:border-violet-700 dark:bg-violet-950/40 dark:text-violet-100">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 font-semibold">
          {tx("Herramientas de demo", "Demo tools")}
          <ChevronDown className="size-3.5" aria-hidden="true" />
        </summary>
        <div className="flex flex-col gap-2 border-t border-dashed border-violet-300 px-3 py-2 dark:border-violet-700">
          {canSimulateShift && (
            <button
              type="button"
              onClick={runShiftSimulation}
              className="text-left font-semibold text-violet-700 underline underline-offset-2 dark:text-violet-200"
            >
              {tx("Simular inicio de turno (Demo)", "Simulate shift start (Demo)")}
            </button>
          )}
          <label className="flex items-center justify-between gap-3">
            <span>{tx("🔥 Alta demanda (Demo)", "🔥 High demand (Demo)")}</span>
            <input
              type="checkbox"
              checked={highDemand}
              onChange={(event) => setHighDemand(event.target.checked)}
              className="size-4 accent-primary"
            />
          </label>
          {swapOffers.length === 0 ? (
            <p className="text-[11px] text-muted-foreground">
              {tx(
                "Ofrecé un turno en swap para simular que otro rider lo toma.",
                "Offer a shift for swap to simulate another rider taking it.",
              )}
            </p>
          ) : (
            swapOffers.map((booking) => {
              const band =
                SHIFT_BANDS.find((item) => item.id === booking.band) ?? SHIFT_BANDS[0];
              return (
                <button
                  key={booking.id}
                  type="button"
                  onClick={() => {
                    const result = simulateSwapTaken(booking.id);
                    const message = result.ok
                      ? tx(
                          "Otro rider tomó tu turno. Quedaste liberado sin penalidad.",
                          "Another rider took your shift. You are released without penalty.",
                        )
                      : result.message ?? tx("No se pudo simular el swap.", "Could not simulate the swap.");
                    setActionNotice(message);
                    setScheduleNotice(message);
                  }}
                  className="text-left font-semibold text-violet-700 underline underline-offset-2 dark:text-violet-200"
                >
                  {tx(
                    "Simular que otro rider toma el swap (Demo)",
                    "Simulate another rider taking the swap (Demo)",
                  )}
                  {" · "}
                  {dayName(booking.dayOfWeek)}{" "}
                  {formatShiftRange(band.startTime, band.durationHours)}
                </button>
              );
            })
          )}
        </div>
      </details>
    );
  }

  /** Booking screen: available slots, my shifts and weekly history. */
  function renderScheduleBody() {
    const daySlots = shiftSlots
      .filter(
        (slot) =>
          slot.dayOfWeek === scheduleDay &&
          (scheduleZone === "all" || slot.zone === scheduleZone),
      )
      .sort(
        (a, b) =>
          bandIndex(a.band) - bandIndex(b.band) ||
          RIDER_ZONES.findIndex((zone) => zone.id === a.zone) -
            RIDER_ZONES.findIndex((zone) => zone.id === b.zone),
      );
    const myBookings = bookings
      .filter(
        (booking) =>
          (mineDay === "all" || booking.dayOfWeek === mineDay) &&
          (mineZone === "all" || booking.zone === mineZone),
      )
      .sort(
      (a, b) =>
        weekDayIndex(a.dayOfWeek) - weekDayIndex(b.dayOfWeek) ||
        bandIndex(a.band) - bandIndex(b.band),
    );
    const history = scheduleTab === "history" ? getWeeklyHistory(clockNow) : null;
    const tabs = [
      { id: "available" as const, label: tx("Horarios disponibles", "Available") },
      { id: "mine" as const, label: tx("Mis horarios", "My shifts") },
      { id: "history" as const, label: tx("Historial", "History") },
    ];

    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <div
          role="tablist"
          aria-label={tx("Horarios", "Shifts")}
          className="grid grid-cols-3 gap-1 rounded-full bg-violet-100 p-1 dark:bg-violet-950"
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={scheduleTab === tab.id}
              onClick={() => {
                setScheduleTab(tab.id);
                setScheduleNotice(null);
              }}
              className={`rounded-full px-2 py-2 text-[11px] font-semibold leading-tight ${
                scheduleTab === tab.id
                  ? "bg-violet-600 text-white shadow-sm"
                  : "text-violet-800 hover:bg-violet-200/70 dark:text-violet-200 dark:hover:bg-violet-900"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {scheduleNotice && (
          <p role="status" className="rounded-xl bg-violet-50 p-3 text-xs text-violet-800 dark:bg-violet-950 dark:text-violet-200">
            {scheduleNotice}
          </p>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2">
          {scheduleTab === "available" && (
            <div className="flex flex-col gap-3">
              {renderDayFilter(scheduleDay, setScheduleDay, false)}
              {renderZoneFilter(scheduleZone, setScheduleZone)}
              <p className="text-[11px] text-muted-foreground">
                {tx(
                  `${dayName(scheduleDay)} · Cupos de demostración según la demanda esperada (el Propietario puede ajustarlos).`,
                  `${dayName(scheduleDay)} · Demo slots based on expected demand (the Owner can adjust them).`,
                )}
              </p>
              {daySlots.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-violet-200 p-4 text-center text-sm text-muted-foreground">
                  {tx("No hay horarios ofertados para este filtro.", "No shifts offered for this filter.")}
                </p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {daySlots.map((slot) => {
                    const mine = slot.bookingId !== null;
                    const bandTaken =
                      !mine &&
                      bookings.some(
                        (booking) =>
                          booking.dayOfWeek === slot.dayOfWeek && booking.band === slot.band,
                      );
                    const full = slot.availableSlots <= 0;
                    return (
                      <li
                        key={slot.id}
                        className={`flex items-center justify-between gap-3 rounded-2xl border p-3 ${
                          mine
                            ? "border-violet-500 bg-violet-50 dark:bg-violet-900/40"
                            : "border-violet-100 bg-white dark:border-violet-900 dark:bg-violet-950/50"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-bold tabular-nums">
                            {formatShiftRange(slot.startTime, slot.durationHours)}
                            <span className="font-medium text-muted-foreground">
                              {" "}· {slot.durationHours} h
                            </span>
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {bandName(slot.band)} · {tx("Zona", "Zone")} {getRiderZoneName(slot.zone)}
                          </p>
                          <p className="mt-1 text-xs">
                            <span
                              className={`font-semibold ${
                                full ? "text-muted-foreground" : "text-violet-700 dark:text-violet-300"
                              }`}
                            >
                              {full
                                ? tx("Sin cupos", "Full")
                                : tx(
                                    `${slot.availableSlots} ${slot.availableSlots === 1 ? "cupo" : "cupos"}`,
                                    `${slot.availableSlots} ${slot.availableSlots === 1 ? "slot" : "slots"}`,
                                  )}
                            </span>
                            <span className="text-muted-foreground"> · {demandLabel(slot.demand)}</span>
                          </p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          disabled={mine || full || bandTaken}
                          onClick={() => handleBookSlot(slot.id)}
                          className="shrink-0 rounded-xl bg-violet-600 text-white hover:bg-violet-700 disabled:bg-violet-100 disabled:text-violet-500 disabled:opacity-100 dark:disabled:bg-violet-900 dark:disabled:text-violet-400"
                        >
                          {mine
                            ? tx("Agendado", "Booked")
                            : bandTaken
                              ? tx("Franja ocupada", "Band taken")
                              : tx("Agendar", "Book")}
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {scheduleTab === "mine" && (
            <div className="flex flex-col gap-3">
            {renderDayFilter(mineDay, setMineDay, true)}
            {renderZoneFilter(mineZone, setMineZone)}
            {bookings.length > 0 && myBookings.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-violet-200 p-4 text-center text-sm text-muted-foreground dark:border-violet-800">
                {tx(
                  "No tenés horarios agendados para este filtro.",
                  "You have no shifts booked for this filter.",
                )}
              </p>
            ) : myBookings.length === 0 ? (
              <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-violet-200 px-4 py-8 text-center dark:border-violet-800">
                <CalendarDays className="size-10 text-violet-400" aria-hidden="true" />
                <p className="text-sm font-semibold">
                  {tx("Sin horarios de conexión agendados", "No connection shifts booked")}
                </p>
                <Button
                  type="button"
                  onClick={() => setScheduleTab("available")}
                  className="rounded-xl bg-violet-600 text-white hover:bg-violet-700"
                >
                  {tx("Agendar un horario ahora", "Book a shift now")}
                </Button>
              </div>
            ) : (
              <ul className="flex flex-col gap-2">
                {myBookings.map((booking) => {
                  const band = SHIFT_BANDS.find((item) => item.id === booking.band) ?? SHIFT_BANDS[0];
                  return (
                    <li
                      key={booking.id}
                      className="flex flex-col gap-2 rounded-2xl border border-violet-200 bg-white p-3 dark:border-violet-800 dark:bg-violet-950/50"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-bold">
                            {dayName(booking.dayOfWeek)} ·{" "}
                            <span className="tabular-nums">
                              {formatShiftRange(band.startTime, band.durationHours)}
                            </span>
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {bandName(booking.band)} · {band.durationHours} h · {tx("Zona", "Zone")}{" "}
                            {getRiderZoneName(booking.zone)}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-bold ${
                            booking.offeredForSwap
                              ? "bg-[#FFF3D9] text-[#704A00]"
                              : "bg-violet-100 text-violet-800 dark:bg-violet-900 dark:text-violet-200"
                          }`}
                        >
                          {booking.offeredForSwap
                            ? tx("En intercambio (Swap)", "In swap")
                            : tx("Confirmado", "Confirmed")}
                        </span>
                      </div>
                      {booking.offeredForSwap ? (
                        <>
                          <p className="text-[11px] text-muted-foreground">
                            {tx(
                              "Sigue siendo tu turno hasta que otro rider lo tome.",
                              "It stays your shift until another rider takes it.",
                            )}
                          </p>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleSwap(booking.id, "cancel")}
                            className="rounded-xl border-violet-300 text-violet-700 hover:bg-violet-100"
                          >
                            {tx("Cancelar swap (lo hago igual)", "Cancel swap (I'll do it)")}
                          </Button>
                        </>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => handleSwap(booking.id, "offer")}
                          className="rounded-xl border-violet-300 text-violet-700 hover:bg-violet-100"
                        >
                          {tx("Swapear turno", "Swap shift")}
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {renderDemoTools()}
            </div>
          )}

          {scheduleTab === "history" && history && (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-3 gap-2">
                {[
                  {
                    label: tx("Horarios de conexión", "Connection shifts"),
                    value: String(history.scheduledCount),
                  },
                  {
                    label: tx("Duración cumplida", "Time completed"),
                    value: formatDurationShort(history.completedMs),
                  },
                  {
                    label: tx("No prestación de servicio", "No-shows"),
                    value: String(history.noShowCount),
                  },
                ].map((item) => (
                  <article
                    key={item.label}
                    className="flex flex-col justify-between gap-1 rounded-2xl bg-violet-50 p-3 dark:bg-violet-950"
                  >
                    <span className="text-[10px] font-semibold leading-tight text-violet-800/80 dark:text-violet-200/80">
                      {item.label}
                    </span>
                    <span className="text-lg font-black tabular-nums text-violet-800 dark:text-violet-100">
                      {item.value}
                    </span>
                  </article>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground">
                {tx("Semana del", "Week of")}{" "}
                {new Date(history.weekStart).toLocaleDateString(
                  language === "es" ? "es-AR" : "en-US",
                  { day: "numeric", month: "short" },
                )}
              </p>
              <ul className="flex flex-col divide-y divide-violet-100 rounded-2xl border border-violet-100 bg-white dark:divide-violet-900 dark:border-violet-900 dark:bg-violet-950/50">
                {history.days.map((day) => (
                  <li key={day.date} className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs">
                    <span className="font-semibold">
                      {dayName(day.dayOfWeek)}{" "}
                      <span className="font-normal text-muted-foreground">
                        {new Date(day.date).toLocaleDateString(
                          language === "es" ? "es-AR" : "en-US",
                          { day: "2-digit", month: "2-digit" },
                        )}
                      </span>
                    </span>
                    <span className="flex items-center gap-3 tabular-nums text-muted-foreground">
                      <span>
                        {day.scheduledCount} {tx("hor.", "shifts")}
                      </span>
                      <span>{formatDurationShort(day.completedMs)}</span>
                      <span className={day.noShowCount > 0 ? "font-bold text-destructive" : ""}>
                        {day.noShowCount} {tx("NP", "NS")}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="text-[11px] text-muted-foreground">
                {tx(
                  "NP = no prestación de servicio: un horario agendado que terminó sin conexión. Los turnos cedidos por swap no cuentan.",
                  "NS = no-show: a booked shift that ended without a connection. Shifts swapped away do not count.",
                )}
              </p>
            </div>
          )}
        </div>
      </div>
    );
  }

  function renderOmniWallet() {
    return (
      <section className="flex flex-col gap-3 rounded-2xl border border-[#FBB44A]/60 bg-card p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-bold">$OMNI · {language === "es" ? "Billetera Rider" : "Rider wallet"}</h3>
            <p className="mt-1 whitespace-nowrap text-xl font-black tabular-nums sm:text-2xl">
              {riderOmniBalance} $OMNI
            </p>
          </div>
          {selectedRider.kycVerified && (
            <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-1 text-[10px] font-semibold text-primary">
              <BadgeCheck className="size-3.5" aria-hidden="true" />
              {language === "es" ? "Rider Verificado KYC" : "KYC-Verified Rider"}
            </span>
          )}
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={riderOmniBalance < 25}
          onClick={redeemRiderPriorityPass}
        >
          <Zap className="size-4" aria-hidden="true" />
          {language === "es"
            ? "25 $OMNI · Pase de Prioridad en Pedidos"
            : "25 $OMNI · Order Priority Pass"}
        </Button>
        {omniRedeemMessage && (
          <p role="status" className="text-xs text-muted-foreground">
            {omniRedeemMessage}
          </p>
        )}
        <article className="rounded-xl bg-secondary/70 p-3">
          <p className="flex items-center gap-2 text-sm font-bold">
            <MapPinned className="size-4 text-primary" aria-hidden="true" />
            Pi DEX / AMM
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {language === "es"
              ? "Proyección informativa: Q1 2027. No representa una integración ni una cotización activa."
              : "Informational outlook: Q1 2027. This is not an active integration or quote."}
          </p>
        </article>
      </section>
    );
  }

  function renderMenuDetails() {
    switch (menuPage) {
      case "messages":
        return (
          <div className="flex flex-col gap-3">
            {messages.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-border p-4 text-sm text-muted-foreground">
                {t("rider.noMessages")}
              </p>
            ) : (
              messages.map((message) => (
                <article
                  key={message.id}
                  className="rounded-2xl border border-border bg-card p-4"
                >
                  <div className="flex items-start gap-3">
                    <Bell className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold">{message.title}</h3>
                      {message.detail && (
                        <p className="mt-1 break-words text-xs text-muted-foreground">
                          {message.detail}
                        </p>
                      )}
                    </div>
                  </div>
                </article>
              ))
            )}
          </div>
        );
      case "hours":
        return (
          <div className="flex flex-col gap-4">
            <article className="rounded-2xl border border-border bg-card p-4">
              <p className="text-xs text-muted-foreground">
                {t("rider.hoursConnected")}
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums">
                {formatConnectionTime(connectedMs, t)}
              </p>
              <p className="mt-2 text-sm text-muted-foreground">
                {upcomingShiftMessage}
              </p>
            </article>
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  openSchedule("available");
                }}
                className="rounded-xl bg-violet-600 text-white hover:bg-violet-700"
              >
                <CalendarDays className="size-4" aria-hidden="true" />
                {language === "es" ? "Horarios" : "Shifts"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setMenuOpen(false);
                  openSchedule("history");
                }}
                className="rounded-xl border-violet-300 text-violet-700 hover:bg-violet-100"
              >
                {language === "es" ? "Historial" : "History"}
              </Button>
            </div>
          </div>
        );
      case "balance":
        return (
          <div className="flex flex-col gap-3">
            {renderOmniWallet()}
            <article className="rounded-2xl bg-[#593B8B] p-4 text-white">
              <p className="text-sm text-white/80">{t("rider.balance")}</p>
              <p className="mt-1 text-3xl font-bold tabular-nums">
                π {formatPi(earnedBalancePi)}
              </p>
            </article>
            {completedOrders.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-border p-4 text-sm text-muted-foreground">
                {t("rider.noCompletedDeliveries")}
              </p>
            ) : (
              completedOrders.map((order) => {
                const financials = calculateOrderFinancials(order, config);
                const bonus = order.riderPerformanceBonusPi ?? 0;
                const payout = financials.riderFeePi + bonus;
                return (
                  <article
                    key={order.id}
                    className="rounded-2xl border border-border bg-card p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-semibold">
                          {t("orders.orderLabel").replace("{id}", order.id)}
                        </h3>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {formatRiderDate(
                            order.deliveredAt ?? order.createdAt,
                            language,
                          )}
                        </p>
                      </div>
                      <span className="shrink-0 text-sm font-bold tabular-nums">
                        π {formatPi(payout)}
                      </span>
                    </div>
                    <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-border pt-3 text-xs">
                      <dt className="text-muted-foreground">
                        {t("rider.baseReward")}
                      </dt>
                      <dd className="text-right tabular-nums">
                        π {formatPi(financials.riderFeePi)}
                      </dd>
                      <dt className="text-muted-foreground">
                        {t("rider.performanceBonus")}
                      </dt>
                      <dd className="text-right tabular-nums">
                        π {formatPi(bonus)}
                      </dd>
                    </dl>
                  </article>
                );
              })
            )}
          </div>
        );
      case "payments":
        return (
          <div className="flex flex-col gap-3">
            <article className="rounded-2xl border border-[#FBB44A] bg-[#FBB44A]/15 p-4">
              <p className="text-sm font-semibold">
                {t("rider.nextWithdrawal")}
              </p>
              <p className="mt-1 text-sm">{t("rider.withdrawalNotScheduled")}</p>
              <p className="mt-2 text-xs text-muted-foreground">
                {t("rider.paymentsDemoNote")}
              </p>
            </article>
            <h3 className="text-sm font-semibold">
              {t("rider.paymentHistory")}
            </h3>
            {completedOrders.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-border p-4 text-sm text-muted-foreground">
                {t("rider.noPayments")}
              </p>
            ) : (
              completedOrders.map((order) => {
                const financials = calculateOrderFinancials(order, config);
                const payout =
                  financials.riderFeePi +
                  (order.riderPerformanceBonusPi ?? 0);
                return (
                  <article
                    key={order.id}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4"
                  >
                    <div>
                      <h3 className="text-sm font-semibold">
                        {t("orders.orderLabel").replace("{id}", order.id)}
                      </h3>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {formatRiderDate(
                          order.deliveredAt ?? order.createdAt,
                          language,
                        )}
                      </p>
                      <p className="mt-1 text-xs font-medium text-amber-700">
                        {t("rider.paymentPending")}
                      </p>
                    </div>
                    <span className="shrink-0 text-sm font-bold tabular-nums">
                      π {formatPi(payout)}
                    </span>
                  </article>
                );
              })
            )}
          </div>
        );
      case "profile":
        return (
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-sm">
              {t("rider.riderProfile")}
              <select
                value={selectedRiderId}
                onChange={(event) => setSelectedRiderId(event.target.value)}
                className="rounded-lg border border-input bg-background px-3 py-2"
              >
                {DEMO_RIDERS.map((rider) => (
                  <option key={rider.id} value={rider.id}>
                    {rider.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("rider.vehicle")}
              <select
                value={riderProfile.vehicle}
                onChange={(event) => {
                  if (isRiderVehicle(event.target.value)) {
                    updateRiderProfile(selectedRiderId, {
                      vehicle: event.target.value,
                    });
                  }
                }}
                className="rounded-lg border border-input bg-background px-3 py-2"
              >
                <option value="bike">{t("rider.vehicles.bike")}</option>
                <option value="motorcycle">
                  {t("rider.vehicles.motorcycle")}
                </option>
                <option value="car">{t("rider.vehicles.car")}</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("rider.insurancePolicy")}
              <input
                type="text"
                autoComplete="off"
                maxLength={100}
                value={riderProfile.insurancePolicyNumber}
                onChange={(event) =>
                  updateRiderProfile(selectedRiderId, {
                    insurancePolicyNumber: event.target.value,
                  })
                }
                className="rounded-lg border border-input bg-background px-3 py-2"
              />
            </label>
            <details className="rounded-xl bg-secondary/60 p-3 text-xs">
              <summary className="cursor-pointer font-semibold">
                {t("rider.agreementTitle")}
              </summary>
              <p className="mt-2 leading-relaxed">
                {t("rider.agreementText")}
              </p>
            </details>
            <p role="status" className="text-xs font-medium text-muted-foreground">
              {riderProfile.agreementAcceptedAt !== null
                ? t("rider.agreementSigned")
                : t("rider.agreementPending")}
            </p>
            <Button
              type="button"
              variant={
                riderProfile.agreementAcceptedAt !== null
                  ? "outline"
                  : "default"
              }
              disabled={
                !riderProfile.insurancePolicyNumber.trim() ||
                riderProfile.agreementAcceptedAt !== null
              }
              onClick={() => signIndependentAgreement(selectedRiderId)}
            >
              <CheckCircle2 className="size-4" aria-hidden="true" />
              {riderProfile.agreementAcceptedAt !== null
                ? t("rider.agreementSigned")
                : t("rider.signAgreement")}
            </Button>
          </div>
        );
      case "performance":
        return (
          <div className="flex flex-col gap-4">
            {renderOmniWallet()}
            <article className="rounded-2xl border border-border bg-card p-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-semibold">{t("rider.performance")}</h3>
                <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-bold text-primary">
                  {t(`rider.levels.${performance.level.key}`)}
                </span>
              </div>
              <p className="mt-2 text-2xl font-bold">
                {t("rider.points").replace("{count}", String(performance.points))}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {t("rider.completedPoints").replace(
                  "{count}",
                  String(performance.completedDeliveries),
                )}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {t("rider.punctualityPoints")}
              </p>
              <div className="mt-4 flex items-center justify-between text-xs">
                <span>{language === "es" ? "Aceptación" : "Acceptance rate"}</span>
                <span className="font-semibold">{acceptancePercent}%</span>
              </div>
              <div className="mt-4 flex items-center justify-between text-xs">
                <span>{t("rider.completionRate")}</span>
                <span className="font-semibold">{completionPercent}%</span>
              </div>
              <div
                role="progressbar"
                aria-label={t("rider.completionRate")}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={completionPercent}
                className="mt-1 h-2 overflow-hidden rounded-full bg-secondary"
              >
                <div
                  className="h-full rounded-full bg-primary"
                  style={{ width: `${completionPercent}%` }}
                />
              </div>
              <div className="mt-4 flex items-center justify-between text-xs">
                <span>{t("rider.progressToNextLevel")}</span>
                <span>{Math.round(performance.progressPercent)}%</span>
              </div>
              <div
                role="progressbar"
                aria-label={t("rider.progressToNextLevel")}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(performance.progressPercent)}
                className="mt-1 h-2 overflow-hidden rounded-full bg-secondary"
              >
                <div
                  className="h-full rounded-full bg-[#FBB44A]"
                  style={{ width: `${performance.progressPercent}%` }}
                />
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                {performance.nextLevel
                  ? t("rider.nextLevelProgress")
                      .replace(
                        "{level}",
                        t(`rider.levels.${performance.nextLevel.key}`),
                      )
                      .replace(
                        "{count}",
                        String(
                          performance.nextLevel.minPoints - performance.points,
                        ),
                      )
                  : t("rider.maxLevelReached")}
              </p>
            </article>
            <article className="rounded-2xl border border-border bg-card p-4">
              <p className="text-sm font-semibold">
                {t("rider.activeBonusPercent").replace(
                  "{percent}",
                  activeBonusPercent === null
                    ? "—"
                    : formatPi(activeBonusPercent),
                )}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {t("rider.levelBonus").replace(
                  "{amount}",
                  formatPi(performance.level.bonusPi),
                )}
              </p>
            </article>
          </div>
        );
      case "settings":
        return (
          <div className="flex flex-col gap-3">
            <label className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 text-sm">
              <span>{t("rider.orderNotifications")}</span>
              <input
                type="checkbox"
                checked={preferences.inAppOrderUpdates}
                onChange={(event) =>
                  updatePreferences({
                    inAppOrderUpdates: event.target.checked,
                  })
                }
                className="size-4 accent-primary"
              />
            </label>
            <label className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 text-sm">
              <span>{t("rider.shiftReminders")}</span>
              <input
                type="checkbox"
                checked={preferences.shiftReminders}
                onChange={(event) =>
                  updatePreferences({ shiftReminders: event.target.checked })
                }
                className="size-4 accent-primary"
              />
            </label>
            <section className="rounded-2xl border border-border bg-card p-4">
              <h3 className="text-sm font-semibold">{t("header.language")}</h3>
              <div className="mt-3 grid grid-cols-2 gap-2">
                {(["es", "en"] as const).map((option) => (
                  <Button
                    key={option}
                    type="button"
                    variant={language === option ? "default" : "outline"}
                    aria-pressed={language === option}
                    onClick={() => setLanguage(option)}
                  >
                    {option.toUpperCase()}
                  </Button>
                ))}
              </div>
            </section>
          </div>
        );
      default:
        return null;
    }
  }

  return (
    <div className="-mx-4 -mt-5">
      <section className="relative isolate h-[calc(100dvh-250px)] min-h-[420px] overflow-hidden bg-secondary/30">
        <RiderMap
          order={selectedRouteOrder}
          // No floating banner or manual GPS button: GPS follows the shift.
          showOverlay={false}
          simulatedRiderLocation={
            riderHasLiveGps
              ? riderLocation
              : previewMode && selectedRouteOrder
                ? getDemoRiderPosition(selectedRouteOrder)
                : riderLocation
          }
        />

        <header className="absolute inset-x-3 top-3 z-[1250] flex items-center justify-between gap-3">
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={t("rider.menu")}
            onClick={() => {
              setMenuPage("home");
              setMenuOpen(true);
            }}
            className="size-11 rounded-full border-border/70 bg-card/95 shadow-lg backdrop-blur"
          >
            <Menu className="size-5" aria-hidden="true" />
          </Button>

          <div className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={statusMenuOpen}
              aria-live="polite"
              onClick={() => setStatusMenuOpen((open) => !open)}
              className={`flex items-center gap-1.5 rounded-full border px-4 py-2 text-sm font-semibold shadow-lg backdrop-blur focus-visible:outline-2 focus-visible:outline-primary ${
                isPaused
                  ? "border-[#FBB44A]/70 bg-[#FFF9ED]/95 text-[#593B8B]"
                  : "border-border/70 bg-card/95"
              }`}
            >
              {isPaused
                ? `⏸️ ${language === "es" ? "En pausa" : "Paused"} · ${pauseCountdown}`
                : isOnline
                  ? t("rider.statusOn")
                  : language === "es"
                    ? "⚪ Sin turno"
                    : "⚪ Off shift"}
              <ChevronRight
                className={`size-3.5 transition-transform ${statusMenuOpen ? "rotate-90" : ""}`}
                aria-hidden="true"
              />
            </button>
            {statusMenuOpen && (
              <div
                role="menu"
                className="absolute left-1/2 top-full z-[1300] mt-2 w-56 -translate-x-1/2 rounded-2xl border border-border bg-card p-2 shadow-2xl"
              >
                {!isOnline ? (
                  <p className="p-2 text-xs text-muted-foreground">
                    {language === "es"
                      ? "Tu turno no está iniciado. Usá Comenzar en el panel de abajo."
                      : "Your shift has not started. Use Start in the panel below."}
                  </p>
                ) : (
                  <>
                    {isPaused ? (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={requestResume}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-[#593B8B] hover:bg-secondary"
                      >
                        <Play className="size-4" aria-hidden="true" />
                        {language === "es" ? "Reanudar" : "Resume"} ({pauseCountdown})
                      </button>
                    ) : (
                      ([10, 20, 30] as const).map((minutes) => (
                        <button
                          key={minutes}
                          type="button"
                          role="menuitem"
                          onClick={() => requestPause(minutes)}
                          className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-sm font-medium hover:bg-secondary"
                        >
                          <Pause className="size-4 text-[#593B8B]" aria-hidden="true" />
                          {language === "es"
                            ? `Pausar ${minutes} min`
                            : `Pause ${minutes} min`}
                        </button>
                      ))
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={requestEndShift}
                      className="mt-1 flex w-full items-center gap-2 rounded-xl border-t border-border px-3 py-2.5 text-left text-sm font-medium text-destructive hover:bg-destructive/10"
                    >
                      <X className="size-4" aria-hidden="true" />
                      {t("rider.endShift")}
                    </button>
                    {myDeliveries.length > 0 && (
                      <p className="px-3 pb-1 text-[11px] text-muted-foreground">
                        {language === "es"
                          ? "Con un pedido activo no se puede finalizar el turno."
                          : "You cannot end your shift with an active order."}
                      </p>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={t("rider.helpLabel")}
            onClick={() => {
              setIncidentReported(false);
              setHelpReason(null);
              setHelpSelection(null);
              setActionNotice(null);
              setHelpOpen(true);
            }}
            className="size-11 rounded-full border-border/70 bg-card/95 shadow-lg backdrop-blur"
          >
            <Headphones className="size-5" aria-hidden="true" />
          </Button>
        </header>

        <div
          className={`absolute inset-x-2 bottom-2 z-[1200] max-h-[58%] overflow-y-auto overscroll-contain scroll-smooth rounded-3xl border shadow-2xl backdrop-blur-md ${
            isOnline
              ? "border-border/70 bg-card/95"
              : "border-violet-200 bg-violet-50/95 dark:border-violet-800 dark:bg-violet-950/90"
          }`}
        >
          <div className="flex flex-col gap-3 p-3">
            {actionNotice && (
              <p role="status" className="rounded-xl bg-primary/10 p-3 text-xs text-primary">
                {actionNotice}
              </p>
            )}
            {!isOnline && (
              <section aria-label={t("rider.nextShiftTitle")} className="flex flex-col gap-3">
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    onClick={() => beginShift("high_demand")}
                    disabled={!shiftStatus.canStartHighDemand}
                    className="h-12 rounded-xl bg-violet-600 font-semibold text-white shadow-sm hover:bg-violet-700 disabled:bg-violet-200 disabled:text-violet-700 disabled:opacity-100 dark:disabled:bg-violet-900 dark:disabled:text-violet-300"
                  >
                    <Zap className="size-4" aria-hidden="true" />
                    {t("rider.startShift")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => openSchedule("available")}
                    className="h-12 rounded-xl border border-violet-300 bg-white font-semibold text-violet-700 hover:bg-violet-100 hover:text-violet-800 dark:border-violet-700 dark:bg-violet-950 dark:text-violet-200 dark:hover:bg-violet-900"
                  >
                    <CalendarDays className="size-4" aria-hidden="true" />
                    {t("rider.schedule")}
                  </Button>
                </div>
                {shiftStartHint && (
                  <p className="text-center text-xs text-violet-800/80 dark:text-violet-200/80">
                    {shiftStartHint}
                  </p>
                )}

                {shiftWindow && (
                  <article
                    className={`rounded-2xl border p-3 ${
                      shiftReady
                        ? "border-violet-500 bg-white dark:bg-violet-900/60"
                        : "border-violet-200 bg-white/80 dark:border-violet-800 dark:bg-violet-950/60"
                    }`}
                  >
                    {shiftReady ? (
                      <p role="status" className="text-sm font-bold text-violet-700 dark:text-violet-200">
                        {language === "es"
                          ? "✅ Estás listo para empezar el turno que agendaste"
                          : "✅ You're ready to start the shift you booked"}
                      </p>
                    ) : (
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-violet-700/80 dark:text-violet-300">
                        {t("rider.nextShiftTitle")}
                      </p>
                    )}
                    <p className="mt-1 text-sm font-bold">{shiftWindowLabel}</p>
                    <p className="flex items-center gap-1 text-sm text-muted-foreground">
                      <MapPin className="size-3.5" aria-hidden="true" />
                      {language === "es" ? "Zona" : "Zone"} {shiftZoneName}
                    </p>
                    {shiftHighlight && (
                      <p className="mt-2 text-xs font-semibold text-violet-700 dark:text-violet-200">
                        {shiftHighlight}
                      </p>
                    )}
                    <Button
                      type="button"
                      onClick={() => beginShift("scheduled")}
                      disabled={!shiftReady}
                      className="mt-3 h-11 w-full rounded-xl bg-violet-600 font-semibold text-white shadow-sm hover:bg-violet-700 disabled:bg-violet-200 disabled:text-violet-700 disabled:opacity-100 dark:disabled:bg-violet-900 dark:disabled:text-violet-300"
                    >
                      <Zap className="size-4" aria-hidden="true" />
                      {language === "es" ? "Comenzar este turno" : "Start this shift"}
                    </Button>
                    {!shiftReady && (
                      <p className="mt-1 text-center text-[11px] text-violet-800/70 dark:text-violet-200/70">
                        {language === "es"
                          ? "Se habilita 30 min antes del horario."
                          : "Opens 30 min before the start time."}
                      </p>
                    )}
                  </article>
                )}

                {renderDemoTools()}
              </section>
            )}

            {isPaused && (
              <p role="status" className="rounded-xl border border-[#FBB44A]/60 bg-[#FFF9ED] p-3 text-xs text-[#593B8B]">
                {language === "es"
                  ? `En pausa ${pauseCountdown}. No recibís pedidos nuevos; tus pedidos activos siguen abajo. Volvés solo a Repartiendo al terminar.`
                  : `Paused ${pauseCountdown}. You get no new orders; your active orders stay below. You go back to Delivering automatically.`}
              </p>
            )}

            {myDeliveries.length > 0 && (
              <section aria-labelledby="rider-active" className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <h2
                    id="rider-active"
                    className="text-xs font-bold uppercase tracking-wide text-muted-foreground"
                  >
                    {t("rider.activeSection")} ({myDeliveries.length})
                  </h2>
                  {myDeliveries.length > 1 && (
                    <label className="flex items-center gap-2">
                      <span className="sr-only">{t("rider.selectRoute")}</span>
                      <select
                        aria-label={t("rider.selectRoute")}
                        value={selectedRouteOrder?.id ?? ""}
                        onChange={(event) => setSelectedRouteOrderId(event.target.value)}
                        className="max-w-40 rounded-md border border-input bg-background px-2 py-1 text-xs"
                      >
                        {myDeliveries.map((order) => (
                          <option key={order.id} value={order.id}>
                            {order.id} · {order.isCourier
                              ? language === "es"
                                ? "Mandado Express"
                                : "Express Errand"
                              : getStore(order.storeId)?.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
                {myDeliveries.map((order) => (
                  <RiderTaskCard
                    key={order.id}
                    order={order}
                    config={config}
                    bonusPi={performance.level.bonusPi}
                    t={t}
                    language={language}
                    statusLabel={t(
                      order.pickedUp
                        ? "rider.mapDeliveryStage"
                        : "rider.mapPickupStage",
                    )}
                    action={
                      order.pickedUp
                        ? {
                            label: t("rider.deliver"),
                            Icon: CheckCircle2,
                            onClick: () => finishDelivery(order),
                            disabled:
                              order.deliveryPin !== undefined &&
                              !/^\d{4}$/.test(deliveryPinInputs[order.id] ?? ""),
                          }
                        : {
                            label: t("rider.confirmPickup"),
                            Icon: CheckCircle2,
                            onClick: () => handlePickupConfirmation(order),
                            disabled: !/^\d{4}$/.test(pickupPinInputs[order.id] ?? ""),
                          }
                    }
                    extra={
                      !order.pickedUp ? (
                        <div className="mt-3 flex flex-col gap-2 rounded-xl bg-secondary/60 p-3">
                          <label className="flex flex-col gap-1 text-xs font-semibold">
                            {language === "es" ? "PIN de retiro (4 dígitos)" : "Pickup PIN (4 digits)"}
                            <input
                              inputMode="numeric"
                              autoComplete="off"
                              maxLength={4}
                              pattern="[0-9]{4}"
                              value={pickupPinInputs[order.id] ?? ""}
                              onChange={(event) => {
                                const value = event.target.value.replace(/\D/g, "").slice(0, 4);
                                setSelectedRouteOrderId(order.id);
                                setPickupPinInputs((current) => ({
                                  ...current,
                                  [order.id]: value,
                                }));
                                setActionNotice(null);
                              }}
                              className="rounded-lg border border-input bg-background px-3 py-2 font-mono text-lg tracking-[0.3em]"
                            />
                          </label>
                          {previewMode && order.pickupPin && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                setPickupPinInputs((current) => ({
                                  ...current,
                                  [order.id]: order.pickupPin ?? "",
                                }))
                              }
                            >
                              {language === "es"
                                ? "Autocompletar PIN (Demo)"
                                : "Autofill PIN (Demo)"}
                            </Button>
                          )}
                        </div>
                      ) : (
                        <>
                        {renderContactPanel(order)}
                        {order.deliveryPin && (
                        <div className="mt-3 flex flex-col gap-2 rounded-xl bg-secondary/60 p-3">
                          <label className="flex flex-col gap-1 text-xs font-semibold">
                            {language === "es"
                              ? "PIN de entrega del cliente (4 dígitos)"
                              : "Customer delivery PIN (4 digits)"}
                            <input
                              inputMode="numeric"
                              autoComplete="off"
                              maxLength={4}
                              pattern="[0-9]{4}"
                              value={deliveryPinInputs[order.id] ?? ""}
                              onChange={(event) => {
                                const value = event.target.value.replace(/\D/g, "").slice(0, 4);
                                setSelectedRouteOrderId(order.id);
                                setDeliveryPinInputs((current) => ({
                                  ...current,
                                  [order.id]: value,
                                }));
                                setActionNotice(null);
                              }}
                              className="rounded-lg border border-input bg-background px-3 py-2 font-mono text-lg tracking-[0.3em]"
                            />
                          </label>
                          <p className="text-[11px] text-muted-foreground">
                            {language === "es"
                              ? "Pedile el código al cliente al entregar el pedido."
                              : "Ask the customer for the code when handing over the order."}
                          </p>
                          {previewMode && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                setDeliveryPinInputs((current) => ({
                                  ...current,
                                  [order.id]: order.deliveryPin ?? "",
                                }))
                              }
                            >
                              {language === "es"
                                ? "Autocompletar PIN (Demo)"
                                : "Autofill PIN (Demo)"}
                            </Button>
                          )}
                        </div>
                        )}
                        </>
                      )
                    }
                  />
                ))}
              </section>
            )}

            {/* Read-only: orders still in the kitchen, with the store's estimate. */}
            {isDelivering && preparingOrders.length > 0 && (
              <section aria-labelledby="rider-preparing" className="flex flex-col gap-2">
                <h2
                  id="rider-preparing"
                  className="text-xs font-bold uppercase tracking-wide text-muted-foreground"
                >
                  {language === "es" ? "En preparación" : "Being prepared"} ({preparingOrders.length})
                </h2>
                <ul className="flex flex-col gap-2">
                  {preparingOrders.map((order) => (
                    <li
                      key={order.id}
                      className="rounded-xl border border-border bg-card p-3"
                    >
                      <p className="text-sm font-semibold">
                        {getStore(order.storeId)?.name ?? order.storeId}
                        <span className="font-normal text-muted-foreground"> · {order.id}</span>
                      </p>
                      {order.prepTimeMinutes === undefined ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          {language === "es" ? "Sin tiempo estimado." : "No estimate yet."}
                        </p>
                      ) : (
                        <PrepEstimateNotice order={order} compact />
                      )}
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {language === "es"
                          ? "Se puede tomar cuando el comercio lo marque listo."
                          : "You can take it once the store marks it ready."}
                      </p>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Available orders only while on shift and not paused. */}
            {isDelivering && (
              <section aria-labelledby="rider-ready" className="flex flex-col gap-2">
                <h2
                  id="rider-ready"
                  className="text-xs font-bold uppercase tracking-wide text-muted-foreground"
                >
                  {t("rider.readySection")} ({available.length})
                </h2>
                {activeRiders.length === 0 && (
                  <p role="status" className="rounded-xl bg-secondary px-3 py-2 text-xs">
                    {t("rider.pausedRiders")}
                  </p>
                )}
                {available.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                    {t("rider.noReadyDesc")}
                  </p>
                ) : (
                  available.map((order) => (
                    <RiderTaskCard
                      key={order.id}
                      order={order}
                      config={config}
                      bonusPi={performance.level.bonusPi}
                      t={t}
                      language={language}
                      statusLabel={t("rider.readySection")}
                      estimateVehicle={riderProfiles[selectedRiderId]?.vehicle ?? "bike"}
                      action={{
                        label: language === "es" ? "Aceptar" : "Accept",
                        Icon: Bike,
                        onClick: () => acceptAvailableOrder(order),
                        disabled: !isActorActive(selectedRiderId),
                      }}
                      secondaryAction={{
                        label: language === "es" ? "Rechazar" : "Reject",
                        Icon: X,
                        onClick: () => rejectAvailableOrder(order),
                        disabled: !isActorActive(selectedRiderId),
                      }}
                    />
                  ))
                )}
              </section>
            )}

            {isOnline && completed.length > 0 && (
              <details className="rounded-xl border border-border/80 bg-background/90 p-3">
                <summary className="cursor-pointer text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  {t("rider.completedSection")} ({completed.length})
                </summary>
                <div className="mt-2 flex flex-col gap-2">
                  {completed.map((order) => (
                    <RiderTaskCard
                      key={order.id}
                      order={order}
                      config={config}
                      bonusPi={0}
                      t={t}
                      language={language}
                      statusLabel={t("status.delivered")}
                    />
                  ))}
                </div>
              </details>
            )}

            {(storageError || riderMetricsError) && (
              <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-xs text-destructive">
                {t("rider.errorStorage")}
              </p>
            )}
          </div>
        </div>
      </section>

      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent
          // Rendimiento opens centered in the mobile column instead of the
          // left edge of a desktop screen.
          side={menuPage === "performance" ? "bottom" : "left"}
          closeLabel={t("rider.close")}
          className={
            menuPage === "performance"
              ? "mx-auto h-[90dvh] w-full max-w-md gap-0 overflow-y-auto rounded-t-3xl p-0"
              : "w-[88vw] max-w-sm gap-0 overflow-y-auto p-0"
          }
        >
          {menuPage === "home" ? (
            <>
              <SheetHeader
                className="border-b-0 p-5 pr-14 text-left text-white"
                style={{ backgroundColor: "#593B8B" }}
              >
                <SheetTitle className="text-2xl font-bold text-white">
                  {t("rider.greeting").replace(
                    "{name}",
                    selectedRider?.name ?? t("rider.demoName"),
                  )}{" "}
                  👋
                </SheetTitle>
                <SheetDescription className="text-white/80">
                  {t("rider.drawerSubtitle")}
                </SheetDescription>
              </SheetHeader>
              <div className="flex flex-col gap-4 p-4">
                {(storageError || riderMetricsError) && (
                  <p
                    role="alert"
                    className="rounded-xl bg-destructive/10 p-3 text-xs text-destructive"
                  >
                    {t("rider.errorStorage")}
                  </p>
                )}
                <div className="grid grid-cols-2 gap-3">
                  {RIDER_MENU_CARDS.map(({ page, icon: Icon, label }) => (
                    <button
                      key={page}
                      type="button"
                      onClick={() => setMenuPage(page)}
                      className="relative flex aspect-square flex-col items-start justify-between rounded-2xl border border-border bg-card p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      <Icon className="size-6 text-[#593B8B]" aria-hidden="true" />
                      <span className="text-sm font-semibold">
                        {t(`rider.menuCards.${label}`)}
                      </span>
                      {page === "messages" && (
                        <span
                          className="absolute right-3 top-3 min-w-6 rounded-full px-1.5 py-0.5 text-center text-xs font-bold"
                          style={{
                            backgroundColor: "#FBB44A",
                            color: "#593B8B",
                          }}
                          aria-label={`${t("rider.menuCards.messages")}: ${messages.length}`}
                        >
                          {messages.length}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
                <nav aria-label={t("rider.menuNavigation")}>
                  <ul className="divide-y divide-border">
                    {RIDER_MENU_LINKS.map(({ page, icon: Icon, label }) => (
                      <li key={page}>
                        <button
                          type="button"
                          onClick={() => setMenuPage(page)}
                          className="flex w-full items-center gap-3 py-4 text-left text-sm font-medium focus-visible:outline-2 focus-visible:outline-primary"
                        >
                          <Icon className="size-5 text-[#593B8B]" aria-hidden="true" />
                          <span className="flex-1">
                            {t(`rider.menuLinks.${label}`)}
                          </span>
                          <ChevronRight
                            className="size-4 text-muted-foreground"
                            aria-hidden="true"
                          />
                        </button>
                      </li>
                    ))}
                  </ul>
                </nav>
                <Button
                  type="button"
                  variant={isOnline ? "outline" : "default"}
                  onClick={() => {
                    if (isOnline) {
                      requestEndShift();
                    } else {
                      beginShift();
                    }
                    setMenuOpen(false);
                  }}
                  className="w-full"
                >
                  {isOnline ? (
                    <X className="size-4" aria-hidden="true" />
                  ) : (
                    <Zap className="size-4" aria-hidden="true" />
                  )}
                  {isOnline ? t("rider.endShift") : t("rider.startShift")}
                </Button>
              </div>
            </>
          ) : (
            <>
              <SheetHeader className="border-b border-border p-4 pr-14 text-left">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setMenuPage("home")}
                  className="w-fit justify-start px-0 text-[#593B8B]"
                >
                  <ArrowLeft className="size-4" aria-hidden="true" />
                  {t("rider.back")}
                </Button>
                <SheetTitle>
                  {t(`rider.menuPages.${menuPage}`)}
                </SheetTitle>
              </SheetHeader>
              <div className="flex flex-col gap-3 p-4">
                {(storageError || riderMetricsError) && (
                  <p
                    role="alert"
                    className="rounded-xl bg-destructive/10 p-3 text-xs text-destructive"
                  >
                    {t("rider.errorStorage")}
                  </p>
                )}
                {renderMenuDetails()}
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      <Sheet
        open={scheduleOpen}
        onOpenChange={(open) => {
          setScheduleOpen(open);
          if (!open) setScheduleNotice(null);
        }}
      >
        <SheetContent
          side="bottom"
          closeLabel={t("rider.close")}
          // Same centered phone width as the Rider app, also on desktop.
          className="mx-auto flex h-[88dvh] w-full max-w-md flex-col gap-3 rounded-t-3xl border-violet-200 bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] dark:border-violet-800 dark:bg-background"
        >
          <SheetHeader className="p-0 pr-8 text-left">
            <SheetTitle className="text-violet-900 dark:text-violet-100">
              {language === "es" ? "Horarios de conexión" : "Connection shifts"}
            </SheetTitle>
            <SheetDescription>
              {language === "es"
                ? "Agendá franjas por día y zona. Cada horario se repite todas las semanas."
                : "Book bands by day and zone. Each shift repeats every week."}
            </SheetDescription>
          </SheetHeader>
          {renderScheduleBody()}
        </SheetContent>
      </Sheet>

      <Sheet open={helpOpen} onOpenChange={setHelpOpen}>
        <SheetContent
          side="bottom"
          closeLabel={t("rider.close")}
          className="rounded-t-3xl p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
        >
          <SheetHeader className="p-0 pr-8 text-left">
            <SheetTitle>{t("rider.incidentTitle")}</SheetTitle>
            <SheetDescription>{t("rider.incidentDescription")}</SheetDescription>
          </SheetHeader>
          <div className="flex flex-col gap-2">
            {selectedRouteOrder && myDeliveries.length > 1 ? (
              <label className="flex flex-col gap-1 text-sm font-semibold">
                {language === "es"
                  ? "Pedido sobre el que actúa esta ayuda:"
                  : "Order this help applies to:"}
                <select
                  value={selectedRouteOrder.id}
                  onChange={(event) => {
                    setSelectedRouteOrderId(event.target.value);
                    setHelpReason(null);
                  }}
                  className="rounded-md border border-input bg-background px-2 py-1.5 text-sm"
                >
                  {myDeliveries.map((order) => (
                    <option key={order.id} value={order.id}>
                      {order.id} ·{" "}
                      {order.pickedUp
                        ? language === "es"
                          ? "retirado"
                          : "picked up"
                        : language === "es"
                          ? "por retirar"
                          : "to pick up"}
                    </option>
                  ))}
                </select>
              </label>
            ) : selectedRouteOrder ? (
              <p className="text-sm font-semibold">
                {t("orders.orderLabel").replace("{id}", selectedRouteOrder.id)}
              </p>
            ) : null}
            {helpSelection && (
              <Button
                type="button"
                variant="ghost"
                className="w-fit justify-start px-0"
                onClick={() => {
                  setHelpSelection(null);
                  setHelpReason(null);
                }}
              >
                <ArrowLeft className="size-4" aria-hidden="true" />
                {t("rider.back")}
              </Button>
            )}
            {!helpSelection ? (
              <div className="max-h-[55dvh] overflow-y-auto">
                {(
                  ["store", "customer", "vehicle", "operations"] as const
                ).map((category, categoryIndex) => (
                  <details
                    key={category}
                    open={categoryIndex === 0}
                    className="border-b border-border py-2"
                  >
                    <summary className="cursor-pointer py-2 text-sm font-bold text-[#593B8B]">
                      {t(`rider.help.categories.${category}`)}
                    </summary>
                    <div className="mt-2 flex flex-col gap-2">
                      {RIDER_HELP_OPTIONS.filter(
                        (option) =>
                          option.categoryKey ===
                          `rider.help.categories.${category}`,
                      ).map((option) => (
                        <Button
                          key={option.id}
                          type="button"
                          variant="outline"
                          disabled={option.special !== undefined && !selectedRouteOrder}
                          className="h-auto min-h-11 justify-start whitespace-normal py-2 text-left"
                          onClick={() => {
                            setHelpSelection(option.id);
                            setHelpReason(
                              option.special && selectedRouteOrder
                                ? option.special
                                : null,
                            );
                            setIncidentReported(false);
                            setActionNotice(null);
                          }}
                        >
                          {t(option.issueKey)}
                        </Button>
                      ))}
                    </div>
                  </details>
                ))}
                {!selectedRouteOrder && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    {t("rider.help.activeOrderRequired")}
                  </p>
                )}
              </div>
            ) : (
              <>
                {helpReason === "store_delay" && selectedRouteOrder && (
                  <div className="flex flex-col gap-3 rounded-xl border border-border p-3">
                    <p className="text-sm">
                      {t("rider.help.protocols.storeNotReady")}
                    </p>
                    <p className="text-sm">
                      {storeWait.arrivedAt !== null &&
                      storeWait.orderId === selectedRouteOrder.id
                        ? language === "es"
                          ? "Llegada registrada. Espera mínima: 4 minutos."
                          : "Arrival recorded. Minimum wait: 4 minutes."
                        : riderHasLiveGps
                          ? language === "es"
                            ? "Acercate a menos de 150 m del local para registrar la llegada."
                            : "Get within 150 m of the store to record arrival."
                          : language === "es"
                            ? "Activá GPS y llegá al local."
                            : "Enable GPS and arrive at the store."}
                    </p>
                    {previewMode &&
                      !riderHasLiveGps &&
                      storeWait.arrivedAt === null && (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={confirmArrivalAtStore}
                        >
                          {language === "es"
                            ? "Confirmar llegada al local (Demo)"
                            : "Confirm arrival at store (Demo)"}
                        </Button>
                      )}
                    {storeWait.arrivedAt !== null &&
                      storeWait.orderId === selectedRouteOrder.id && (
                        <>
                          <p role="timer" aria-live="polite" className="font-mono text-lg font-bold">
                            {String(Math.floor(storeWaitRemainingMs / 60_000)).padStart(2, "0")}:
                            {String(Math.floor((storeWaitRemainingMs % 60_000) / 1000)).padStart(2, "0")}
                          </p>
                          {previewMode && (
                            <Button
                              type="button"
                              variant="outline"
                              onClick={simulateFourMinuteWait}
                            >
                              {language === "es"
                                ? "Simular 4 min de espera (Demo)"
                                : "Simulate 4-minute wait (Demo)"}
                            </Button>
                          )}
                        </>
                      )}
                    <Button
                      type="button"
                      disabled={!canReassignForStoreDelay || selectedRouteOrder.pickedUp}
                      onClick={() => completeReassignment("store_delay")}
                    >
                      {t("rider.help.releaseWithoutPenalty")}
                    </Button>
                  </div>
                )}
                {helpReason === "own_problem" && selectedRouteOrder && (
                  <div className="flex flex-col gap-3 rounded-xl border border-border p-3">
                    <p className="text-sm">
                      {t(
                        RIDER_HELP_OPTIONS.find(
                          (option) => option.id === helpSelection,
                        )?.protocolKey ?? "rider.help.protocols.vehicleMechanical",
                      )}
                    </p>
                        {selectedRouteOrder.pickedUp ? (
                          <p role="alert" className="text-sm font-semibold text-destructive">
                            {pickedUpReleaseNotice}
                          </p>
                        ) : (
                          <p className="text-sm text-muted-foreground">
                            {language === "es"
                              ? `Se liberará el pedido y se descontarán hasta ${RIDER_ISSUE_OMNI_PENALTY} $OMNI y ${RIDER_ISSUE_POINT_PENALTY} puntos.`
                              : `The order will be released and up to ${RIDER_ISSUE_OMNI_PENALTY} $OMNI and ${RIDER_ISSUE_POINT_PENALTY} points will be deducted.`}
                          </p>
                        )}
                        <Button
                          type="button"
                          disabled={selectedRouteOrder.pickedUp}
                          onClick={() => completeReassignment("own_problem")}
                        >
                          {t("rider.help.confirmPenalty")}
                        </Button>
                  </div>
                )}
                {helpSelection &&
                  !helpReason &&
                  (() => {
                    const option = RIDER_HELP_OPTIONS.find(
                      (item) => item.id === helpSelection,
                    );
                    if (!option) return null;
                    // "Cliente ausente": after pickup, at least one recorded
                    // contact attempt (message or call) is required first.
                    const absentCustomer = option.id === "customer_no_response";
                    const contactAttempts =
                      absentCustomer && selectedRouteOrder
                        ? getRiderContactAttempts(selectedRouteOrder)
                        : [];
                    const lastAttempt = contactAttempts[contactAttempts.length - 1];
                    const contactRequired =
                      absentCustomer &&
                      selectedRouteOrder?.pickedUp === true &&
                      contactAttempts.length === 0;
                    return (
                      <div className="flex flex-col gap-3 rounded-xl border border-border p-3">
                        <p className="font-semibold">{t(option.issueKey)}</p>
                        <p className="text-sm text-muted-foreground">
                          {t(option.protocolKey)}
                        </p>
                        {absentCustomer && selectedRouteOrder && (
                          selectedRouteOrder.pickedUp ? (
                            contactAttempts.length > 0 && lastAttempt ? (
                              <p
                                role="status"
                                className="rounded-xl border border-violet-300 bg-violet-50 p-3 text-xs font-semibold text-violet-900 dark:border-violet-700 dark:bg-violet-950 dark:text-violet-100"
                              >
                                {tx(
                                  `✅ Contacto previo registrado: ${contactAttempts.length} intento(s). Último a las ${formatContactTime(lastAttempt.at)} (${lastAttempt.channel === "call" ? "llamada" : "mensaje"}).`,
                                  `✅ Prior contact recorded: ${contactAttempts.length} attempt(s). Last at ${formatContactTime(lastAttempt.at)} (${lastAttempt.channel}).`,
                                )}
                              </p>
                            ) : (
                              <p
                                role="alert"
                                className="rounded-xl border border-[#E5A000] bg-[#FFF3D9] p-3 text-xs font-semibold text-[#704A00]"
                              >
                                {tx(
                                  "⚠️ Sin intentos de contacto registrados. Antes de reportar cliente ausente, enviá un mensaje o llamá desde la tarjeta de entrega.",
                                  "⚠️ No contact attempts recorded. Before reporting an absent customer, send a message or call from the delivery card.",
                                )}
                              </p>
                            )
                          ) : (
                            <p className="text-xs text-muted-foreground">
                              {tx(
                                "El requisito de contacto previo aplica después de retirar el pedido.",
                                "The prior-contact requirement applies after pickup.",
                              )}
                            </p>
                          )
                        )}
                        {contactRequired && selectedRouteOrder && renderContactPanel(selectedRouteOrder)}
                        <Button
                          type="button"
                          disabled={incidentReported || contactRequired}
                          onClick={() => createRiderSupportTicket(option.id)}
                        >
                          {incidentReported
                            ? t("rider.incidentReported")
                            : t("rider.help.createTicket")}
                        </Button>
                      </div>
                    );
                  })()}
              </>
            )}
            {incidentReported && (
              <p role="status" className="rounded-xl bg-primary/10 p-3 text-sm text-primary">
                {t("rider.incidentReported")}
              </p>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
