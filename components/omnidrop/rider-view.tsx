"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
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
  Gift,
  ArrowLeft,
  Headphones,
  MapPinned,
  MapPin,
  Menu,
  MessageSquare,
  Phone,
  Settings,
  TrendingUp,
  Trophy,
  UserRound,
  Wallet,
  X,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useOmnidrop } from "@/lib/omnidrop/store";
import {
  alertSoundReady,
  armAlertSoundUnlock,
  playHornAlert,
  unlockAlertSound,
  useAlertSound,
  useNewItemAlert,
} from "@/lib/omnidrop/sound";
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
  customerWhatsAppUrl,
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
  AUTO_PAUSE_MINUTES,
  AUTO_PAUSE_REJECTION_LIMIT,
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
import { sessionAuthHeaders } from "@/lib/omnidrop/session-client";
import { isTestnetEnv } from "@/lib/system-config";
import { ONBOARDING_POLL_MS, riderOnboardingStep } from "@/lib/omnidrop/rider-onboarding";
import { useOperatorAccess } from "@/components/omnidrop/preview-access-screen";
import { RiderStatusSheet, type RiderStatusView } from "@/components/omnidrop/rider-status-sheet";
import { RiderHelpSheet } from "@/components/omnidrop/rider-help-sheet";
import {
  RiderHubSheet,
  getExternalRouteUrl,
  useRiderNavigationPreference,
  type RiderHubView,
} from "@/components/omnidrop/rider-hub-sheets";
import type { Coordinates } from "@/lib/omnidrop/data";
import { ACTIVE_CITY } from "@/lib/omnidrop/cities";
import {
  WEAK_MAX_MS,
  freshnessLabel,
  isLowAccuracy,
  locationAgeMs,
  lowAccuracyNotice,
  usableForArrival,
} from "@/lib/omnidrop/location-freshness";
import { shiftEndPhase } from "@/lib/omnidrop/shift-end";

// Bloque 7C: companion app status and download link.
type CompanionStatus = {
  ok?: boolean;
  linked?: boolean;
  lastSeenAt?: number | null;
  online?: boolean;
  /** Bloque 2a: the phone's heartbeat is recent, whatever its GPS does. */
  appAlive?: boolean;
  shiftState?: "offline" | "starting" | "available" | "on_delivery" | "paused" | "degraded";
  schemaUpdateRequired?: boolean;
  reason?: string;
};
// R1: a freshly generated credential is kept here until the phone signals (or the rider closes it).
const PENDING_LINK_KEY = "omnidrop_device_link_pending";
type PendingDeviceLink = { token: string; riderId: string; createdAt: number };

function readPendingLink(): PendingDeviceLink | null {
  try {
    const value = JSON.parse(window.sessionStorage.getItem(PENDING_LINK_KEY) ?? "null") as unknown;
    if (!value || typeof value !== "object") return null;
    const link = value as Partial<PendingDeviceLink>;
    return typeof link.token === "string" && typeof link.riderId === "string" && typeof link.createdAt === "number"
      ? (link as PendingDeviceLink)
      : null;
  } catch {
    return null;
  }
}

function writePendingLink(link: PendingDeviceLink | null) {
  try {
    if (link) window.sessionStorage.setItem(PENDING_LINK_KEY, JSON.stringify(link));
    else window.sessionStorage.removeItem(PENDING_LINK_KEY);
  } catch {
    // Storage blocked: the box still shows until the page reloads.
  }
}

/**
 * R1: try omnidrop-rider://start from a hidden iframe. Assigning it to
 * window.location could replace OmniDrop with an error page in Pi Browser
 * when the scheme is unknown; an iframe never leaves the page.
 */
function openCompanionApp() {
  try {
    const frame = document.createElement("iframe");
    frame.style.display = "none";
    frame.src = "omnidrop-rider://start";
    document.body.appendChild(frame);
    window.setTimeout(() => frame.remove(), 2000);
  } catch {
    // Blocked: the status polling decides.
  }
}

/** F6.1: onboarding choices kept for this tab ("Ahora no", install confirmed). */
const ONBOARDING_LATER_KEY = "omnidrop_rider_onboarding_later";
const INSTALL_CONFIRMED_KEY = "omnidrop_rider_install_confirmed";
function readSessionFlag(key: string): boolean {
  try {
    return window.sessionStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}
function writeSessionFlag(key: string, on: boolean) {
  try {
    if (on) window.sessionStorage.setItem(key, "1");
    else window.sessionStorage.removeItem(key);
  } catch {
    // Storage blocked: the choice lasts until the page reloads.
  }
}

const COMPANION_APK_URL =
  "https://github.com/zoppilautaro-debug/omnidrop/releases/latest/download/omnidrop-pi-rider.apk";

const RiderMap = dynamic(
  () => import("@/components/omnidrop/rider-map").then((module) => module.RiderMap),
  { ssr: false, loading: () => <div className="absolute inset-0 animate-pulse bg-secondary" /> },
);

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
const RIDER_ISSUE_POINT_PENALTY = 20;
const RIDER_ISSUE_OMNI_PENALTY = 5;
const STORE_WAIT_MS = 4 * 60 * 1000;

type RiderMenuPage =
  | "home"
  | "messages"
  | "balance"
  | "profile"
  | "performance";

/** Side menu entries: drawer pages, the status/group sheet or the rider hub. */
type RiderMenuEntry =
  | "messages"
  | "hours"
  | "balance"
  | "earnings"
  | "profile"
  | "opportunities"
  | "performance"
  | "group"
  | "help"
  | "settings";

const RIDER_MENU_CARDS: {
  id: RiderMenuEntry;
  icon: LucideIcon;
  es: string;
  en: string;
}[] = [
  { id: "messages", icon: MessageSquare, es: "Avisos", en: "Alerts" },
  { id: "hours", icon: Clock3, es: "Horas de conexión", en: "Connection hours" },
  { id: "balance", icon: Wallet, es: "Balance Pi / $OMNI", en: "Pi / $OMNI balance" },
  { id: "earnings", icon: CreditCard, es: "Pagos / Ganancias", en: "Payments / Earnings" },
];

const RIDER_MENU_LINKS: {
  id: RiderMenuEntry;
  icon: LucideIcon;
  es: string;
  en: string;
}[] = [
  { id: "profile", icon: UserRound, es: "Perfil / Estado", en: "Profile / Status" },
  { id: "opportunities", icon: Gift, es: "Oportunidades (Extras)", en: "Opportunities (Extras)" },
  { id: "performance", icon: TrendingUp, es: "Rendimiento", en: "Performance" },
  { id: "group", icon: Trophy, es: "Grupo semanal", en: "Weekly group" },
  { id: "help", icon: Headphones, es: "Centro de Ayuda", en: "Help Center" },
  { id: "settings", icon: Settings, es: "Configuración", en: "Settings" },
];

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
            <span className="mt-1 inline-flex rounded-full bg-pi-gold-400/25 px-2 py-0.5 text-xs font-bold text-amber-900">
              {language === "es" ? "MANDADO EXPRESS" : "EXPRESS ERRAND"}
            </span>
          )}
        </div>
        <span className="shrink-0 rounded-full bg-secondary px-2.5 py-1 text-xs font-semibold">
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

      <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-pi-gold-400/60 bg-pi-gold-100 px-3 py-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-pi-gold-700">{t("rider.estimatedReward")}</p>
          <p className="truncate text-xs text-muted-foreground">
            {t("rider.baseReward")} π {formatPi(financials.riderFeePi)} +{" "}
            {t("rider.performanceBonus")} π {formatPi(realizedBonus)}
          </p>
        </div>
        <p className="shrink-0 text-lg font-extrabold tabular-nums text-pi-violet-900">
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
            className="h-12 w-full rounded-xl text-base font-bold"
          >
            <action.Icon className="size-4" aria-hidden="true" />
            {action.label}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={secondaryAction.onClick}
            disabled={secondaryAction.disabled}
            className="h-12 w-full rounded-xl text-base font-bold"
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
          className="mt-3 h-12 w-full rounded-xl text-base font-bold"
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
    deliveryPinRequired,
    releaseOrder,
    penalizeRider,
    redeemOmniTokens,
    getOmniBalance,
    createSupportTicket,
    logRiderContactAttempt,
  } = useOmnidrop();
  const { previewMode, user } = usePiAuth();
  const { config, isActorActive } = usePlatformConfig();
  // Bloque 6D: alert sound preference and demo rain notice.
  const alertSound = useAlertSound();
  const [rainSurge, setRainSurge] = useState(false);
  // Bloque 7A: device-link token for the Android rider app.
  // R1: riderId + createdAt let the box survive a reload (sessionStorage) until the app signals.
  const [deviceLink, setDeviceLink] = useState<PendingDeviceLink | null>(null);
  // R1: inline confirmation for "Reactivar" (Pi Browser silently cancels native confirm dialogs).
  const [confirmReactivate, setConfirmReactivate] = useState(false);
  // R1: "Iniciar turno" ignores repeated taps while the app search runs.
  const [isStarting, setIsStarting] = useState(false);
  const startingRef = useRef(false);
  const [deviceLinkError, setDeviceLinkError] = useState<string | null>(null);
  // Bloque 7D: copy feedback ("copied" / "failed") for the credential.
  const [deviceCopy, setDeviceCopy] = useState<"copied" | "failed" | null>(null);
  // F6.1: onboarding modal on the main screen (install, then link the phone once).
  const [onboardingLater, setOnboardingLater] = useState(false);
  const [installConfirmed, setInstallConfirmed] = useState(false);
  const [downloadStep, setDownloadStep] = useState<"idle" | "confirm" | "started">("idle");
  const [onboardingShown, setOnboardingShown] = useState(false);
  const [onboardingClosed, setOnboardingClosed] = useState(false);
  useEffect(() => {
    setOnboardingLater(readSessionFlag(ONBOARDING_LATER_KEY));
    setInstallConfirmed(readSessionFlag(INSTALL_CONFIRMED_KEY));
  }, []);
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
    pauseReason,
    riderMetrics,
    metricsStorageError,
    recordRiderMetric,
    resetRejectionStreak,
    getRiderGroupSummary,
    highDemand,
    getShiftStatus,
    startShift,
    endShift,
    activeShiftEndsAt,
    pauseShift,
    resumeShift,
    simulateShiftStart,
    simulateShiftEnd,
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
    sharedRiderLocations,
    serverClockOffsetMs,
  } = useRiderOperations();
  const { language, t } = useTranslation();
  const pickedUpReleaseNotice =
    language === "es"
      ? "El pedido ya fue retirado del comercio y no se puede liberar. Reportá un incidente o pedí un relevo."
      : "This order was already picked up from the store and cannot be released. Report an incident or request a handover.";

  const [selectedRouteOrderId, setSelectedRouteOrderId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPage, setMenuPage] = useState<RiderMenuPage>("home");
  const [helpOpen, setHelpOpen] = useState(false);
  // Help Center (headphones icon and side menu).
  const [helpCenterOpen, setHelpCenterOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  // Status and operations profile sheet, opened from the top pill.
  const [statusMenuOpen, setStatusMenuOpen] = useState(false);
  const [statusView, setStatusView] = useState<RiderStatusView>("status");
  // Earnings, Opportunities and Settings sheets.
  const [hubOpen, setHubOpen] = useState(false);
  const [hubView, setHubView] = useState<RiderHubView>("earnings");
  const [navigationPreference] = useRiderNavigationPreference();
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
  // Bloque 1: this screen's own GPS reading (admin, demo and preview); null until a real one.
  const [localFix, setLocalFix] = useState<{
    latitude: number;
    longitude: number;
    accuracyM: number | null;
    at: number;
  } | null>(null);
  // Bloque 6C: a rider verified on the server works only as its linked rider.
  const { lockedRiderId, role: operatorRole } = useOperatorAccess();
  // Bloque 7C: real riders need the companion app; admin and demo are exempt.
  const needsCompanion = !previewMode && isTestnetEnv() && operatorRole === "rider";
  const [companion, setCompanion] = useState<CompanionStatus | null>(null);
  const [companionGate, setCompanionGate] = useState<"idle" | "checking" | "missing">("idle");
  /** Start blocked: the rider is this many km outside the operating area (null = not blocked). */
  const [outsideZoneKm, setOutsideZoneKm] = useState<number | null>(null);
  const [companionKind, setCompanionKind] = useState<ShiftStartSource>("high_demand");
  const [selectedRiderId, setSelectedRiderId] = useState(lockedRiderId ?? DEMO_RIDERS[0].id);
  useEffect(() => {
    if (lockedRiderId && selectedRiderId !== lockedRiderId) setSelectedRiderId(lockedRiderId);
  }, [lockedRiderId, selectedRiderId]);
  // Bloque 1: on shift, a real rider's own position is the one its OmniDrop π
  // Rider app published (the same one customers see), so this screen runs no
  // GPS of its own then. Off shift (the app's GPS is off) and for admin, demo
  // and preview, the screen GPS shows where the rider is: on screen only, never
  // sent to the server, with no geographic limit. An error keeps the last real
  // reading (it just gets old): never the city center.
  const appIsSource = needsCompanion && isOnline;
  useEffect(() => {
    if (appIsSource || typeof navigator === "undefined" || !navigator.geolocation) {
      setLocalFix(null);
      return;
    }
    let watchId: number | null = null;
    try {
      watchId = navigator.geolocation.watchPosition(
        (position) =>
          setLocalFix({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracyM: Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : null,
            at: position.timestamp,
          }),
        () => undefined,
        { enableHighAccuracy: true, maximumAge: 5_000, timeout: 12_000 },
      );
    } catch (error) {
      console.warn("Could not start the rider screen GPS.", error);
    }
    return () => {
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    };
  }, [appIsSource]);
  // Admin with a linked app in shift: the app's position under this rider id
  // (the same key the app writes with) when recent; else this screen's GPS.
  const sharedFix = sharedRiderLocations.find((location) => location.riderId === selectedRiderId) ?? null;
  const sharedAgeMs = sharedFix ? locationAgeMs(sharedFix.updatedAt, clockNow + serverClockOffsetMs) : null;
  const publishedFix =
    appIsSource || (!previewMode && operatorRole === "admin" && sharedAgeMs !== null && sharedAgeMs <= WEAK_MAX_MS) ? sharedFix : null;
  // Ages: the app's position on the server clock; this screen's reading on the phone clock (both its own).
  const ownFix = publishedFix
    ? {
        latitude: publishedFix.latitude,
        longitude: publishedFix.longitude,
        accuracyM: publishedFix.accuracyM,
        ageMs: locationAgeMs(publishedFix.updatedAt, clockNow + serverClockOffsetMs),
      }
    : !appIsSource && localFix
      ? { ...localFix, ageMs: locationAgeMs(localFix.at, clockNow) }
      : null;
  const ownLatitude = ownFix?.latitude ?? null;
  const ownLongitude = ownFix?.longitude ?? null;
  const riderLocation = useMemo<Coordinates | null>(
    () =>
      ownLatitude === null || ownLongitude === null
        ? null
        : { latitude: ownLatitude, longitude: ownLongitude },
    [ownLatitude, ownLongitude],
  );
  // R7 + Bloque 1: the arrival at the store needs a recent (30 s) and precise (100 m) position.
  const riderHasLiveGps = ownFix !== null && usableForArrival(ownFix.ageMs, ownFix.accuracyM);
  const riderStale = ownFix !== null && (ownFix.ageMs === null || ownFix.ageMs > WEAK_MAX_MS);
  // Bloque 7D: Pi sessions that can link a phone (the profile card) report their shift.
  const reportsShift =
    !previewMode && isTestnetEnv() && (operatorRole === "rider" || operatorRole === "admin");
  useEffect(() => {
    if (!reportsShift) return;
    // Bloque 7D: the companion sends GPS only while this shift is on and not paused.
    // Debounced so the stored state loading on mount never races a stale "off".
    const timer = window.setTimeout(() => {
      void fetch("/api/rider-device/status", {
        method: "POST",
        headers: { "content-type": "application/json", ...sessionAuthHeaders() },
        credentials: "include",
        // F6.2: end of the booked shift in real time (the demo offset is 0 outside preview).
        body: JSON.stringify({
          riderId: selectedRiderId,
          online: isOnline,
          pausedUntil,
          endsAt: activeShiftEndsAt,
        }),
      }).catch(() => undefined);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [reportsShift, selectedRiderId, isOnline, pausedUntil, activeShiftEndsAt]);
  useEffect(() => {
    if (!reportsShift) return;
    // Bloque 7C: load companion status for the profile card.
    // Bloque 7E-1: refreshed every 30 s so the "open the app" notice clears by itself.
    const load = () =>
      fetch(`/api/rider-device/status?riderId=${encodeURIComponent(selectedRiderId)}`, {
        headers: sessionAuthHeaders(),
        credentials: "include",
      })
        .then((response) => response.json())
        .then((data: CompanionStatus) => setCompanion(data))
        .catch(() => undefined);
    void load();
    const timer = window.setInterval(() => void load(), 30_000);
    return () => window.clearInterval(timer);
  }, [reportsShift, selectedRiderId]);
  useEffect(() => {
    // R1: bring back a credential generated before a reload of this tab.
    const pending = readPendingLink();
    setDeviceLink(pending && pending.riderId === selectedRiderId ? pending : null);
  }, [selectedRiderId]);
  useEffect(() => {
    // R1: the phone signalled after the credential was generated: the box is no longer needed.
    if (deviceLink && companion?.online && (companion.lastSeenAt ?? 0) >= deviceLink.createdAt) {
      writePendingLink(null);
      setDeviceLink(null);
    }
  }, [deviceLink, companion]);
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
  // Bloque 6D: horn when a new order becomes available.
  // F6.2: no horn in the last 5 min of a booked shift (no new orders then).
  // Alerta: only on shift and not paused (as the phone app), 3 times (~2 s).
  const hornShiftNow = getShiftStatus(clockNow).shiftNow;
  const hornPaused = pausedUntil !== null && clockNow < pausedUntil;
  useNewItemAlert(
    available.map((o) => o.id),
    alertSound.enabled &&
      isOnline &&
      !hornPaused &&
      shiftEndPhase(activeShiftEndsAt, hornShiftNow) === "open",
    3,
  );
  // Alerta: any touch or key on this screen unlocks the sound (Pi Browser blocks audio until then).
  useEffect(() => armAlertSoundUnlock(), []);
  const soundLocked = isOnline && alertSound.enabled && !alertSoundReady();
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
  const riderMetricsError = metricsStorageError !== null;
  const isDelivering = isOnline && !isPaused;
  const pauseRemainingSeconds = isPaused
    ? Math.max(0, Math.ceil(((pausedUntil ?? clockNow) - clockNow) / 1000))
    : 0;
  const pauseCountdown = `${String(Math.floor(pauseRemainingSeconds / 60)).padStart(2, "0")}:${String(
    pauseRemainingSeconds % 60,
  ).padStart(2, "0")}`;
  const shiftNow = shiftStatus.shiftNow;
  // F6.2: last 5 min of the booked shift (no new orders) and its end.
  const shiftPhase = shiftEndPhase(activeShiftEndsAt, shiftNow);
  const lastCallMinutes =
    activeShiftEndsAt === null ? 0 : Math.max(1, Math.ceil((activeShiftEndsAt - shiftNow) / 60_000));
  const shiftEndNotice =
    !isOnline || shiftPhase === "open" || (shiftPhase === "ended" && myDeliveries.length === 0)
      ? null
      : shiftPhase === "last_call"
        ? language === "es"
          ? `Tu turno termina en ${lastCallMinutes} min: ya no podés tomar pedidos nuevos.`
          : `Your shift ends in ${lastCallMinutes} min: you can no longer take new orders.`
        : language === "es"
          ? "Finalizando al entregar: tu turno se cierra cuando completes este pedido."
          : "Finishing on delivery: your shift closes when you complete this order.";
  // Current shift or the next one that has not ended (several per day allowed).
  const nextShift = shiftStatus.window;
  const connectedMs =
    totalConnectedMs +
    (isOnline && connectedSince !== null
      ? Math.max(0, clockNow - connectedSince)
      : 0);
  // F6.2: at the end of a booked shift, close it by itself; with an order in
  // course ("Finalizando al entregar"), as soon as no order is left.
  const finishingOnDelivery = useRef(false);
  const deliveriesLeft = myDeliveries.length;
  useEffect(() => {
    if (!isOnline || shiftPhase !== "ended" || activeShiftEndsAt === null) {
      finishingOnDelivery.current = false;
      return;
    }
    if (deliveriesLeft > 0) {
      finishingOnDelivery.current = true;
      return;
    }
    // Closed on time: the session ends at the shift's end (real time), even if
    // the app was closed then; after a last delivery, now.
    const endReal = activeShiftEndsAt - (shiftNow - clockNow);
    endShift(finishingOnDelivery.current ? undefined : endReal);
    finishingOnDelivery.current = false;
    setActionNotice(language === "es" ? "Tu turno ha finalizado." : "Your shift has ended.");
  }, [activeShiftEndsAt, clockNow, deliveriesLeft, endShift, isOnline, language, shiftNow, shiftPhase]);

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
      !riderLocation ||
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
    // F6.2: a booked shift with 5 min or less left cannot be started.
    const startStatus = getShiftStatus(Date.now());
    const startWindow = startStatus.window;
    if (
      source !== "high_demand" &&
      startStatus.canStartScheduledShift &&
      startWindow &&
      shiftEndPhase(startWindow.endsAt, startStatus.shiftNow) !== "open"
    ) {
      const left = Math.max(1, Math.ceil((startWindow.endsAt - startStatus.shiftNow) / 60_000));
      setActionNotice(
        language === "es"
          ? `Tu turno termina en ${left} min: ya no podés tomar pedidos nuevos.`
          : `Your shift ends in ${left} min: you can no longer take new orders.`,
      );
      return;
    }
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

  /**
   * "Abrir ruta GPS" in an active order when the rider prefers external
   * navigation (Settings): to the store before pickup, to the customer after.
   */
  function renderExternalRoute(order: Order) {
    if (navigationPreference === "in_app") return null;
    const destination = order.pickedUp
      ? order.deliveryCoordinates
      : order.pickupCoordinates ?? getStore(order.storeId)?.coordinates;
    if (!destination) return null;
    return (
      <a
        href={getExternalRouteUrl(navigationPreference, destination, riderLocation ?? undefined)}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-3 flex items-center justify-center gap-2 rounded-xl border border-pi-violet-700/40 bg-pi-violet-700/5 px-3 py-2.5 text-sm font-semibold text-pi-violet-700 hover:bg-pi-violet-700/10"
      >
        <MapPinned className="size-4" aria-hidden="true" />
        {language === "es" ? "Abrir ruta GPS" : "Open GPS route"}
        {" · "}
        {order.pickedUp
          ? language === "es" ? "al cliente" : "to customer"
          : language === "es" ? "al comercio" : "to store"}
        {" ("}
        {navigationPreference === "google" ? "Google Maps" : "OpenStreetMap"}
        {")"}
      </a>
    );
  }

  /** Side menu: drawer pages, the 1B status/group sheet or the rider hub. */
  function openMenuEntry(entry: RiderMenuEntry) {
    if (
      entry === "messages" ||
      entry === "balance" ||
      entry === "profile" ||
      entry === "performance"
    ) {
      setMenuPage(entry);
      return;
    }
    setMenuOpen(false);
    if (entry === "hours") openStatusSheet("status");
    else if (entry === "group") openStatusSheet("group");
    else if (entry === "help") setHelpCenterOpen(true);
    else {
      setHubView(entry);
      setHubOpen(true);
    }
  }

  /** Opens the status sheet (top pill) or its Group view. */
  function openStatusSheet(view: RiderStatusView) {
    setStatusView(view);
    setStatusMenuOpen(true);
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

  function runShiftEndSimulation() {
    setClockNow(Date.now());
    if (!simulateShiftEnd()) {
      setActionNotice(
        language === "es"
          ? "Comenzá un turno agendado para simular su fin."
          : "Start a booked shift to simulate its end.",
      );
      return;
    }
    setActionNotice(null);
  }

  async function finishDelivery(order: Order) {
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
    const result = await markDelivered(order.id, assignedPerformance.level.bonusPi, {
      pin: deliveryPinInputs[order.id] ?? "",
    });
    if (!result.ok) {
      setActionNotice(
        language === "es"
          ? order.deliveryPin !== undefined || deliveryPinRequired(order.id)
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
    if (shiftPhase !== "open" && shiftEndNotice) {
      setActionNotice(shiftEndNotice);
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
    // Streak before this rejection; the context adds 1 (and resets on pause).
    const streak = (riderMetrics[selectedRiderId]?.consecutiveRejections ?? 0) + 1;
    const result = recordRiderMetric(
      selectedRiderId,
      "rejected",
      order.id,
      language === "es" ? "Pedido rechazado" : "Order rejected",
    );
    setClockNow(Date.now());
    setActionNotice(
      result.autoPaused
        ? language === "es"
          ? `⏸️ Te pusimos en pausa ${AUTO_PAUSE_MINUTES} min porque rechazaste demasiados pedidos seguidos. Quedó registrado en tu cuenta.`
          : `⏸️ We paused you for ${AUTO_PAUSE_MINUTES} min because you rejected too many orders in a row. It was recorded on your account.`
        : isDelivering && streak < AUTO_PAUSE_REJECTION_LIMIT
          ? language === "es"
            ? `⚠️ Si seguís rechazando pedidos se reflejará en tus métricas y tras ${AUTO_PAUSE_REJECTION_LIMIT} rechazos seguidos se activará una pausa automática (llevás ${streak}/${AUTO_PAUSE_REJECTION_LIMIT}).`
            : `⚠️ If you keep rejecting orders it will show in your metrics, and after ${AUTO_PAUSE_REJECTION_LIMIT} rejections in a row an automatic pause starts (${streak}/${AUTO_PAUSE_REJECTION_LIMIT}).`
          : language === "es"
          ? `Rechazaste ${order.id}: ya no aparece en tu lista y sigue disponible para otro rider.`
          : `You rejected ${order.id}: it leaves your list and stays available to other riders.`,
    );
  }

  async function handlePickupConfirmation(order: Order) {
    setSelectedRouteOrderId(order.id);
    const enteredPin = pickupPinInputs[order.id] ?? "";
    if (!(await confirmPickup(order.id, { pin: enteredPin }))) {
      setActionNotice(
        language === "es"
          ? "No se pudo confirmar el retiro: el PIN no coincide o el pedido no está disponible para retiro."
          : "Pickup could not be confirmed: the PIN does not match or the order is not available for pickup.",
      );
      return;
    }
    setPickupPinInputs((current) => ({ ...current, [order.id]: "" }));
    setStoreWait({ orderId: order.id, arrivedAt: null, waitStartedAt: null });
    resetRejectionStreak(selectedRiderId);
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
      riderId: selectedRiderId,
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

  /**
   * Help Center: store delay release without penalty, under the same rule as
   * before (arrived at the store and waited 4 minutes, not picked up). The
   * Help Center already sent the ticket and the store incident.
   */
  function releaseFromHelpCenter(): string {
    if (!selectedRouteOrder || !canReassignForStoreDelay) {
      return language === "es"
        ? "Confirmá la llegada al local y completá 4 minutos de espera."
        : "Confirm arrival at the store and complete the 4-minute wait.";
    }
    const note =
      language === "es"
        ? "Demora del comercio: pedido no listo tras 4 minutos."
        : "Store delay: order not ready after 4 minutes.";
    const released = releaseOrder(selectedRouteOrder.id, selectedRiderId, note, true);
    if (!released.ok) {
      return language === "es"
        ? "No se pudo liberar el pedido."
        : released.message ?? "Could not release the order.";
    }
    recordRiderMetric(selectedRiderId, "ticket", selectedRouteOrder.id, note);
    const text =
      language === "es"
        ? "Pedido liberado sin penalidad. La demora quedó registrada para el comercio."
        : "Order released without penalty. The store delay was recorded.";
    setActionNotice(text);
    return text;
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
  // Bloque 7C: shift start requires the companion app to be sending GPS.
  const fetchCompanionStatus = async (): Promise<CompanionStatus | null> => {
    try {
      const response = await fetch(
        `/api/rider-device/status?riderId=${encodeURIComponent(selectedRiderId)}`,
        { headers: sessionAuthHeaders(), credentials: "include" },
      );
      const data = (await response.json().catch(() => null)) as CompanionStatus | null;
      if (data) setCompanion(data);
      return data;
    } catch {
      return null;
    }
  };
  const startWithCompanion = async (kind: ShiftStartSource) => {
    // R1: one search at a time; repeated taps are ignored until it ends.
    if (startingRef.current) return;
    startingRef.current = true;
    setIsStarting(true);
    try {
      setCompanionKind(kind);
      const go = () => {
        setCompanionGate("idle");
        unlockAlertSound();
        beginShift(kind);
      };
      setOutsideZoneKm(null);
      // The city radius applies only here, to start a real rider's shift, and
      // only with a valid position (recent, not imprecise); without one the
      // start is not blocked (the app's GPS takes over once on shift).
      if (needsCompanion && ownFix && ownFix.ageMs !== null && ownFix.ageMs <= WEAK_MAX_MS && !isLowAccuracy(ownFix.accuracyM)) {
        const fromCenterKm = getDistanceMeters(ownFix, ACTIVE_CITY.center) / 1000;
        if (fromCenterKm > ACTIVE_CITY.maxRadiusKm) {
          setOutsideZoneKm(fromCenterKm - ACTIVE_CITY.maxRadiusKm);
          return;
        }
      }
      if (!needsCompanion) return go();
      setCompanionGate("checking");
      if ((await fetchCompanionStatus())?.online) return go();
      openCompanionApp();
      for (let i = 0; i < 8; i += 1) {
        await new Promise((resolve) => setTimeout(resolve, 3000));
        if ((await fetchCompanionStatus())?.online) return go();
      }
      setCompanionGate("missing");
    } finally {
      startingRef.current = false;
      setIsStarting(false);
    }
  };
  const linkPhone = async () => {
    setDeviceLinkError(null);
    setDeviceCopy(null);
    try {
      const response = await fetch("/api/rider-device/link", {
        method: "POST",
        headers: { "content-type": "application/json", ...sessionAuthHeaders() },
        credentials: "include",
        body: JSON.stringify({ riderId: selectedRiderId }),
      });
      const data = (await response.json().catch(() => null)) as {
        ok?: boolean;
        token?: string;
        expiresAt?: number;
        reason?: string;
      } | null;
      if (response.ok && data?.ok && data.token) {
        const pending = { token: data.token, riderId: selectedRiderId, createdAt: Date.now() };
        writePendingLink(pending);
        setDeviceLink(pending);
        void fetchCompanionStatus();
      } else {
        writePendingLink(null);
        setDeviceLink(null);
        setDeviceLinkError(data?.reason ?? `HTTP ${response.status}`);
      }
    } catch {
      // The previous box (if any) stays: nothing was replaced on the server.
      setDeviceLinkError(tx("Sin conexión", "No connection"));
    }
  };
  /** Bloque 7D credential box (copy + 6-letter code); F6.1 also shows it in the onboarding modal. */
  const credentialBox = (inModal: boolean) => {
    if (!deviceLink) return null;
    const tokenId = inModal ? "omnidrop-device-token-onboarding" : "omnidrop-device-token";
    return (
                  <div className="flex flex-col gap-2 rounded-lg border border-border bg-background p-3 text-foreground">
                    <textarea
                      id={tokenId}
                      readOnly
                      rows={4}
                      value={deviceLink.token}
                      onFocus={(event) => event.currentTarget.select()}
                      className="w-full rounded-md border border-input bg-background p-2 font-mono text-xs text-foreground"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        // Bloque 7D: confirm the copy; Pi Browser may block the clipboard API.
                        const fallback = () => {
                          const area = document.getElementById(tokenId) as HTMLTextAreaElement | null;
                          area?.select();
                          let copied = false;
                          try {
                            copied = document.execCommand("copy");
                          } catch {
                            copied = false;
                          }
                          setDeviceCopy(copied ? "copied" : "failed");
                        };
                        try {
                          navigator.clipboard
                            .writeText(deviceLink.token)
                            .then(() => setDeviceCopy("copied"), fallback);
                        } catch {
                          fallback();
                        }
                      }}
                      className="rounded-lg border border-pi-violet-700 bg-pi-violet-700 px-3 py-2 text-sm font-semibold text-white"
                    >
                      {tx("Copiar", "Copy")}
                    </button>
                    {deviceCopy && (
                      <p role="status" className={`text-xs font-semibold ${deviceCopy === "copied" ? "text-green-800" : "text-red-700"}`}>
                        {deviceCopy === "copied"
                          ? tx("✅ Copiado", "✅ Copied")
                          : tx("No se pudo copiar: mantené apretado el texto para copiarlo.", "Could not copy: long-press the text to copy it.")}
                      </p>
                    )}
                    <p className="text-sm font-semibold">
                      {tx("Código", "Code")}: <span className="font-mono">{deviceLink.token.slice(-6)}</span>{" "}
                      <span className="text-xs font-normal">
                        {tx("(la app tiene que mostrar el mismo)", "(the app must show the same)")}
                      </span>
                    </p>
                    <p className="text-xs">
                      {tx(
                        "Pegalo en la app OmniDrop π Rider de este celular; no lo compartas.",
                        "Paste it in the OmniDrop π Rider app on this phone; do not share it.",
                      )}
                    </p>
                    {/* F6.1: inside the onboarding the credential stays until the app signals. */}
                    {!inModal && (
                    <button
                      type="button"
                      onClick={() => {
                        writePendingLink(null);
                        setDeviceLink(null);
                      }}
                      className="min-h-11 rounded-lg border border-border px-3 py-2 text-sm font-semibold"
                    >
                      {tx("Cerrar", "Close")}
                    </button>
                    )}
                  </div>
    );
  };
  // F6.1: onboarding step; the modal closes only after the app's first signal (lastSeenAt).
  const onboardingStep = riderOnboardingStep({
    eligible: needsCompanion,
    status: companion,
    dismissed: onboardingLater,
    installConfirmed,
    hasCredential: deviceLink !== null,
  });
  const onboardingOpen =
    onboardingStep === "done" ? onboardingShown && !onboardingClosed : onboardingStep !== "hidden";
  useEffect(() => {
    if (onboardingStep !== "hidden" && onboardingStep !== "done") setOnboardingShown(true);
  }, [onboardingStep]);
  useEffect(() => {
    // F6.1: "Listo" for a moment after the first signal, then the modal closes.
    if (onboardingStep !== "done" || !onboardingShown || onboardingClosed) return;
    const timer = window.setTimeout(() => setOnboardingClosed(true), 3000);
    return () => window.clearTimeout(timer);
  }, [onboardingStep, onboardingShown, onboardingClosed]);
  useEffect(() => {
    // F6.1: while the modal is open, ask every 5 s whether the app signalled.
    if (!onboardingOpen || onboardingStep === "done") return;
    const timer = window.setInterval(() => void fetchCompanionStatus(), ONBOARDING_POLL_MS);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onboardingOpen, onboardingStep, selectedRiderId]);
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
    // F6.3: R7 keeps the phone away until the rider holds the order; this panel shows after pickup.
    const whatsAppUrl = customerWhatsAppUrl(order.customerPhone);
    return (
      <div className="mt-3 flex flex-col gap-2 rounded-xl border border-pi-violet-100 bg-pi-violet-50/70 p-3 dark:border-pi-violet-900 dark:bg-pi-violet-900/40">
        <p className="text-xs font-semibold text-pi-violet-900 dark:text-pi-violet-100">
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
                  className="rounded-full border border-pi-violet-100 bg-pi-violet-50 px-3 py-1.5 text-left text-xs font-medium text-pi-violet-900 hover:bg-pi-violet-100 dark:border-pi-violet-900 dark:bg-pi-violet-900 dark:text-pi-violet-100"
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
          className="rounded-xl bg-pi-violet-700 text-white hover:bg-pi-violet-700"
        >
          <Phone className="size-4" aria-hidden="true" />
          {order.customerPhone || !previewMode
            ? tx("Llamar al cliente", "Call customer")
            : tx("Llamar (Demo)", "Call (Demo)")}
        </Button>
        {whatsAppUrl && (
          <a
            href={whatsAppUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => recordContact(order, "message", "Aviso por WhatsApp")}
            className="flex min-h-9 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            💬 {tx("Avisar por WhatsApp", "Notify on WhatsApp")}
          </a>
        )}
        {!canCall && (
          <p className="text-xs text-muted-foreground">
            {tx(
              "Este pedido no tiene teléfono cargado. Usá el chat.",
              "This order has no phone number. Use the chat.",
            )}
          </p>
        )}
        {contactNotice?.orderId === order.id && (
          <p role="status" className="text-xs font-semibold text-pi-violet-900 dark:text-pi-violet-100">
            {contactNotice.text}
          </p>
        )}
        {calls.length > 0 && (
          <ol className="flex flex-col gap-1 border-t border-pi-violet-100 pt-2 text-xs text-muted-foreground dark:border-pi-violet-900">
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
              day === "all" ? "text-xs" : "text-xs uppercase"
            } ${
              value === day
                ? "bg-pi-violet-700 text-white"
                : "bg-white text-pi-violet-900 ring-1 ring-pi-violet-100 dark:bg-pi-violet-900 dark:text-pi-violet-100 dark:ring-pi-violet-900"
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
                ? "bg-pi-violet-700 text-white"
                : "border border-pi-violet-100 bg-white text-pi-violet-900 dark:border-pi-violet-900 dark:bg-pi-violet-900 dark:text-pi-violet-100"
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
      <details className="rounded-xl border border-dashed border-pi-violet-700/30 bg-white/60 text-xs text-pi-violet-900 dark:border-pi-violet-700 dark:bg-pi-violet-900/40 dark:text-pi-violet-100">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 font-semibold">
          {tx("Herramientas de demo", "Demo tools")}
          <ChevronDown className="size-3.5" aria-hidden="true" />
        </summary>
        <div className="flex flex-col gap-2 border-t border-dashed border-pi-violet-700/30 px-3 py-2 dark:border-pi-violet-700">
          {canSimulateShift && (
            <button
              type="button"
              onClick={runShiftSimulation}
              className="text-left font-semibold text-pi-violet-700 underline underline-offset-2 dark:text-pi-violet-100"
            >
              {tx("Simular inicio de turno (Demo)", "Simulate shift start (Demo)")}
            </button>
          )}
          {isOnline && activeShiftEndsAt !== null && (
            <button
              type="button"
              onClick={runShiftEndSimulation}
              className="text-left font-semibold text-pi-violet-700 underline underline-offset-2 dark:text-pi-violet-100"
            >
              {tx("Simular fin de turno (Demo)", "Simulate shift end (Demo)")}
            </button>
          )}
          <button
            type="button"
            aria-pressed={rainSurge}
            onClick={() => {
              unlockAlertSound();
              if (!rainSurge && alertSound.enabled) playHornAlert();
              setRainSurge(!rainSurge);
            }}
            className="text-left font-semibold text-pi-violet-700 underline underline-offset-2 dark:text-pi-violet-100"
          >
            {tx("🌧️ Simular lluvia / alta demanda", "🌧️ Simulate rain / high demand")}
          </button>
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
            <p className="text-xs text-muted-foreground">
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
                  className="text-left font-semibold text-pi-violet-700 underline underline-offset-2 dark:text-pi-violet-100"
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
          className="grid grid-cols-3 gap-1 rounded-full bg-pi-violet-100 p-1 dark:bg-pi-violet-900"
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
              className={`rounded-full px-2 py-2 text-xs font-semibold leading-tight ${
                scheduleTab === tab.id
                  ? "bg-pi-violet-700 text-white shadow-sm"
                  : "text-pi-violet-900 hover:bg-pi-violet-100/70 dark:text-pi-violet-100 dark:hover:bg-pi-violet-900"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {scheduleNotice && (
          <p role="status" className="rounded-xl bg-pi-violet-50 p-3 text-xs text-pi-violet-900 dark:bg-pi-violet-900 dark:text-pi-violet-100">
            {scheduleNotice}
          </p>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2">
          {scheduleTab === "available" && (
            <div className="flex flex-col gap-3">
              {renderDayFilter(scheduleDay, setScheduleDay, false)}
              {renderZoneFilter(scheduleZone, setScheduleZone)}
              <p className="text-xs text-muted-foreground">
                {tx(
                  `${dayName(scheduleDay)} · Cupos de demostración según la demanda esperada (el Propietario puede ajustarlos).`,
                  `${dayName(scheduleDay)} · Demo slots based on expected demand (the Owner can adjust them).`,
                )}
              </p>
              {daySlots.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-pi-violet-100 p-4 text-center text-sm text-muted-foreground">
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
                            ? "border-pi-violet-600 bg-pi-violet-50 dark:bg-pi-violet-900/40"
                            : "border-pi-violet-100 bg-white dark:border-pi-violet-900 dark:bg-pi-violet-900/50"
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
                                full ? "text-muted-foreground" : "text-pi-violet-700 dark:text-pi-violet-100"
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
                          className="shrink-0 rounded-xl bg-pi-violet-700 text-white hover:bg-pi-violet-700 disabled:bg-pi-violet-100 disabled:text-pi-violet-600 disabled:opacity-100 dark:disabled:bg-pi-violet-900 dark:disabled:text-pi-violet-600"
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
              <p className="rounded-2xl border border-dashed border-pi-violet-100 p-4 text-center text-sm text-muted-foreground dark:border-pi-violet-900">
                {tx(
                  "No tenés horarios agendados para este filtro.",
                  "You have no shifts booked for this filter.",
                )}
              </p>
            ) : myBookings.length === 0 ? (
              <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-pi-violet-100 px-4 py-8 text-center dark:border-pi-violet-900">
                <CalendarDays className="size-10 text-pi-violet-600" aria-hidden="true" />
                <p className="text-sm font-semibold">
                  {tx("Sin horarios de conexión agendados", "No connection shifts booked")}
                </p>
                <Button
                  type="button"
                  onClick={() => setScheduleTab("available")}
                  className="rounded-xl bg-pi-violet-700 text-white hover:bg-pi-violet-700"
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
                      className="flex flex-col gap-2 rounded-2xl border border-pi-violet-100 bg-white p-3 dark:border-pi-violet-900 dark:bg-pi-violet-900/50"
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
                          className={`shrink-0 rounded-full px-2 py-1 text-xs font-bold ${
                            booking.offeredForSwap
                              ? "bg-pi-gold-100 text-pi-gold-700"
                              : "bg-pi-violet-100 text-pi-violet-900 dark:bg-pi-violet-900 dark:text-pi-violet-100"
                          }`}
                        >
                          {booking.offeredForSwap
                            ? tx("En intercambio (Swap)", "In swap")
                            : tx("Confirmado", "Confirmed")}
                        </span>
                      </div>
                      {booking.offeredForSwap ? (
                        <>
                          <p className="text-xs text-muted-foreground">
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
                            className="rounded-xl border-pi-violet-700/30 text-pi-violet-700 hover:bg-pi-violet-100"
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
                          className="rounded-xl border-pi-violet-700/30 text-pi-violet-700 hover:bg-pi-violet-100"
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
                    className="flex flex-col justify-between gap-1 rounded-2xl bg-pi-violet-50 p-3 dark:bg-pi-violet-900"
                  >
                    <span className="text-xs font-semibold leading-tight text-pi-violet-900/80 dark:text-pi-violet-100/80">
                      {item.label}
                    </span>
                    <span className="text-lg font-black tabular-nums text-pi-violet-900 dark:text-pi-violet-100">
                      {item.value}
                    </span>
                  </article>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                {tx("Semana del", "Week of")}{" "}
                {new Date(history.weekStart).toLocaleDateString(
                  language === "es" ? "es-AR" : "en-US",
                  { day: "numeric", month: "short" },
                )}
              </p>
              <ul className="flex flex-col divide-y divide-pi-violet-100 rounded-2xl border border-pi-violet-100 bg-white dark:divide-pi-violet-900 dark:border-pi-violet-900 dark:bg-pi-violet-900/50">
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
              <p className="text-xs text-muted-foreground">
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
      <section className="flex flex-col gap-3 rounded-2xl border border-pi-gold-400/60 bg-card p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-bold">$OMNI · {language === "es" ? "Billetera Rider" : "Rider wallet"}</h3>
            <p className="mt-1 whitespace-nowrap text-xl font-black tabular-nums sm:text-2xl">
              {riderOmniBalance} $OMNI
            </p>
          </div>
          {selectedRider.kycVerified && (
            <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-1 text-xs font-semibold text-primary">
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
      case "balance":
        return (
          <div className="flex flex-col gap-3">
            <p className="rounded-2xl border border-pi-violet-700/30 bg-pi-violet-700/5 p-3 text-xs text-pi-violet-700">
              {language === "es"
                ? "Sin efectivo en la calle: todo es 100% digital en Pi. Saldo calculado localmente (demo)."
                : "No cash on the street: everything is 100% digital in Pi. Balance calculated locally (demo)."}
            </p>
            {renderOmniWallet()}
            <article className="rounded-2xl bg-pi-violet-700 p-4 text-white">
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
      case "profile":
        return (
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-sm">
              {t("rider.riderProfile")}
              <select
                value={selectedRiderId}
                disabled={lockedRiderId !== null}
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
            <button
              type="button"
              aria-pressed={alertSound.enabled}
              onClick={() => alertSound.setEnabled(!alertSound.enabled)}
              className={`rounded-lg border px-3 py-2 text-sm font-semibold ${alertSound.enabled ? "border-pi-violet-700 bg-pi-violet-700 text-white" : "border-border bg-background text-foreground"}`}
            >
              {alertSound.enabled
                ? tx("🔔 Sonido de alertas: Activo", "🔔 Alert sound: On")
                : tx("🔕 Sonido de alertas: Silenciado", "🔕 Alert sound: Off")}
            </button>
            {!previewMode && isTestnetEnv() && (
              <div className="flex flex-col gap-2">
                <p className="text-sm font-bold">
                  {tx("📱 OmniDrop π Rider (app Android)", "📱 OmniDrop π Rider (Android app)")}
                </p>
                {companion?.schemaUpdateRequired && (
                  <p role="alert" className="text-xs font-semibold text-red-700">
                    {tx("Falta actualizar la base de OmniDrop. Avisale al administrador.", "OmniDrop database update missing. Tell the administrator.")}
                  </p>
                )}
                {companion?.linked ? (
                  // Bloque 7E-1: the link is permanent; its status on top.
                  <>
                    {companion.online ? (
                      <p role="status" className="text-sm font-semibold">
                        {tx("✅ App activa", "✅ App active")}
                        {companion.lastSeenAt
                          ? ` · ${tx("Última señal", "Last signal")}: ${new Date(companion.lastSeenAt).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })}`
                          : ""}
                      </p>
                    ) : companion.appAlive ? (
                      // Bloque 2a: the app answers but has sent no recent GPS (indoors, still, no signal).
                      <p role="status" className="text-sm font-semibold">
                        {tx("✅ App activa · GPS sin señal reciente", "✅ App active · no recent GPS signal")}
                      </p>
                    ) : (
                      <p role="alert" className="rounded-lg border-2 border-amber-700 bg-amber-50 px-3 py-2 text-sm font-bold text-amber-950">
                        {tx(
                          "📍 Abrí la app OmniDrop π Rider en tu celular para activar el GPS",
                          "📍 Open the OmniDrop π Rider app on your phone to turn on GPS",
                        )}
                      </p>
                    )}
                    {/* Always reachable, with or without a signal. R1: reactivate first (inline confirmation), download far below it. */}
                    {confirmReactivate ? (
                      <div className="flex flex-col gap-2 rounded-lg border-2 border-pi-violet-700 p-3">
                        <p className="text-sm font-semibold">
                          {tx(
                            "Te damos una credencial nueva para pegarla en la app reinstalada. La anterior deja de funcionar.",
                            "You get a new credential to paste in the reinstalled app. The previous one stops working.",
                          )}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmReactivate(false);
                            void linkPhone();
                          }}
                          className="min-h-11 rounded-lg bg-pi-violet-700 px-3 py-2 text-sm font-semibold text-white"
                        >
                          {tx("Sí, generar nueva credencial", "Yes, generate a new credential")}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmReactivate(false)}
                          className="min-h-11 rounded-lg border border-pi-violet-700 bg-white px-3 py-2 text-sm font-semibold text-pi-violet-900"
                        >
                          {tx("Cancelar", "Cancel")}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmReactivate(true)}
                        className="min-h-11 rounded-lg border border-pi-violet-700 bg-white px-3 py-2 text-sm font-semibold text-pi-violet-900"
                      >
                        {tx("¿Borraste la app? Reactivar", "Deleted the app? Reactivate")}
                      </button>
                    )}
                    <a
                      href={COMPANION_APK_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-4 flex min-h-11 items-center justify-center rounded-lg border border-dashed border-stone-400 px-3 py-2 text-center text-xs font-semibold text-stone-700"
                    >
                      ⬇️ {tx("Descargar / actualizar app (v1.2.2)", "Download / update app (v1.2.2)")}
                    </a>
                  </>
                ) : (
                  <>
                    <a
                      href={COMPANION_APK_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-lg border border-pi-violet-700 bg-white px-3 py-2 text-center text-sm font-semibold text-pi-violet-900"
                    >
                      {tx("1. Descargá la app", "1. Download the app")}
                    </a>
                    <p className="text-xs">
                      {tx(
                        "Se configura una sola vez: pegá la credencial en la app y queda vinculada.",
                        "One-time setup: paste the credential in the app and it stays linked.",
                      )}
                    </p>
                    <button
                      type="button"
                      onClick={() => void linkPhone()}
                      className="rounded-lg border border-pi-violet-700 bg-pi-violet-700 px-3 py-2 text-sm font-semibold text-white"
                    >
                      {tx("2. Vincular este celular", "2. Link this phone")}
                    </button>
                  </>
                )}
                {credentialBox(false)}
                {deviceLinkError && (
                  <p role="alert" className="text-xs font-semibold text-red-700">
                    {deviceLinkError}
                  </p>
                )}
              </div>
            )}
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
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                openStatusSheet("group");
              }}
              className="flex items-center justify-between gap-3 rounded-2xl border border-pi-violet-700/30 bg-pi-violet-700/5 p-4 text-left focus-visible:outline-2 focus-visible:outline-primary"
            >
              <span>
                <span className="block text-sm font-bold text-pi-violet-700">
                  {language === "es" ? "Grupo y puntuación semanal" : "Weekly group and score"}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {language === "es"
                    ? `Grupo ${getRiderGroupSummary(selectedRiderId, clockNow).group} · cuándo reservás y revisiones de cuenta`
                    : `Group ${getRiderGroupSummary(selectedRiderId, clockNow).group} · when you book and account reviews`}
                </span>
              </span>
              <ChevronRight className="size-4 text-pi-violet-700" aria-hidden="true" />
            </button>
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
                  className="h-full rounded-full bg-pi-gold-400"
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
      default:
        return null;
    }
  }

  return (
    <div className="-mx-4 -mt-5 flex flex-1 flex-col">
      <section className="relative isolate min-h-[420px] flex-1 overflow-hidden bg-secondary/30">
        <RiderMap
          order={selectedRouteOrder}
          // No floating banner or manual GPS button: GPS follows the shift.
          showOverlay={false}
          simulatedRiderLocation={
            !riderHasLiveGps && previewMode && selectedRouteOrder
              ? getDemoRiderPosition(selectedRouteOrder)
              : riderLocation
          }
          riderStale={riderStale}
          recenterClassName="right-3 top-[4.25rem]"
        />

        {/* Bloque 1: how fresh the rider's own position is (never invented). */}
        {(ownFix || (isOnline && !previewMode)) && (
          <p
            role="status"
            className="pointer-events-none absolute left-3 top-[4.25rem] z-[1100] max-w-[62%] rounded-2xl border border-border/70 bg-card/95 px-3 py-1 text-[11px] font-semibold text-pi-violet-900 shadow-lg backdrop-blur"
          >
            {ownFix ? (
              <>
                📍{" "}
                {ownFix.ageMs === null
                  ? tx("Ubicación sin hora", "Location without time")
                  : freshnessLabel(ownFix.ageMs, language)}
                {isLowAccuracy(ownFix.accuracyM) && (
                  <span className="mt-0.5 block font-normal">{lowAccuracyNotice(language)}</span>
                )}
              </>
            ) : needsCompanion ? (
              tx(
                "📍 Esperando la ubicación de la app OmniDrop π Rider",
                "📍 Waiting for the OmniDrop π Rider app location",
              )
            ) : (
              tx("📍 Buscando GPS…", "📍 Looking for GPS…")
            )}
          </p>
        )}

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

          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={statusMenuOpen}
            aria-live="polite"
            onClick={() => openStatusSheet("status")}
            className={`flex min-h-11 items-center gap-1.5 rounded-full border-2 px-4 py-2 text-sm font-bold shadow-lg backdrop-blur focus-visible:outline-2 focus-visible:outline-primary ${
              isPaused
                ? "border-pi-gold-400 bg-pi-gold-100 text-pi-gold-700"
                : isOnline
                  ? "border-pi-gold-400 bg-pi-violet-700 text-white"
                  : "border-border bg-card text-pi-violet-900"
            }`}
          >
            {isPaused
              ? `⏸️ ${language === "es" ? "En pausa" : "Paused"} · ${pauseCountdown}`
              : isOnline
                ? t("rider.statusOn")
                : language === "es"
                  ? "⚪ Sin turno"
                  : "⚪ Off shift"}
            <ChevronRight className="size-3.5" aria-hidden="true" />
          </button>

          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={t("rider.helpLabel")}
            onClick={() => {
              setActionNotice(null);
              setHelpCenterOpen(true);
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
              : "border-pi-violet-100 bg-pi-violet-50/95 dark:border-pi-violet-900 dark:bg-pi-violet-900/90"
          }`}
        >
          <div className="flex flex-col gap-3 p-3">
            {actionNotice && (
              <p role="status" className="rounded-xl bg-primary/10 p-3 text-xs text-primary">
                {actionNotice}
              </p>
            )}
            {soundLocked && (
              <p role="status" className="rounded-xl border border-pi-violet-700/30 bg-pi-violet-100 p-3 text-xs font-semibold text-pi-violet-900">
                {tx(
                  "🔇 Tocá la pantalla una vez para activar el sonido de pedidos nuevos.",
                  "🔇 Tap the screen once to turn on the new-order sound.",
                )}
              </p>
            )}
            {shiftEndNotice && shiftEndNotice !== actionNotice && (
              <p role="status" className="rounded-xl border border-pi-gold-400 bg-pi-gold-100 p-3 text-xs font-semibold text-pi-violet-900">
                {shiftEndNotice}
              </p>
            )}
            {rainSurge && (
              <p role="status" className="rounded-xl border border-sky-700 bg-sky-900 px-3 py-2 text-sm font-semibold text-white">
                {tx(
                  "🌧️ Alta demanda / Lluvia en Zona Centro · +25% extra por entrega",
                  "🌧️ High demand / Rain in Centro zone · +25% extra per delivery",
                )}
                <span className="mt-0.5 block text-[11px] font-normal text-white/85">
                  {tx(
                    "Demo: aviso informativo, no cambia el pago.",
                    "Demo: informational notice, payout unchanged.",
                  )}
                </span>
              </p>
            )}
            {!isOnline && (
              <section aria-label={t("rider.nextShiftTitle")} className="flex flex-col gap-3">
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    onClick={() => void startWithCompanion("high_demand")}
                    disabled={!shiftStatus.canStartHighDemand || isStarting}
                    className="h-12 rounded-xl bg-pi-violet-700 font-semibold text-white shadow-sm hover:bg-pi-violet-700 disabled:bg-pi-violet-100 disabled:text-pi-violet-700 disabled:opacity-100 dark:disabled:bg-pi-violet-900 dark:disabled:text-pi-violet-100"
                  >
                    <Zap className="size-4" aria-hidden="true" />
                    {t("rider.startShift")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => openSchedule("available")}
                    className="h-12 rounded-xl border border-pi-violet-700/30 bg-white font-semibold text-pi-violet-700 hover:bg-pi-violet-100 hover:text-pi-violet-900 dark:border-pi-violet-700 dark:bg-pi-violet-900 dark:text-pi-violet-100 dark:hover:bg-pi-violet-900"
                  >
                    <CalendarDays className="size-4" aria-hidden="true" />
                    {t("rider.schedule")}
                  </Button>
                </div>
                {outsideZoneKm !== null && (
                  <p role="alert" className="rounded-xl border-2 border-amber-700 bg-amber-50 px-3 py-2 text-sm font-bold text-amber-950">
                    {tx(
                      `Estás a ${outsideZoneKm.toFixed(1)} km fuera de la zona operativa de ${ACTIVE_CITY.name}. Acercate al área marcada para comenzar.`,
                      `You are ${outsideZoneKm.toFixed(1)} km outside the ${ACTIVE_CITY.name} operating area. Get closer to the marked area to start.`,
                    )}
                  </p>
                )}
                {companionGate === "checking" && (
                  <p role="status" className="rounded-xl border border-pi-violet-900 bg-pi-violet-900 px-3 py-2 text-sm font-semibold text-white">
                    {tx("Buscando la app OmniDrop π Rider…", "Looking for the OmniDrop π Rider app…")}
                  </p>
                )}
                {companionGate === "missing" && (
                  <div role="alert" className="flex flex-col gap-2 rounded-xl border-2 border-red-900 bg-red-900 p-3 text-white">
                    <p className="text-sm font-bold">
                      {companion?.linked
                        ? tx(
                            "📍 Abrí la app OmniDrop π Rider en tu celular para activar el GPS y tocá Reintentar.",
                            "📍 Open the OmniDrop π Rider app on your phone to turn on GPS, then tap Retry.",
                          )
                        : tx(
                            "No detectamos la app compañera OmniDrop π Rider en este celular. Descargala y vinculala para continuar.",
                            "We did not detect the OmniDrop π Rider companion app on this phone. Download and link it to continue.",
                          )}
                    </p>
                    <a
                      href={COMPANION_APK_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-lg bg-white px-3 py-2 text-center text-sm font-bold text-red-900"
                    >
                      {tx("Descargar la app", "Download the app")}
                    </a>
                    <button
                      type="button"
                      onClick={() => void startWithCompanion(companionKind)}
                      disabled={isStarting}
                      className="rounded-lg border border-white px-3 py-2 text-sm font-bold text-white disabled:opacity-50"
                    >
                      {tx("Reintentar", "Retry")}
                    </button>
                  </div>
                )}
                {shiftStartHint && (
                  <p className="text-center text-xs text-pi-violet-900/80 dark:text-pi-violet-100/80">
                    {shiftStartHint}
                  </p>
                )}

                {/* Bloque 6D: full shift card only within 30 min of the shift; 1h notice before that. */}
                {shiftWindow && minutesToShift > 30 && minutesToShift <= 60 && (
                  <p className="rounded-xl border border-pi-gold-400/60 bg-pi-gold-100 px-3 py-2 text-xs font-semibold text-pi-violet-900">
                    {tx("⏰ Falta 1 hora para tu turno", "⏰ 1 hour to your shift")}
                  </p>
                )}
                {shiftWindow && minutesToShift <= 30 && (
                  <article
                    className={`rounded-2xl border p-3 ${
                      shiftReady
                        ? "border-pi-violet-600 bg-white dark:bg-pi-violet-900/60"
                        : "border-pi-violet-100 bg-white/80 dark:border-pi-violet-900 dark:bg-pi-violet-900/60"
                    }`}
                  >
                    {shiftReady ? (
                      <p role="status" className="text-sm font-bold text-pi-violet-700 dark:text-pi-violet-100">
                        {language === "es"
                          ? "✅ Estás listo para empezar el turno que agendaste"
                          : "✅ You're ready to start the shift you booked"}
                      </p>
                    ) : (
                      <p className="text-xs font-semibold uppercase tracking-wide text-pi-violet-700/80 dark:text-pi-violet-100">
                        {t("rider.nextShiftTitle")}
                      </p>
                    )}
                    <p className="mt-1 text-sm font-bold">{shiftWindowLabel}</p>
                    <p className="flex items-center gap-1 text-sm text-muted-foreground">
                      <MapPin className="size-3.5" aria-hidden="true" />
                      {language === "es" ? "Zona" : "Zone"} {shiftZoneName}
                    </p>
                    {shiftHighlight && (
                      <p className="mt-2 text-xs font-semibold text-pi-violet-700 dark:text-pi-violet-100">
                        {shiftHighlight}
                      </p>
                    )}
                    <Button
                      type="button"
                      onClick={() => void startWithCompanion("scheduled")}
                      disabled={!shiftReady || isStarting}
                      className="mt-3 h-11 w-full rounded-xl bg-pi-violet-700 font-semibold text-white shadow-sm hover:bg-pi-violet-700 disabled:bg-pi-violet-100 disabled:text-pi-violet-700 disabled:opacity-100 dark:disabled:bg-pi-violet-900 dark:disabled:text-pi-violet-100"
                    >
                      <Zap className="size-4" aria-hidden="true" />
                      {language === "es" ? "Comenzar este turno" : "Start this shift"}
                    </Button>
                    {!shiftReady && (
                      <p className="mt-1 text-center text-xs text-pi-violet-900/70 dark:text-pi-violet-100/70">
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
              <p role="status" className="rounded-xl border border-pi-gold-400/60 bg-pi-gold-100 p-3 text-xs text-pi-violet-700">
                {pauseReason && (
                  <span className="block font-bold">
                    {language === "es" ? pauseReason : "Automatic pause after 3 rejections in a row"}
                  </span>
                )}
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
                            onClick: () => void finishDelivery(order),
                            disabled:
                              (order.deliveryPin !== undefined || deliveryPinRequired(order.id)) &&
                              !/^\d{4}$/.test(deliveryPinInputs[order.id] ?? ""),
                          }
                        : {
                            label: t("rider.confirmPickup"),
                            Icon: CheckCircle2,
                            onClick: () => void handlePickupConfirmation(order),
                            disabled: !/^\d{4}$/.test(pickupPinInputs[order.id] ?? ""),
                          }
                    }
                    extra={
                      <>
                      {renderExternalRoute(order)}
                      {!order.pickedUp ? (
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
                        {(order.deliveryPin || deliveryPinRequired(order.id)) && (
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
                          <p className="text-xs text-muted-foreground">
                            {language === "es"
                              ? "Pedile el código al cliente al entregar el pedido."
                              : "Ask the customer for the code when handing over the order."}
                          </p>
                          {previewMode && order.deliveryPin && (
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
                      )}
                      </>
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
                      <p className="mt-1 text-xs text-muted-foreground">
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
                      action={
                        shiftPhase === "open"
                          ? {
                              label: language === "es" ? "Aceptar" : "Accept",
                              Icon: Bike,
                              onClick: () => acceptAvailableOrder(order),
                              disabled: !isActorActive(selectedRiderId),
                            }
                          : undefined
                      }
                      secondaryAction={
                        shiftPhase === "open"
                          ? {
                              label: language === "es" ? "Rechazar" : "Reject",
                              Icon: X,
                              onClick: () => rejectAvailableOrder(order),
                              disabled: !isActorActive(selectedRiderId),
                            }
                          : undefined
                      }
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
                style={{ backgroundColor: "#154036" }}
              >
                <SheetTitle className="text-2xl font-bold text-white">
                  {language === "es" ? "¡Hola, Pioneer!" : "Hi, Pioneer!"} 👋
                </SheetTitle>
                <SheetDescription className="text-white/80">
                  @{user?.username ?? "demo"} · {selectedRider?.name ?? t("rider.demoName")}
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
                  {RIDER_MENU_CARDS.map(({ id, icon: Icon, es, en }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => openMenuEntry(id)}
                      className="relative flex aspect-square flex-col items-start justify-between rounded-2xl border border-border bg-card p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      <Icon className="size-6 text-pi-violet-700" aria-hidden="true" />
                      <span className="text-sm font-semibold">
                        {language === "es" ? es : en}
                      </span>
                      {id === "messages" && (
                        <span
                          className="absolute right-3 top-3 min-w-6 rounded-full px-1.5 py-0.5 text-center text-xs font-bold"
                          style={{
                            backgroundColor: "#D69E4E",
                            color: "#0D2B24",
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
                    {RIDER_MENU_LINKS.map(({ id, icon: Icon, es, en }) => (
                      <li key={id}>
                        <button
                          type="button"
                          onClick={() => openMenuEntry(id)}
                          className="flex w-full items-center gap-3 py-4 text-left text-sm font-medium focus-visible:outline-2 focus-visible:outline-primary"
                        >
                          <Icon className="size-5 text-pi-violet-700" aria-hidden="true" />
                          <span className="flex-1">
                            {language === "es" ? es : en}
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
                  className="w-fit justify-start px-0 text-pi-violet-700"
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
          className="mx-auto flex h-[88dvh] w-full max-w-md flex-col gap-3 rounded-t-3xl border-pi-violet-100 bg-white p-4 pb-[calc(1rem+var(--omni-bottom-safe))] dark:border-pi-violet-900 dark:bg-background"
        >
          <SheetHeader className="p-0 pr-8 text-left">
            <SheetTitle className="text-pi-violet-900 dark:text-pi-violet-100">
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

      <RiderHelpSheet
        open={helpCenterOpen}
        onOpenChange={setHelpCenterOpen}
        riderId={selectedRiderId}
        language={language}
        activeOrder={selectedRouteOrder}
        isPaused={isPaused}
        storeWait={{
          arrived: Boolean(storeWaitForSelectedOrder && storeWait.arrivedAt !== null),
          remainingLabel: `${Math.floor(storeWaitRemainingMs / 60_000)}:${String(
            Math.ceil((storeWaitRemainingMs % 60_000) / 1000) % 60,
          ).padStart(2, "0")}`,
          canRelease: canReassignForStoreDelay,
        }}
        demoMode={previewMode}
        onConfirmArrival={confirmArrivalAtStore}
        onSimulateWait={simulateFourMinuteWait}
        onReleaseStoreDelay={releaseFromHelpCenter}
        onOpenReassignment={() => {
          setHelpCenterOpen(false);
          setIncidentReported(false);
          setHelpReason("own_problem");
          setHelpSelection(null);
          setHelpOpen(true);
        }}
        onNotice={setActionNotice}
      />

      <RiderHubSheet
        open={hubOpen}
        onOpenChange={setHubOpen}
        view={hubView}
        deliveredOrders={completedOrders}
        username={user?.username ?? "demo"}
      />

      <RiderStatusSheet
        open={statusMenuOpen}
        onOpenChange={setStatusMenuOpen}
        view={statusView}
        onViewChange={setStatusView}
        riderId={selectedRiderId}
        riderName={selectedRider?.name ?? t("rider.demoName")}
        username={user?.username ?? "demo"}
        language={language}
        isPaused={isPaused}
        pauseCountdown={pauseCountdown}
        hasActiveOrders={myDeliveries.length > 0}
        onPause={requestPause}
        onResume={requestResume}
        onEndShift={requestEndShift}
        onOpenSchedule={() => {
          setStatusMenuOpen(false);
          openSchedule("available");
        }}
      />

      <Sheet open={helpOpen} onOpenChange={setHelpOpen}>
        <SheetContent
          side="bottom"
          closeLabel={t("rider.close")}
          className="rounded-t-3xl p-4 pb-[calc(1rem+var(--omni-bottom-safe))]"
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
                    <summary className="cursor-pointer py-2 text-sm font-bold text-pi-violet-700">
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
                                className="rounded-xl border border-pi-violet-700/30 bg-pi-violet-50 p-3 text-xs font-semibold text-pi-violet-900 dark:border-pi-violet-700 dark:bg-pi-violet-900 dark:text-pi-violet-100"
                              >
                                {tx(
                                  `✅ Contacto previo registrado: ${contactAttempts.length} intento(s). Último a las ${formatContactTime(lastAttempt.at)} (${lastAttempt.channel === "call" ? "llamada" : "mensaje"}).`,
                                  `✅ Prior contact recorded: ${contactAttempts.length} attempt(s). Last at ${formatContactTime(lastAttempt.at)} (${lastAttempt.channel}).`,
                                )}
                              </p>
                            ) : (
                              <p
                                role="alert"
                                className="rounded-xl border border-pi-gold-400 bg-pi-gold-100 p-3 text-xs font-semibold text-pi-gold-700"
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
      {/* F6.1: onboarding on the main screen: install the app, then link this phone once. */}
      <Dialog open={onboardingOpen} onOpenChange={() => undefined}>
        <DialogContent
          showCloseButton={false}
          onInteractOutside={(event) => event.preventDefault()}
          onEscapeKeyDown={(event) => event.preventDefault()}
          className="max-h-[90vh] overflow-y-auto"
        >
          <DialogHeader>
            <DialogTitle>{tx("📍 Activá tu GPS de trabajo", "📍 Set up your work GPS")}</DialogTitle>
            <DialogDescription>
              {tx(
                "Para tomar pedidos necesitás la app OmniDrop π Rider en este celular. Se configura una sola vez.",
                "To take orders you need the OmniDrop π Rider app on this phone. It is set up only once.",
              )}
            </DialogDescription>
          </DialogHeader>
          <ol className="grid grid-cols-2 gap-2 text-center text-xs font-semibold">
            <li
              aria-current={onboardingStep === "install" ? "step" : undefined}
              className={`rounded-lg px-2 py-1 ${onboardingStep === "install" ? "bg-pi-violet-700 text-white" : "bg-pi-violet-100 text-pi-violet-900"}`}
            >
              {tx("1. Instalar", "1. Install")}
            </li>
            <li
              aria-current={onboardingStep === "link" || onboardingStep === "waiting" ? "step" : undefined}
              className={`rounded-lg px-2 py-1 ${onboardingStep === "link" || onboardingStep === "waiting" ? "bg-pi-violet-700 text-white" : "bg-pi-violet-100 text-pi-violet-900"}`}
            >
              {tx("2. Vincular", "2. Link")}
            </li>
          </ol>
          {onboardingStep === "install" && (
            <div className="flex flex-col gap-3">
              {downloadStep === "confirm" ? (
                <div className="flex flex-col gap-2 rounded-lg border-2 border-pi-violet-700 p-3">
                  <p className="text-sm font-semibold">
                    {tx(
                      "¿Descargar OmniDrop π Rider ahora? Tocá una sola vez y esperá unos segundos.",
                      "Download OmniDrop π Rider now? Tap once and wait a few seconds.",
                    )}
                  </p>
                  <a
                    href={COMPANION_APK_URL}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => setDownloadStep("started")}
                    className="flex min-h-11 items-center justify-center rounded-lg bg-pi-violet-700 px-3 py-2 text-sm font-semibold text-white"
                  >
                    {tx("Sí, descargar", "Yes, download")}
                  </a>
                  <button
                    type="button"
                    onClick={() => setDownloadStep("idle")}
                    className="min-h-11 rounded-lg border border-pi-violet-700 bg-white px-3 py-2 text-sm font-semibold text-pi-violet-900"
                  >
                    {tx("Cancelar", "Cancel")}
                  </button>
                </div>
              ) : downloadStep === "started" ? (
                <div className="flex flex-col gap-1">
                  <p role="status" className="rounded-lg bg-green-50 px-3 py-2 text-sm font-semibold text-green-900">
                    {tx(
                      "⬇️ Descarga iniciada. Abrí «omnidrop-pi-rider.apk» desde Descargas para instalarla.",
                      "⬇️ Download started. Open «omnidrop-pi-rider.apk» from Downloads to install it.",
                    )}
                  </p>
                  <button
                    type="button"
                    onClick={() => setDownloadStep("confirm")}
                    className="min-h-11 text-xs font-semibold text-pi-violet-900 underline"
                  >
                    {tx("¿No se descargó? Volver a intentar", "Did not download? Try again")}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setDownloadStep("confirm")}
                  className="min-h-11 rounded-lg bg-pi-violet-700 px-3 py-2 text-sm font-semibold text-white"
                >
                  ⬇️ {tx("Descargar OmniDrop π Rider (APK)", "Download OmniDrop π Rider (APK)")}
                </button>
              )}
              <ul className="list-disc space-y-1 pl-5 text-xs">
                <li>
                  {tx(
                    "Abrí el archivo e instalalo (si Android lo pide, permití instalar apps de esta fuente).",
                    "Open the file and install it (if Android asks, allow installing apps from this source).",
                  )}
                </li>
                <li>
                  {tx(
                    "Abrí OmniDrop π Rider y aceptá los 4 permisos: ubicación encendida, ubicación «Permitir todo el tiempo», batería sin restricciones y notificaciones.",
                    "Open OmniDrop π Rider and accept the 4 permissions: location on, location \"Allow all the time\", unrestricted battery and notifications.",
                  )}
                </li>
                <li>
                  {tx(
                    "Xiaomi / HyperOS: activá también «Inicio automático» para OmniDrop π Rider.",
                    "Xiaomi / HyperOS: also turn on \"Autostart\" for OmniDrop π Rider.",
                  )}
                </li>
              </ul>
              <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
                <input
                  type="checkbox"
                  checked={installConfirmed}
                  onChange={(event) => {
                    setInstallConfirmed(event.target.checked);
                    writeSessionFlag(INSTALL_CONFIRMED_KEY, event.target.checked);
                  }}
                  className="size-5 shrink-0 accent-pi-violet-700"
                />
                {tx("Ya descargué e instalé la app en este celular", "I downloaded and installed the app on this phone")}
              </label>
            </div>
          )}
          {onboardingStep === "link" && (
            <div className="flex flex-col gap-2">
              <p className="text-sm">
                {tx(
                  "Generá tu credencial, copiala y pegala en la app OmniDrop π Rider. Se hace una sola vez.",
                  "Generate your credential, copy it and paste it in the OmniDrop π Rider app. Done only once.",
                )}
              </p>
              <button
                type="button"
                onClick={() => void linkPhone()}
                className="min-h-11 rounded-lg bg-pi-violet-700 px-3 py-2 text-sm font-semibold text-white"
              >
                {tx("Generar mi credencial", "Generate my credential")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setInstallConfirmed(false);
                  writeSessionFlag(INSTALL_CONFIRMED_KEY, false);
                }}
                className="min-h-11 text-xs font-semibold text-pi-violet-900 underline"
              >
                {tx("← Volver al paso 1", "← Back to step 1")}
              </button>
            </div>
          )}
          {onboardingStep === "waiting" && (
            <div className="flex flex-col gap-2">
              {credentialBox(true)}
              <p role="status" className="rounded-lg bg-pi-violet-100 px-3 py-2 text-sm font-semibold text-pi-violet-900">
                {tx(
                  "⏳ Esperando que la app confirme… Pegá la credencial en la app y tocá Vincular.",
                  "⏳ Waiting for the app to confirm… Paste the credential in the app and tap Link.",
                )}
              </p>
            </div>
          )}
          {deviceLinkError && onboardingStep !== "done" && (
            <p role="alert" className="text-xs font-semibold text-red-700">
              {deviceLinkError}
            </p>
          )}
          {onboardingStep === "done" ? (
            <p role="status" className="rounded-lg bg-green-50 px-3 py-3 text-center text-base font-bold text-green-900">
              {tx("✅ ¡Listo! Tu celular quedó vinculado.", "✅ Done! Your phone is linked.")}
            </p>
          ) : (
            <button
              type="button"
              onClick={() => {
                setOnboardingLater(true);
                writeSessionFlag(ONBOARDING_LATER_KEY, true);
              }}
              className="min-h-11 text-xs text-muted-foreground underline"
            >
              {tx("Ahora no", "Not now")}
            </button>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
