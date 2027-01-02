"use client";

import dynamic from "next/dynamic";
import { deliveredBy } from "@/lib/omnidrop/rider-earnings";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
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
  playHornAlert,
  showSystemNotice,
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
  CLAIMABLE_STATUSES,
  DEMO_RIDERS,
  DEMO_RIDER_PROFILES,
  RIDER_QUICK_MESSAGES,
  RIDER_ZONES,
  SHIFT_BANDS,
  formatShiftRange,
  hasBandBooking,
  MAX_OPEN_ORDERS_PER_RIDER,
  SHIFT_WEEK_DAYS,
  customerWhatsAppUrl,
  getDemoRiderPosition,
  getPrepEstimate,
  getRiderContactAttempts,
  getRiderZoneName,
  getStore,
  isRiderAtStore,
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
  type PauseChoice,
  type ShiftStartSource,
  type RiderVehicle,
} from "@/contexts/rider-operations-context";
import {
  usePlatformConfig,
  type PlatformConfig,
} from "@/contexts/platform-config-context";
import { useMerchantOperations } from "@/contexts/merchant-operations-context";
import { calculateOrderFinancials, isRiderRecordTime } from "@/lib/omnidrop/financials";
import { affordableBonusPi } from "@/lib/omnidrop/pricing";
import { orderText } from "@/lib/omnidrop/saved-notes";
import { useTranslation } from "@/lib/i18n";
import { formatKm, formatPi } from "@/lib/currency-context";
import { formatLocale, weekdayInitials, weekdayName } from "@/lib/i18n/languages";
import { NativeGpsLink } from "@/components/omnidrop/native-entry";
import { ANDROID_APPS } from "@/lib/omnidrop/android-apps";
import { updateFirst, useAlertSetup, usePhoneAlarm } from "@/lib/omnidrop/native-alerts";
import { NotListeningNotice } from "@/components/omnidrop/alert-setup";
import { isNativeApp, needsSystemBrowser, updatesItself } from "@/lib/omnidrop/native-app";
import { COMPANION_APK_URL, riderApkAction, riderApkLabel } from "@/lib/i18n/rider-apk";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { sessionAuthHeaders } from "@/lib/omnidrop/session-client";
import { isTestnetEnv } from "@/lib/system-config";
import { ONBOARDING_POLL_MS, riderOnboardingStep } from "@/lib/omnidrop/rider-onboarding";
import { useOperatorAccess } from "@/components/omnidrop/preview-access-screen";
import { useOmniNavigation, useScreen } from "@/contexts/omnidrop-navigation-context";
import { isScreen } from "@/lib/omnidrop/navigation-stack";
import { OmniBackButton } from "@/components/omnidrop/omni-back-button";
import { RiderStatusSheet, type RiderStatusView } from "@/components/omnidrop/rider-status-sheet";
import { RiderHelpSheet } from "@/components/omnidrop/rider-help-sheet";
import { OlderOrders, useOrderHistory } from "@/components/omnidrop/order-history";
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
  isLowAccuracy,
  locationAgeMs,
  usableForArrival,
} from "@/lib/omnidrop/location-freshness";
import { MAX_SHIFT_MS, shiftEndPhase } from "@/lib/omnidrop/shift-end";

// Bloque 7C: companion app status and download link.
type CompanionStatus = {
  riderId?: string;
  versionCode?: number;
  ok?: boolean;
  linked?: boolean;
  lastSeenAt?: number | null;
  online?: boolean;
  /** Bloque 2a: the phone's heartbeat is recent, whatever its GPS does. */
  gpsAt?: number;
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
 * Try the shift link from a hidden iframe. Assigning it to
 * window.location could replace OmniDrop with an error page in Pi Browser
 * when the scheme is unknown; an iframe never leaves the page.
 */
function openCompanionApp(action: "start" | "stop") {
  try {
    const frame = document.createElement("iframe");
    frame.style.display = "none";
    frame.src = `omnidrop-rider://shift/${action}`;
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

const RiderMap = dynamic(
  () => import("@/components/omnidrop/rider-map").then((module) => module.RiderMap),
  { ssr: false, loading: () => <div className="absolute inset-0 animate-pulse bg-secondary" /> },
);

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
/** Drawer pages opened over the menu home ("menu/profile"...). */
const RIDER_MENU_PAGES = ["messages", "balance", "profile", "performance"] as const;
type ScheduleTab = "available" | "mine" | "history";
const SCHEDULE_TABS: readonly ScheduleTab[] = ["available", "mine", "history"];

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

/** Each entry has the same name as the page it opens. */
const RIDER_MENU_CARDS: { id: RiderMenuEntry; icon: LucideIcon; labelKey: string }[] = [
  { id: "messages", icon: MessageSquare, labelKey: "rider.menuCards.messages" },
  { id: "hours", icon: Clock3, labelKey: "rider.menuCards.hoursConnected" },
  { id: "balance", icon: Wallet, labelKey: "rider.menuCards.balance" },
  { id: "earnings", icon: CreditCard, labelKey: "ui.riderHubSheets.paymentsAndEarnings" },
];

const RIDER_MENU_LINKS: { id: RiderMenuEntry; icon: LucideIcon; labelKey: string }[] = [
  { id: "profile", icon: UserRound, labelKey: "rider.menuLinks.profile" },
  { id: "opportunities", icon: Gift, labelKey: "ui.riderHubSheets.opportunities" },
  { id: "performance", icon: TrendingUp, labelKey: "rider.menuLinks.performance" },
  { id: "group", icon: Trophy, labelKey: "ui.riderStatusSheet.weeklyGroupAndScore" },
  { id: "help", icon: Headphones, labelKey: "ui.riderHelpSheet.helpCenter" },
  { id: "settings", icon: Settings, labelKey: "rider.menuLinks.settings" },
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
    (order) => typeof order.deliveredAt === "number" && isRiderRecordTime(order, order.deliveredAt),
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

/** At the store. Its delay counts from the time it promised: who arrives while it prepares is just early. */
function arrivalAt(order: Order) {
  const now = Date.now();
  const promised = order.status === "preparing" ? getPrepEstimate(order)?.readyAt ?? 0 : 0;
  return { orderId: order.id, arrivedAt: now, waitStartedAt: Math.max(now, promised) };
}

function RiderTaskCard({
  order,
  config,
  bonusPi,
  t,
  statusLabel,
  action,
  secondaryAction,
  estimateVehicle,
  storeKm,
  extra,
}: {
  order: Order;
  config: PlatformConfig;
  bonusPi: number;
  t: (key: string, values?: Record<string, string | number>) => string;
  statusLabel: string;
  action?: {
    label: string;
    Icon: LucideIcon;
    onClick: () => void;
    disabled?: boolean;
    variant?: "default" | "outline";
  };
  /** `note`: what it costs, said next to the buttons. */
  secondaryAction?: {
    label: string;
    Icon: LucideIcon;
    onClick: () => void;
    disabled?: boolean;
    note: string;
  };
  extra?: ReactNode;
  /** Shows the total delivery estimate with this vehicle (offered orders). */
  estimateVehicle?: DeliveryVehicle;
  /** From the rider to the store (offered orders), when it is known. */
  storeKm?: number;
}) {
  const store = getStore(order.storeId);
  const financials = calculateOrderFinancials(order, config);
  const realizedBonus =
    order.status === "delivered" ? order.riderPerformanceBonusPi ?? 0 : affordableBonusPi(order, bonusPi);
  const earnings = financials.riderFeePi + realizedBonus;

  return (
    <article className="rounded-2xl border border-border/80 bg-background/95 p-3 shadow-sm">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="truncate text-sm font-bold">
            {order.isCourier
              ? t("ui.riderView.expressErrand")
              : store?.name ?? t("orders.storeFallback")}
          </h4>
          <p className="text-xs text-muted-foreground">
            {t("orders.orderLabel").replace("{id}", order.id)}
          </p>
          {order.isCourier && (
            <span className="mt-1 inline-flex rounded-full bg-pi-gold-400/25 px-2 py-0.5 text-xs font-bold text-amber-900">
              {t("ui.riderView.expressERRAND")}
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
            <span>{orderText(order.pickupAddress, t)}</span>
          </p>
          <p className="flex items-start gap-1.5">
            <MapPinned className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span>{orderText(order.address, t)}</span>
          </p>
          {order.description && (
            <p className="ps-5">{orderText(order.description, t)}</p>
          )}
        </div>
      ) : (
        <p className="mt-2 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
          <span className="flex min-w-0 max-w-full items-center gap-1.5">
            <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{order.pickedUp ? order.address : store?.address}</span>
          </span>
          {storeKm !== undefined && (
            <strong className="font-bold text-foreground">
              {t("rider.offer.distance", { km: formatKm(Math.max(0.1, storeKm)) })}
            </strong>
          )}
        </p>
      )}

      {order.status === "preparing" &&
        (order.prepTimeMinutes === undefined ? (
          <p className="mt-1 text-xs text-muted-foreground">{t("ui.riderView.noEstimateYet")}</p>
        ) : (
          <PrepEstimateNotice order={order} compact />
        ))}

      <div className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-pi-gold-400/60 bg-pi-gold-100 px-3 py-2">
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

      {estimateVehicle && !order.isCourier && (
        <DeliveryEstimateNotice order={order} vehicle={estimateVehicle} compact />
      )}

      {extra}

      {action && secondaryAction ? (
        // In sight while the panel scrolls: an offer is answered in seconds.
        <div className="sticky bottom-0 -mx-3 -mb-3 mt-1 grid grid-cols-2 gap-2 rounded-b-2xl bg-background px-3 pb-3 pt-2">
          <p className="col-span-2 text-xs text-muted-foreground">{secondaryAction.note}</p>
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
    reportRiderAtStore,
  } = useOmnidrop();
  const { getStoreDetails } = useMerchantOperations();
  const { previewMode, user } = usePiAuth();
  const { config, isActorActive } = usePlatformConfig();
  // Bloque 6D: alert sound preference and demo rain notice.
  const alertSound = useAlertSound(!previewMode);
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
    queuedPause,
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
    activeBooking,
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
  const { locale, t } = useTranslation();
  const pickedUpReleaseNotice =
    t("ui.riderView.thisOrderWasAlreadyPickedUpFrom");

  const [selectedRouteOrderId, setSelectedRouteOrderId] = useState<string | null>(null);
  /** The available order shown on the map, when there is more than one. */
  const [previewOrderId, setPreviewOrderId] = useState<string | null>(null);
  // NAV-2: the open sheet and its page come from the navigation stack (browser
  // history), so Android Back closes them one at a time. Going back never
  // ends, pauses or cancels anything: it only changes what is on screen.
  const nav = useOmniNavigation();
  const menuScreen = useScreen("menu");
  const menuOpen = menuScreen.open;
  const menuPage: RiderMenuPage =
    RIDER_MENU_PAGES.find((page) => menuScreen.screen === `menu/${page}`) ?? "home";
  // "Reportar un incidente"; "incident/detail" is the step of the chosen issue.
  const incidentScreen = useScreen("incident");
  const helpOpen = incidentScreen.open;
  // Help Center (headphones icon and side menu).
  const helpCenterOpen = useScreen("help").open;
  const scheduleScreen = useScreen("schedule");
  const scheduleOpen = scheduleScreen.open;
  // Status and operations profile sheet, opened from the top pill.
  const statusScreen = useScreen("status");
  const statusMenuOpen = statusScreen.open;
  const statusView: RiderStatusView = statusScreen.screen === "status/group" ? "group" : "status";
  // Earnings, Opportunities and Settings sheets.
  const hubScreen = useScreen("hub");
  const hubOpen = hubScreen.open;
  const hubView: RiderHubView =
    (["opportunities", "settings"] as const).find((view) => isScreen(hubScreen.screen, `hub/${view}`)) ??
    "earnings";
  const [navigationPreference] = useRiderNavigationPreference();
  const [incidentReported, setIncidentReported] = useState(false);
  // Connection shifts tabs replace their history entry instead of adding one.
  const scheduleTab: ScheduleTab =
    SCHEDULE_TABS.find((tab) => scheduleScreen.screen === `schedule/${tab}`) ?? "available";
  const setScheduleTab = (tab: ScheduleTab) => {
    if (isScreen(nav.top, "schedule")) nav.switchTo(`schedule/${tab}`);
  };
  // ×, Escape and the backdrop close the whole flow and its entries at once.
  const closeSheets = (open: boolean) => {
    if (!open) nav.closeAll();
  };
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
  const panelRef = useRef<HTMLDivElement>(null);
  const [contactNotice, setContactNotice] = useState<{ orderId: string; text: string } | null>(
    null,
  );
  const [omniRedeemMessage, setOmniRedeemMessage] = useState<string | null>(null);
  const [helpReason, setHelpReason] = useState<
    "store_delay" | "own_problem" | null
  >(null);
  const [helpSelection, setHelpSelection] = useState<RiderHelpIssue | null>(null);
  // The chosen issue shows only on its own step, so Back returns to the list.
  const helpSelected = incidentScreen.screen === "incident/detail" ? helpSelection : null;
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
  const downloadUntil = useRef(0);
  const [downloading, setDownloading] = useState(false);
  useEffect(() => {
    if (!downloading) return;
    const timer = window.setTimeout(() => setDownloading(false), 10_000);
    return () => window.clearTimeout(timer);
  }, [downloading]);

  const apkButton = (guided = false) => {
    // Inside the app there is nothing to install: only a newer version is offered, and since v1.5.4 by its own notice (AppUpdate).
    if (isNativeApp() && (apkAction === "download" || (apkAction === "update" && updatesItself()))) return <NativeGpsLink />;
    const disabled = downloading || (!guided && apkAction === "current");
    return (
      <button
        type="button"
        data-apk={COMPANION_APK_URL}
        disabled={disabled}
        onClick={() => {
          if (disabled || Date.now() < downloadUntil.current) return;
          downloadUntil.current = Date.now() + 10_000;
          setDownloading(true);
          // There, InstallGuide takes this same tap to the phone's browser (data-apk).
          if (!needsSystemBrowser()) window.open(COMPANION_APK_URL, "_blank", "noopener,noreferrer");
          if (guided) setDownloadStep("started");
        }}
        className={`min-h-11 rounded-lg border px-3 py-2 text-center text-sm font-semibold disabled:cursor-not-allowed disabled:border-stone-300 disabled:bg-stone-100 disabled:text-stone-500 ${guided ? "bg-pi-violet-700 text-white" : "border-pi-violet-700 bg-white text-pi-violet-900"}`}
      >
        {guided && !downloading ? t("ui.riderView.yesDownload") : riderApkLabel(t, apkAction, downloading)}
      </button>
    );
  };
  const [companionGate, setCompanionGate] = useState<"idle" | "checking" | "missing">("idle");
  /** Start blocked: the rider is this many km outside the operating area (null = not blocked). */
  const [outsideZoneKm, setOutsideZoneKm] = useState<number | null>(null);
  const [companionKind, setCompanionKind] = useState<ShiftStartSource>("high_demand");
  const [selectedRiderId, setSelectedRiderId] = useState(lockedRiderId ?? DEMO_RIDERS[0].id);
  const apkAction = riderApkAction(companion?.riderId === selectedRiderId ? companion : null);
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
  const pausePending = !!queuedPause;
  const shiftExpired = activeShiftEndsAt !== null && getShiftStatus(clockNow).shiftNow >= activeShiftEndsAt;
  const shiftRunning = isOnline && !(pausedUntil !== null && pausedUntil > clockNow);
  const [shiftSync, setShiftSync] = useState<"saving" | "saved" | "failed">("saving");
  const [gpsStart, setGpsStart] = useState({ rider: selectedRiderId, at: 0, until: Date.now() + 15_000 });
  const gpsReady = companion?.riderId === selectedRiderId && companion?.linked && companion.gpsAt !== undefined &&
    companion.gpsAt >= (gpsStart.rider === selectedRiderId ? gpsStart.at : 0) &&
    clockNow + serverClockOffsetMs - companion.gpsAt <= 120_000;
  const connectingGps = shiftSync === "saving" || clockNow < gpsStart.until;
  const gpsMissing = reportsShift && shiftRunning && !gpsReady && shiftSync === "saved" && !connectingGps;
  // In the Android app the GPS is asked for again by itself, with nothing on the screen.
  useEffect(() => {
    if (!gpsMissing || !isNativeApp()) return;
    openCompanionApp("start");
    const timer = window.setInterval(() => openCompanionApp("start"), 30_000);
    return () => window.clearInterval(timer);
  }, [gpsMissing]);
  const statusInterval = shiftRunning && !gpsReady ? (connectingGps ? 2500 : 8000) : 30_000;
  const previousShift = useRef({ rider: selectedRiderId, running: shiftRunning, online: isOnline });
  const shiftWrites = useRef(Promise.resolve());
  const [retryShift, setRetryShift] = useState(0);
  useEffect(() => {
    if (!reportsShift) return;
    let cancelled = false;
    const previous = previousShift.current;
    const same = previous.rider === selectedRiderId;
    const start = same && !previous.running && shiftRunning && !shiftExpired;
    const stop = same && ((previous.online && !isOnline) || (previous.running && !shiftRunning));
    setShiftSync("saving");
    // Serialize writes so a delayed start cannot overwrite a later stop.
    const save = () => {
      shiftWrites.current = shiftWrites.current.then(async () => {
        if (cancelled) return;
        try {
          const response = await fetch("/api/rider-device/status", {
            method: "POST",
            headers: { "content-type": "application/json", ...sessionAuthHeaders() },
            credentials: "include",
            signal: AbortSignal.timeout(12_000),
            body: JSON.stringify({ riderId: selectedRiderId, online: isOnline, pausedUntil, pausePending, endsAt: activeShiftEndsAt }),
          });
          const result = await response.json();
          if (!response.ok || !result.ok) throw new Error();
          if (cancelled) return;
          previousShift.current = { rider: selectedRiderId, running: shiftRunning, online: isOnline };
          if (start) setGpsStart({ rider: selectedRiderId, at: result.shift.updatedAt, until: Date.now() + 15_000 });
          setShiftSync("saved");
          if (start || stop) openCompanionApp(start ? "start" : "stop");
        } catch {
          if (!cancelled) setShiftSync("failed");
        }
      });
    };
    const timer = window.setTimeout(save, start || stop || pausePending || pausedUntil !== null ? 0 : 800);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [reportsShift, selectedRiderId, isOnline, shiftRunning, pausedUntil, pausePending, shiftExpired, activeShiftEndsAt, retryShift]);
  useEffect(() => {
    if (!reportsShift) return;
    const controller = new AbortController();
    let timer: number;
    const load = async () => {
      try {
        const response = await fetch(`/api/rider-device/status?riderId=${encodeURIComponent(selectedRiderId)}`, {
          headers: sessionAuthHeaders(), credentials: "include", cache: "no-store", signal: controller.signal,
        });
        if (response.ok) {
          const data: CompanionStatus = await response.json();
          if (!controller.signal.aborted) setCompanion(data);
        }
      } catch {
        // Retain the last fix until it expires.
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(load, statusInterval);
      }
    };
    void load();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [reportsShift, selectedRiderId, statusInterval]);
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
      CLAIMABLE_STATUSES.includes(order.status) &&
      order.claimed &&
      belongsToSelectedRider(order),
  );
  // Orders this rider rejected (saved in their metrics) leave only their own
  // list; the order stays the same for the store and the other riders.
  const rejectedOrderIds = new Set(
    (riderMetrics[selectedRiderId]?.events ?? [])
      .filter((event) => event.kind === "rejected")
      .map((event) => event.orderId),
  );
  // Offered from the moment the store accepts them, so the rider travels meanwhile; the ready ones first.
  const available = orders
    .filter(
      (order) =>
        CLAIMABLE_STATUSES.includes(order.status) && !order.claimed && !rejectedOrderIds.has(order.id),
    )
    .sort((a, b) => Number(b.status === "ready") - Number(a.status === "ready"));
  // Bloque 6D: horn when there is an order nobody heard yet, also one that waited for the shift to start.
  // F6.2: no horn in the last 5 min of a shift (no new orders then).
  // Alerta: only on shift and not paused (as the phone app).
  const hornShiftNow = getShiftStatus(clockNow).shiftNow;
  const hornPaused = pausedUntil !== null && clockNow < pausedUntil;
  const takesOrders =
    isOnline && !hornPaused && !pausePending && shiftEndPhase(activeShiftEndsAt, hornShiftNow) === "open";
  const waiting = takesOrders ? available.map((order) => order.id) : [];
  // v1.5.1: in OmniRider the phone itself rings; v1.5.3: also locked without its GPS linked. It asks the server again with
  // each change of the shift and once the server has it.
  const phoneRings = usePhoneAlarm({
    session: !previewMode,
    sound: alertSound.enabled,
    listen: reportsShift && isOnline ? `${pausedUntil ?? 0}:${shiftSync}` : "",
    waiting,
    busy: isOnline || myDeliveries.length > 0,
  });
  useNewItemAlert(
    waiting,
    alertSound.enabled && !phoneRings && takesOrders,
    (ids) => {
      playHornAlert();
      void showSystemNotice(t("merchant.sections.new"), ids.join(", "));
    },
  );
  const soundLocked = isOnline && alertSound.enabled && !phoneRings && !alertSoundReady();
  // With nothing on offer, only the title of the ready ones stays.
  const offerGroups = [
    { status: "ready", title: t("rider.readySection") },
    { status: "preparing", title: t("ui.riderView.beingPrepared") },
  ]
    .map((group) => ({ ...group, offers: available.filter((order) => order.status === group.status) }))
    .filter(({ status, offers }) => offers.length > 0 || (status === "ready" && available.length === 0));
  const isMyDelivery = (order: Order) =>
    deliveredBy(order, selectedRiderId, previewMode && selectedRiderId === DEMO_RIDERS[0].id);
  const completedOrders = useMemo(() => orders.filter(isMyDelivery), [orders, selectedRiderId, previewMode]);
  // Earnings count the older deliveries read from the server too; the completion rate does not.
  const history = useOrderHistory(isMyDelivery);
  const deliveries = useMemo(
    () => history.orders.filter(isMyDelivery),
    [history.orders, selectedRiderId, previewMode],
  );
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
      deliveries.reduce((total, order) => {
        const financials = calculateOrderFinancials(order, config);
        return (
          total +
          financials.riderFeePi +
          (order.riderPerformanceBonusPi ?? 0)
        );
      }, 0),
    [deliveries, config],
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
  const isDelivering = isOnline && !isPaused && !pausePending;
  // With no delivery of its own, the map shows where the available order starts and ends.
  // A store is public: its own pin is exact. The customer's point stays approximate (R7).
  const previewOrder =
    !selectedRouteOrder && isDelivering
      ? available.find((order) => order.id === previewOrderId) ?? available[0] ?? null
      : null;
  // The distance to the store of each offer: from the GPS, if it is in the city. The demo without it, from the centre.
  const inCity = riderLocation && getDistanceMeters(riderLocation, ACTIVE_CITY.center) <= ACTIVE_CITY.maxRadiusKm * 1000;
  const offersFrom = inCity ? riderLocation : previewMode ? ACTIVE_CITY.center : null;
  const storeKmOf = (order: Order) => {
    const store = order.isCourier ? undefined : getStoreDetails(order.storeId);
    const point = store?.pickupPoint ?? store?.coordinates;
    return offersFrom && point ? getDistanceMeters(offersFrom, point) / 1000 : undefined;
  };
  const previewStore = previewOrder && !previewOrder.isCourier ? getStoreDetails(previewOrder.storeId) : undefined;
  const mapOrder =
    previewOrder && previewStore
      ? { ...previewOrder, pickupCoordinates: previewStore.pickupPoint ?? previewStore.coordinates }
      : previewOrder ?? selectedRouteOrder;
  const pauseRemainingSeconds = isPaused
    ? Math.max(0, Math.ceil(((pausedUntil ?? clockNow) - clockNow) / 1000))
    : 0;
  const pauseCountdown = `${String(Math.floor(pauseRemainingSeconds / 60)).padStart(2, "0")}:${String(
    pauseRemainingSeconds % 60,
  ).padStart(2, "0")}`;
  const shiftNow = shiftStatus.shiftNow;
  // F6.2: last 5 min of the shift (no new orders) and its end.
  const shiftPhase = shiftEndPhase(activeShiftEndsAt, shiftNow);
  const lastCallMinutes =
    activeShiftEndsAt === null ? 0 : Math.max(1, Math.ceil((activeShiftEndsAt - shiftNow) / 60_000));
  const shiftEndNotice =
    !isOnline || shiftPhase === "open" || (shiftPhase === "ended" && myDeliveries.length === 0)
      ? null
      : shiftPhase === "last_call"
        ? t("ui.riderView.yourShiftEndsInValue1MinYou", { value1: lastCallMinutes })
        : t("ui.riderView.finishingOnDeliveryYourShiftClosesWhen");
  // Current shift or the next one that has not ended (several per day allowed).
  const nextShift = shiftStatus.window;
  const connectedMs =
    totalConnectedMs +
    (isOnline && connectedSince !== null
      ? Math.max(0, clockNow - connectedSince)
      : 0);
  // F6.2: at the end of the shift, close it by itself. A booked one waits for the order
  // in course ("Finalizando al entregar"); at its 8 hours it closes in any case, and
  // that delivery is finished off shift.
  const finishingOnDelivery = useRef(false);
  const deliveriesLeft = myDeliveries.length;
  useEffect(() => {
    if (!queuedPause || deliveriesLeft || shiftExpired || !isOnline) return;
    // A temporarily empty sync result is not proof that a delivery finished.
    if (!queuedPause.orderIds.every(id => orders.some(order => order.id === id &&
      (order.status === "delivered" || order.status === "cancelled" || !order.claimed)))) return;
    pauseShift(queuedPause.choice);
  }, [queuedPause, deliveriesLeft, shiftExpired, isOnline, orders, pauseShift]);
  // The store may cancel an order while the rider travels to it: its card goes away, so it is said.
  const heldOrderIds = useRef<string[]>([]);
  useEffect(() => {
    const gone = orders.find((order) => order.status === "cancelled" && heldOrderIds.current.includes(order.id));
    if (gone) setActionNotice(`${t("orders.orderLabel").replace("{id}", gone.id)}: ${t("status.cancelled")}`);
    heldOrderIds.current = myDeliveries.map((order) => order.id);
  }, [orders, selectedRiderId, t]);
  // NAV-2: with a shift or a delivery in course, Android Back on the map asks
  // before leaving. Leaving never ends the shift or cancels the delivery.
  const guardExit = isOnline || deliveriesLeft > 0;
  const { setExitGuard } = nav;
  useEffect(() => setExitGuard(guardExit), [guardExit, setExitGuard]);
  useEffect(() => {
    if (!isOnline || shiftPhase !== "ended" || activeShiftEndsAt === null) {
      finishingOnDelivery.current = false;
      return;
    }
    const atLimit = connectedSince !== null && clockNow - connectedSince >= MAX_SHIFT_MS;
    if (deliveriesLeft > 0 && !atLimit) {
      finishingOnDelivery.current = true;
      return;
    }
    // Closed on time: the session ends at the shift's end (real time), even if
    // the app was closed then; after a last delivery, now.
    const endReal = activeShiftEndsAt - (shiftNow - clockNow);
    endShift(finishingOnDelivery.current ? undefined : endReal);
    finishingOnDelivery.current = false;
    setActionNotice(t("ui.riderView.yourShiftHasEnded"));
  }, [activeShiftEndsAt, clockNow, connectedSince, deliveriesLeft, endShift, isOnline, shiftNow, shiftPhase, t]);

  const messages = useMemo(() => {
    const items: { id: string; title: string; detail: string }[] = [];

    if (preferences.inAppOrderUpdates) {
      for (const order of myDeliveries) {
        items.push({
          id: `route-${order.id}`,
          title: order.status === "preparing"
            ? `${t("ui.riderView.beingPrepared")}: ${order.id}`
            : t(order.pickedUp ? "rider.noticeDeliverOrder" : "rider.noticePickupOrder").replace("{id}", order.id),
          detail: order.pickedUp
            ? order.address
            : order.pickupAddress ?? getStore(order.storeId)?.address ?? "",
        });
      }
      if (isDelivering && activeRiders.length > 0) {
        for (const order of available) {
          items.push({
            id: `ready-${order.id}`,
            title: order.status === "ready"
              ? t("rider.noticeReadyOrder").replace("{id}", order.id)
              : `${t("ui.riderView.beingPrepared")}: ${order.id}`,
            detail: order.isCourier
              ? orderText(order.pickupAddress, t)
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
            weekdayName(nextShift.shift.dayOfWeek, t),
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
    // The issue step belonged to the previous order: leave it, not a dead Back.
    nav.close("incident/detail");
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
        : arrivalAt(selectedRouteOrder),
    );
  }, [
    pickupCoordinates,
    riderHasLiveGps,
    riderLocation,
    selectedRouteOrder,
  ]);

  // The customer's tracking says it too: every order that waits at a store within reach, once each.
  useEffect(() => {
    if (!riderHasLiveGps || !riderLocation) return;
    for (const order of myDeliveries) {
      const pickup = order.pickupCoordinates ?? getStore(order.storeId)?.coordinates;
      if (!order.pickedUp && pickup && getDistanceMeters(riderLocation, pickup) <= 150) reportRiderAtStore(order.id);
    }
  }, [myDeliveries, reportRiderAtStore, riderHasLiveGps, riderLocation]);

  function openSchedule(tab: ScheduleTab = "available") {
    setScheduleNotice(null);
    nav.open(`schedule/${tab}`);
  }

  function handleBookSlot(slotId: string) {
    const result = bookSlot(slotId);
    if (!result.ok) {
      setScheduleNotice(t(result.message ?? "shift.messages.notSaved"));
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
          ? t("ui.riderView.anotherRiderTookYourShiftYouAre")
          : null
        : t(result.message ?? "shift.messages.notSaved"),
    );
  }

  /**
   * "high_demand": top Start button (free delivery). "scheduled": the button in
   * the booked shift card. No source (side menu): whichever way is allowed.
   */
  function beginShift(source?: ShiftStartSource) {
    // v1.5.3: never to work with an app that may not ring while it is locked.
    if (!previewMode && updateFirst()) return;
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
        t("ui.riderView.yourShiftEndsInValue1MinYou", { value1: left }),
      );
      return;
    }
    if (!startShift(source, selectedRiderId)) {
      setActionNotice(
        t(
          source === "high_demand"
            ? "rider.start.highDemandOnly"
            : source === "scheduled"
              ? "rider.start.tooEarly"
              : "rider.start.notYet",
        ),
      );
      return;
    }
    setActionNotice(null);
  }

  /** Ending the shift is blocked while the rider still has an assigned order. */
  function requestEndShift() {
    nav.closeAll();
    if (myDeliveries.length > 0) {
      setActionNotice(
        t("ui.riderView.youHaveAnActiveOrderCompleteIt"),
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
        {t("ui.riderView.openGPSRoute")}
        {" · "}
        {order.pickedUp
          ? t("ui.riderView.toCustomer")
          : t("ui.riderView.toStore")}
        {" ("}
        {navigationPreference === "google" ? "Google Maps" : "OpenStreetMap"}
        {")"}
      </a>
    );
  }

  /**
   * Side menu: drawer pages, the 1B status/group sheet or the rider hub, each
   * opened on top of the menu so Back returns to it.
   */
  function openMenuEntry(entry: RiderMenuEntry) {
    if (
      entry === "messages" ||
      entry === "balance" ||
      entry === "profile" ||
      entry === "performance"
    ) {
      nav.open(`menu/${entry}`);
      return;
    }
    if (entry === "hours") openStatusSheet("status");
    else if (entry === "group") openStatusSheet("group");
    else if (entry === "help") nav.open("help");
    else nav.open(`hub/${entry}`);
  }

  /** Opens the status sheet (top pill) or its Group view. */
  function openStatusSheet(view: RiderStatusView) {
    nav.open(view === "group" ? "status/group" : "status");
  }

  function requestPause(choice: PauseChoice) {
    nav.closeAll();
    setClockNow(Date.now());
    if (!pauseShift(choice, myDeliveries.map(order => order.id))) {
      setActionNotice(
        t("ui.riderView.couldNotPauseYourShiftHasNot"),
      );
      return;
    }
    setActionNotice(null);
  }

  function requestResume() {
    nav.closeAll();
    setClockNow(Date.now());
    resumeShift();
    setActionNotice(null);
  }

  function runShiftSimulation() {
    setClockNow(Date.now());
    if (!simulateShiftStart()) {
      setActionNotice(
        t("ui.riderView.scheduleAShiftFirstToSimulateIt"),
      );
      return;
    }
    setActionNotice(null);
  }

  function runShiftEndSimulation() {
    setClockNow(Date.now());
    if (!simulateShiftEnd()) {
      setActionNotice(
        t("ui.riderView.startABookedShiftToSimulateIts"),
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
        t("ui.riderView.thisOrderHasNoAssignedRiderAnd"),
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
        t(
          order.deliveryPin !== undefined || deliveryPinRequired(order.id)
            ? "rider.delivery.pinFailed"
            : "rider.delivery.failed",
        ),
      );
      return;
    }
    setDeliveryPinInputs((current) => ({ ...current, [order.id]: "" }));
    setActionNotice(null);
    setClockNow(Date.now());
  }

  function acceptAvailableOrder(order: Order) {
    if (!isDelivering) {
      setActionNotice(t(isPaused ? "rider.accept.paused" : "rider.accept.offShift", { start: t("rider.startShift") }));
      return;
    }
    if (shiftPhase !== "open" && shiftEndNotice) {
      setActionNotice(shiftEndNotice);
      return;
    }
    if (!isActorActive(selectedRiderId)) {
      setActionNotice(
        t("ui.riderView.thisRiderIsPausedAndCannotAccept"),
      );
      return;
    }
    // The server checks it too: nobody holds more orders than can be delivered.
    const open = orders.filter((item) =>
      item.claimedByRiderId === selectedRiderId && item.status !== "delivered" && item.status !== "cancelled");
    if (open.length >= MAX_OPEN_ORDERS_PER_RIDER) {
      setActionNotice(t("rider.accept.limit", { count: MAX_OPEN_ORDERS_PER_RIDER }));
      // The offers are below the three orders in hand, and the notice is at the top.
      panelRef.current?.scrollTo({ top: 0 });
      return;
    }
    if (!claimOrder(order.id, selectedRiderId)) {
      setActionNotice(
        t("ui.riderView.thisOrderIsNoLongerAvailable"),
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
      t("ui.riderView.orderRejected"),
    );
    setClockNow(Date.now());
    setActionNotice(
      result.autoPaused
        ? t("ui.riderView.wePausedYouForValue1MinBecause", { value1: AUTO_PAUSE_MINUTES })
        : isDelivering && streak < AUTO_PAUSE_REJECTION_LIMIT
          ? t("ui.riderView.ifYouKeepRejectingOrdersItWill", { value1: AUTO_PAUSE_REJECTION_LIMIT, value2: streak, value3: AUTO_PAUSE_REJECTION_LIMIT })
          : t("ui.riderView.youRejectedValue1ItLeavesYourList", { value1: order.id }),
    );
  }

  async function handlePickupConfirmation(order: Order) {
    setSelectedRouteOrderId(order.id);
    const enteredPin = pickupPinInputs[order.id] ?? "";
    if (!(await confirmPickup(order.id, { pin: enteredPin }))) {
      setActionNotice(
        t("ui.riderView.pickupCouldNotBeConfirmedThePIN"),
      );
      return;
    }
    setPickupPinInputs((current) => ({ ...current, [order.id]: "" }));
    setStoreWait({ orderId: order.id, arrivedAt: null, waitStartedAt: null });
    resetRejectionStreak(selectedRiderId);
    setActionNotice(null);
  }

  function confirmArrivalAtStore() {
    if (selectedRouteOrder) setStoreWait(arrivalAt(selectedRouteOrder));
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
          t("ui.riderView.selectAValidSupportIssue"),
      };
    }
    const orderId = selectedRouteOrder?.id;
    const result = createSupportTicket({
      source: "rider",
      riderId: selectedRiderId,
      category: option.categoryKey,
      issue: option.issueKey,
      details: option.protocolKey,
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
      t("ui.riderView.categorizedTicketValue1SentToAdmin", { value1: result.ticketId }),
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
      return t("ui.riderView.confirmArrivalAtTheStoreAndComplete");
    }
    const note = "ui.riderView.storeDelayOrderNotReadyAfter4";
    const released = releaseOrder(selectedRouteOrder.id, selectedRiderId, note, true);
    if (!released.ok) {
      return t("rider.releaseFailed");
    }
    recordRiderMetric(selectedRiderId, "ticket", selectedRouteOrder.id, note);
    const text =
      t("ui.riderView.orderReleasedWithoutPenaltyTheStoreDelay");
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
        t("ui.riderView.confirmArrivalAtTheStoreAndComplete"),
      );
      return;
    }
    const ownProblem = reason === "own_problem";
    const note =
      reason === "store_delay"
        ? "ui.riderView.storeDelayOrderNotReadyAfter4"
        : "ui.riderView.reassignedDueToRiderVehiclePersonalIssue";
    const released = releaseOrder(
      selectedRouteOrder.id,
      selectedRiderId,
      note,
      reason === "store_delay",
    );
    if (!released.ok) {
      setActionNotice(t("rider.reassignFailed"));
      return;
    }

    if (reason === "store_delay") {
      reportIncident("store_problem", selectedRouteOrder.id);
      recordRiderMetric(selectedRiderId, "ticket", selectedRouteOrder.id, note);
      const ticket = createRiderSupportTicket("store_not_ready");
      setActionNotice(
        ticket.ok
          ? t("ui.riderView.orderReleasedWithoutPenaltyTheStoreDelay")
          : t("ui.riderView.orderReleasedWithoutPenaltyButTheSupport"),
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
          ? t("ui.riderView.orderReassignedValue1PointsAndValue2OMNI", { value1: RIDER_ISSUE_POINT_PENALTY, value2: penalty.amountDeducted ?? 0 })
          : t("ui.riderView.orderReassignedAndPenaltyAppliedButThe"),
      );
    }
    nav.closeAll();
    setHelpReason(null);
    setHelpSelection(null);
    setIncidentReported(true);
  }

  function redeemRiderPriorityPass() {
    const result = redeemOmniTokens({
      roleKey: riderOmniRoleKey,
      amount: 25,
      rewardType: "priority_pass",
      label: "ui.riderView.orderPriorityPass",
    });
    setOmniRedeemMessage(t(result.ok ? "ui.riderView.priorityPassActivated" : "common.redeemFailed"));
  }

  const shiftWindow = shiftStatus.window;
  const shiftWindowLabel = shiftWindow
    ? `${weekdayName(shiftWindow.shift.dayOfWeek, t)} · ${
        formatShiftRange(shiftWindow.shift.startTime, shiftWindow.shift.durationHours)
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
      ? t("ui.riderView.yourShiftHasStartedValue1", { value1: shiftZoneName })
      : shiftStatus.reason === "starts_soon"
        ? t("ui.riderView.startsInValue1MinValue2", { value1: minutesToShift, value2: shiftZoneName })
        : null;
  // Hint for the top Start button, which is only for high-demand free delivery.
  const shiftStartHint = shiftStatus.canStartHighDemand
    ? t("ui.riderView.highDemandIsOnStartBeginsFree")
    : t(shiftWindow ? "rider.start.fromItsCard" : "rider.start.bookFirst", {
        start: t("rider.startShift"),
        schedule: t("rider.schedule"),
      });

  // A linked phone sleeps off shift. Its first recorded signal is enough.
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
    if (startingRef.current || (!previewMode && updateFirst())) return;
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
      const phone = await fetchCompanionStatus();
      if (phone?.linked && (phone.lastSeenAt || phone.versionCode)) return go();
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
      setDeviceLinkError(t("ui.riderView.noConnection"));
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
                      {t("ui.riderView.copy")}
                    </button>
                    {deviceCopy && (
                      <p role="status" className={`text-xs font-semibold ${deviceCopy === "copied" ? "text-green-800" : "text-red-700"}`}>
                        {deviceCopy === "copied"
                          ? t("ui.riderView.copied")
                          : t("ui.riderView.couldNotCopyLongPressTheText")}
                      </p>
                    )}
                    <p className="text-sm font-semibold">
                      {t("ui.riderView.code")}: <span className="font-mono">{deviceLink.token.slice(-6)}</span>{" "}
                      <span className="text-xs font-normal">
                        {t("ui.riderView.theAppMustShowTheSame")}
                      </span>
                    </p>
                    <p className="text-xs">
                      {t("ui.riderView.pasteItInTheOmniDropRiderApp")}
                    </p>
                    {isNativeApp() && <NativeGpsLink />}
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
                      {t("ui.riderView.close")}
                    </button>
                    )}
                  </div>
    );
  };
  // F6.1: onboarding step; the modal closes only after the app's first signal (lastSeenAt).
  // One guide at a time: first what the alarm needs (AlertSetup).
  const alertSetup = useAlertSetup();
  const onboardingStep = riderOnboardingStep({
    eligible: needsCompanion && !alertSetup.updating && !alertSetup.guide && (alertSetup.later || !alertSetup.incomplete),
    status: companion,
    dismissed: onboardingLater,
    installConfirmed: installConfirmed || isNativeApp(),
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
  // Android Back on the guide is its "Not now": it closes it, and stays in OmniDrop.
  const { open: openScreen, close: closeScreen } = nav;
  const guideListed = nav.screens.includes("setup");
  const guideWasListed = useRef(false);
  useEffect(() => {
    if (onboardingOpen) openScreen("setup");
    else closeScreen("setup");
  }, [onboardingOpen, openScreen, closeScreen]);
  useEffect(() => {
    if (guideWasListed.current && !guideListed && onboardingOpen) skipOnboarding();
    guideWasListed.current = guideListed;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guideListed]);
  function skipOnboarding() {
    if (onboardingStep === "done") return setOnboardingClosed(true);
    setOnboardingLater(true);
    writeSessionFlag(ONBOARDING_LATER_KEY, true);
  }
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
  const dayName = (dayOfWeek: number) => weekdayName(dayOfWeek, t);
  const dayInitials = weekdayInitials(locale);
  const bandName = (band: string) => t(`shift.bands.${band}`);
  const demandLabel = (demand: "high" | "medium" | "low") =>
    demand === "high"
      ? t("ui.riderView.highDemand")
      : demand === "low"
        ? t("ui.riderView.lowDemand")
        : t("ui.riderView.mediumDemand");

  const formatContactTime = (at: number) =>
    new Date(at).toLocaleTimeString(formatLocale(locale), {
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
        text: t("rider.contact.failed"),
      });
      return false;
    }
    const time = formatContactTime(Date.now());
    setContactNotice({
      orderId: order.id,
      text:
        channel === "message"
          ? t("ui.riderView.messageSentAndRecordedAtValue1", { value1: time })
          : t("ui.riderView.callAttemptRecordedAtValue1", { value1: time }),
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
      recordContact(order, "call", "rider.contact.simulatedCall");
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
          {t("ui.riderView.contactTheCustomer")}
        </p>
        <OrderChatThread
          order={order}
          viewer="rider"
          onSent={() =>
            setContactNotice({
              orderId: order.id,
              text: t("ui.riderView.messageSentAndRecordedAtValue1", { value1: formatContactTime(Date.now()) }),
            })
          }
          beforeInput={
            <div
              className="flex flex-wrap gap-1.5"
              role="group"
              aria-label={t("ui.riderView.quickMessages")}
            >
              {RIDER_QUICK_MESSAGES.map((message) => (
                <button
                  key={message}
                  type="button"
                  onClick={() => sendQuickMessage(order, message)}
                  className="rounded-full border border-pi-violet-100 bg-pi-violet-50 px-3 py-1.5 text-start text-xs font-medium text-pi-violet-900 hover:bg-pi-violet-100 dark:border-pi-violet-900 dark:bg-pi-violet-900 dark:text-pi-violet-100"
                >
                  {t(message)}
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
            ? t("ui.riderView.callCustomer")
            : t("ui.riderView.callDemo")}
        </Button>
        {whatsAppUrl && (
          <a
            href={whatsAppUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => recordContact(order, "message", "rider.contact.whatsApp")}
            className="flex min-h-9 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            💬 {t("ui.riderView.notifyOnWhatsApp")}
          </a>
        )}
        {!canCall && (
          <p className="text-xs text-muted-foreground">
            {t("ui.riderView.thisOrderHasNoPhoneNumberUse")}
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
                {t(attempt.note ?? "ui.riderView.call")}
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
        aria-label={t("ui.riderView.day")}
      >
        {options.map((day) => (
          <button
            key={String(day)}
            type="button"
            aria-pressed={value === day}
            aria-label={day === "all" ? t("ui.riderView.everyDay") : dayName(day as number)}
            onClick={() => onChange(day)}
            className={`rounded-xl py-2 font-bold ${
              day === "all" ? "text-xs" : "text-xs uppercase"
            } ${
              value === day
                ? "bg-pi-violet-700 text-white"
                : "bg-white text-pi-violet-900 ring-1 ring-pi-violet-100 dark:bg-pi-violet-900 dark:text-pi-violet-100 dark:ring-pi-violet-900"
            }`}
          >
            {day === "all" ? t("ui.riderView.all") : dayInitials[day as number]}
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
      <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label={t("ui.riderView.zone")}>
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
            {zone === "all" ? t("ui.riderView.all2") : getRiderZoneName(zone)}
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
          {t("ui.riderView.demoTools")}
          <ChevronDown className="size-3.5" aria-hidden="true" />
        </summary>
        <div className="flex flex-col gap-2 border-t border-dashed border-pi-violet-700/30 px-3 py-2 dark:border-pi-violet-700">
          {canSimulateShift && (
            <button
              type="button"
              onClick={runShiftSimulation}
              className="text-left font-semibold text-pi-violet-700 underline underline-offset-2 dark:text-pi-violet-100"
            >
              {t("ui.riderView.simulateShiftStartDemo")}
            </button>
          )}
          {isOnline && activeShiftEndsAt !== null && (
            <button
              type="button"
              onClick={runShiftEndSimulation}
              className="text-left font-semibold text-pi-violet-700 underline underline-offset-2 dark:text-pi-violet-100"
            >
              {t("ui.riderView.simulateShiftEndDemo")}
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
            {t("ui.riderView.simulateRainHighDemand")}
          </button>
          <label className="flex items-center justify-between gap-3">
            <span>{t("ui.riderView.highDemandDemo")}</span>
            <input
              type="checkbox"
              checked={highDemand}
              onChange={(event) => setHighDemand(event.target.checked)}
              className="size-4 accent-primary"
            />
          </label>
          {swapOffers.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {t("ui.riderView.offerAShiftForSwapToSimulate")}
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
                      ? t("ui.riderView.anotherRiderTookYourShiftYouAre")
                      : t(result.message ?? "ui.riderView.couldNotSimulateTheSwap");
                    setActionNotice(message);
                    setScheduleNotice(message);
                  }}
                  className="text-left font-semibold text-pi-violet-700 underline underline-offset-2 dark:text-pi-violet-100"
                >
                  {t("ui.riderView.simulateAnotherRiderTakingTheSwapDemo")}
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
      { id: "available" as const, label: t("ui.riderView.available") },
      { id: "mine" as const, label: t("ui.riderView.myShifts") },
      { id: "history" as const, label: t("ui.riderView.history") },
    ];

    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3">
        <div
          role="tablist"
          aria-label={t("ui.riderView.shifts")}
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
                {t("ui.riderView.value1DemoSlotsBasedOnExpectedDemand", { value1: dayName(scheduleDay) })}
              </p>
              {daySlots.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-pi-violet-100 p-4 text-center text-sm text-muted-foreground">
                  {t("ui.riderView.noShiftsOfferedForThisFilter")}
                </p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {daySlots.map((slot) => {
                    const mine = slot.bookingId !== null;
                    const bandTaken = !mine && hasBandBooking(bookings, slot.dayOfWeek, slot.band);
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
                            {bandName(slot.band)} · {t("ui.riderView.zone")} {getRiderZoneName(slot.zone)}
                          </p>
                          <p className="mt-1 text-xs">
                            <span
                              className={`font-semibold ${
                                full ? "text-muted-foreground" : "text-pi-violet-700 dark:text-pi-violet-100"
                              }`}
                            >
                              {full
                                ? t("ui.riderView.full")
                                : t("shift.spots", { count: slot.availableSlots })}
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
                            ? t("ui.riderView.booked")
                            : bandTaken
                              ? t("ui.riderView.bandTaken")
                              : t("ui.riderView.book")}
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
                {t("ui.riderView.youHaveNoShiftsBookedForThis")}
              </p>
            ) : myBookings.length === 0 ? (
              <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-pi-violet-100 px-4 py-8 text-center dark:border-pi-violet-900">
                <CalendarDays className="size-10 text-pi-violet-600" aria-hidden="true" />
                <p className="text-sm font-semibold">
                  {t("ui.riderView.noConnectionShiftsBooked")}
                </p>
                <Button
                  type="button"
                  onClick={() => setScheduleTab("available")}
                  className="rounded-xl bg-pi-violet-700 text-white hover:bg-pi-violet-700"
                >
                  {t("ui.riderView.bookAShiftNow")}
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
                            {bandName(booking.band)} · {band.durationHours} h · {t("ui.riderView.zone")}{" "}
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
                            ? t("ui.riderView.inSwap")
                            : t("ui.riderView.confirmed")}
                        </span>
                      </div>
                      {booking.offeredForSwap ? (
                        <>
                          <p className="text-xs text-muted-foreground">
                            {t("ui.riderView.itStaysYourShiftUntilAnotherRider")}
                          </p>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleSwap(booking.id, "cancel")}
                            className="rounded-xl border-pi-violet-700/30 text-pi-violet-700 hover:bg-pi-violet-100"
                          >
                            {t("ui.riderView.cancelSwapILlDoIt")}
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
                          {t("ui.riderView.swapShift")}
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
                    label: t("ui.riderView.connectionShifts"),
                    value: String(history.scheduledCount),
                  },
                  {
                    label: t("ui.riderView.timeCompleted"),
                    value: formatDurationShort(history.completedMs),
                  },
                  {
                    label: t("ui.riderView.noShows"),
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
                      <bdi>{item.value}</bdi>
                    </span>
                  </article>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                {t("ui.riderView.weekOf")}{" "}
                {new Date(history.weekStart).toLocaleDateString(
                  formatLocale(locale),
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
                          formatLocale(locale),
                          { day: "2-digit", month: "2-digit" },
                        )}
                      </span>
                    </span>
                    <span className="flex items-center gap-3 tabular-nums text-muted-foreground">
                      <span>
                        {day.scheduledCount} {t("ui.riderView.shifts2")}
                      </span>
                      <bdi>{formatDurationShort(day.completedMs)}</bdi>
                      <span className={day.noShowCount > 0 ? "font-bold text-destructive" : ""}>
                        {day.noShowCount} {t("ui.riderView.ns")}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">
                {t("ui.riderView.nsNoShowABookedShiftThat")}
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
            <h3 className="font-bold">$OMNI · {t("ui.riderView.riderWallet")}</h3>
            <p className="mt-1 whitespace-nowrap text-xl font-black tabular-nums sm:text-2xl">
              {riderOmniBalance} $OMNI
            </p>
          </div>
          {selectedRider.kycVerified && (
            <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2 py-1 text-xs font-semibold text-primary">
              <BadgeCheck className="size-3.5" aria-hidden="true" />
              {t("ui.riderView.kycVerifiedRider")}
            </span>
          )}
        </div>
        <p className="text-xs text-muted-foreground">{t("legal.privacy.text43")}</p>
        <Button
          type="button"
          variant="outline"
          disabled={riderOmniBalance < 25}
          onClick={redeemRiderPriorityPass}
          className="h-auto min-h-11 whitespace-normal py-2.5"
        >
          <Zap className="size-4" aria-hidden="true" />
          {t("ui.riderView.25OMNIOrderPriorityPass")}
        </Button>
        {omniRedeemMessage && (
          <p role="status" className="text-xs text-muted-foreground">
            {omniRedeemMessage}
          </p>
        )}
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
              {t("ui.riderView.noCashOnTheStreetEverythingIs")}
            </p>
            {renderOmniWallet()}
            <article className="rounded-2xl bg-pi-violet-700 p-4 text-white">
              <p className="text-sm text-white/80">{t("rider.balance")}</p>
              <p className="mt-1 text-3xl font-bold tabular-nums">
                π {formatPi(earnedBalancePi)}
              </p>
            </article>
            {deliveries.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-border p-4 text-sm text-muted-foreground">
                {t("rider.noCompletedDeliveries")}
              </p>
            ) : (
              deliveries.map((order) => {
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
                          {new Date(order.deliveredAt ?? order.createdAt).toLocaleDateString(
                            formatLocale(locale),
                            { year: "numeric", month: "short", day: "numeric" },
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
            <OlderOrders history={history} totals />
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
                {DEMO_RIDERS.filter((rider, index) => index < DEMO_RIDER_PROFILES || rider.id === selectedRiderId).map((rider) => (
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
                ? t("ui.riderView.alertSoundOn")
                : t("ui.riderView.alertSoundOff")}
            </button>
            {isNativeApp() && <NativeGpsLink />}
            {!previewMode && isTestnetEnv() && (
              <div className="flex flex-col gap-2">
                <p className="text-sm font-bold">
                  📱 {ANDROID_APPS.rider.name}
                </p>
                {gpsMissing && !isNativeApp() && (
                  <a href="omnidrop-rider://shift/start"
                    className="flex min-h-11 items-center justify-center rounded-lg border border-pi-violet-700 px-3 text-sm font-semibold text-pi-violet-700">
                    {t("rider.phone.activate")}
                  </a>
                )}
                {companion?.schemaUpdateRequired && (
                  <p role="alert" className="text-xs font-semibold text-red-700">
                    {t("ui.riderView.omnidropDatabaseUpdateMissingTellTheAdministrator")}
                  </p>
                )}
                {companion?.linked ? (
                  // Bloque 7E-1: the link is permanent; its status on top.
                  <>
                    {!shiftRunning && companion.lastSeenAt ? (
                      <p role="status" className="text-sm font-semibold">
                        {t("rider.phone.idle")}
                      </p>
                    ) : companion.online ? (
                      <p role="status" className="text-sm font-semibold">
                        {t("ui.riderView.appActive")}
                        {companion.lastSeenAt
                          ? ` · ${t("ui.riderView.lastSignal")}: ${new Date(companion.lastSeenAt).toLocaleTimeString(formatLocale(locale), { hour: "2-digit", minute: "2-digit" })}`
                          : ""}
                      </p>
                    ) : companion.appAlive ? (
                      // Bloque 2a: the app answers but has sent no recent GPS (indoors, still, no signal).
                      <p role="status" className="text-sm font-semibold">
                        {t("ui.riderView.appActiveNoRecentGPSSignal")}
                      </p>
                    ) : (
                      <p role="alert" className="rounded-lg border-2 border-amber-700 bg-amber-50 px-3 py-2 text-sm font-bold text-amber-950">
                        {t("ui.riderView.openTheOmniDropRiderAppOnYour")}
                      </p>
                    )}
                    {/* Always reachable, with or without a signal. R1: reactivate first (inline confirmation), download far below it. */}
                    {confirmReactivate ? (
                      <div className="flex flex-col gap-2 rounded-lg border-2 border-pi-violet-700 p-3">
                        <p className="text-sm font-semibold">
                          {t("ui.riderView.youGetANewCredentialToPaste")}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmReactivate(false);
                            void linkPhone();
                          }}
                          className="min-h-11 rounded-lg bg-pi-violet-700 px-3 py-2 text-sm font-semibold text-white"
                        >
                          {t("ui.riderView.yesGenerateANewCredential")}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmReactivate(false)}
                          className="min-h-11 rounded-lg border border-pi-violet-700 bg-white px-3 py-2 text-sm font-semibold text-pi-violet-900"
                        >
                          {t("ui.riderView.cancel")}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmReactivate(true)}
                        className="min-h-11 rounded-lg border border-pi-violet-700 bg-white px-3 py-2 text-sm font-semibold text-pi-violet-900"
                      >
                        {t("ui.riderView.deletedTheAppReactivate")}
                      </button>
                    )}
                    {apkButton()}
                  </>
                ) : (
                  <>
                    {apkButton()}
                    <p className="text-xs">
                      {t("ui.riderView.oneTimeSetupPasteTheCredentialIn")}
                    </p>
                    <button
                      type="button"
                      onClick={() => void linkPhone()}
                      className="rounded-lg border border-pi-violet-700 bg-pi-violet-700 px-3 py-2 text-sm font-semibold text-white"
                    >
                      {t("ui.riderView.2LinkThisPhone")}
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
              onClick={() => openStatusSheet("group")}
              className="flex items-center justify-between gap-3 rounded-2xl border border-pi-violet-700/30 bg-pi-violet-700/5 p-4 text-left focus-visible:outline-2 focus-visible:outline-primary"
            >
              <span>
                <span className="block text-sm font-bold text-pi-violet-700">
                  {t("ui.riderView.weeklyGroupAndScore")}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {t("ui.riderView.groupValue1WhenYouBookAndAccount", { value1: getRiderGroupSummary(selectedRiderId, clockNow).group })}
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
                <span>{t("ui.riderView.acceptanceRate")}</span>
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
          order={mapOrder}
          approximate={mapOrder?.address === "rider.hidden.address"}
          // No floating banner or manual GPS button: GPS follows the shift.
          showOverlay={false}
          simulatedRiderLocation={
            !riderHasLiveGps && previewMode && selectedRouteOrder
              ? getDemoRiderPosition(selectedRouteOrder)
              : riderLocation
          }
          riderStale={riderStale}
        />

        {reportsShift && shiftSync === "failed" && (
          <button type="button" onClick={() => setRetryShift((value) => value + 1)}
            className="absolute inset-x-4 top-28 z-[1250] min-h-11 rounded-xl bg-red-900 p-2 text-sm font-bold text-white">
            {t("rider.phone.shiftNotSent")}
          </button>
        )}
        {reportsShift && shiftRunning && !gpsReady && shiftSync !== "failed" && connectingGps && (
          <p role="status" className="pointer-events-none absolute inset-x-0 top-16 z-[1200] mx-auto w-fit rounded-full bg-card/95 px-3 py-1 text-xs font-semibold shadow-sm">
            {t("rider.phone.connecting")}
          </p>
        )}

        <header className="absolute inset-x-3 top-3 z-[1250] flex items-center justify-between gap-3">
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={t("rider.menu")}
            onClick={() => nav.open("menu")}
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
              ? `⏸️ ${t("ui.riderView.paused")} · ${pauseCountdown}`
              : isOnline
                ? t("rider.statusOn")
                : t("ui.riderView.offShift")}
            <ChevronRight className="size-3.5" aria-hidden="true" />
          </button>

          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={t("rider.helpLabel")}
            onClick={() => {
              setActionNotice(null);
              nav.open("help");
            }}
            className="size-11 rounded-full border-border/70 bg-card/95 shadow-lg backdrop-blur"
          >
            <Headphones className="size-5" aria-hidden="true" />
          </Button>
        </header>

        <div
          ref={panelRef}
          // 18 px: the credit of OpenStreetMap stays readable under it. Its top does not move (58% and 8 px, PANEL_COVER of rider-map.tsx), or it would cover the pins.
          className={`absolute inset-x-2 bottom-[18px] z-[1200] max-h-[calc(58%-10px)] overflow-y-auto overscroll-contain scroll-smooth rounded-3xl border shadow-2xl backdrop-blur-md ${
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
                {t("ui.riderView.tapTheScreenOnceToTurnOn")}
              </p>
            )}
            {!previewMode && <NotListeningNotice />}
            {shiftEndNotice && shiftEndNotice !== actionNotice && (
              <p role="status" className="rounded-xl border border-pi-gold-400 bg-pi-gold-100 p-3 text-xs font-semibold text-pi-violet-900">
                {shiftEndNotice}
              </p>
            )}
            {rainSurge && (
              <p role="status" className="rounded-xl border border-sky-700 bg-sky-900 px-3 py-2 text-sm font-semibold text-white">
                {t("ui.riderView.highDemandRainInCentroZone25")}
                <span className="mt-0.5 block text-[11px] font-normal text-white/85">
                  {t("ui.riderView.demoInformationalNoticePayoutUnchanged")}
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
                    {t("ui.riderView.youAreValue1KmOutsideTheValue2", { value1: outsideZoneKm.toFixed(1), value2: ACTIVE_CITY.name })}
                  </p>
                )}
                {companionGate === "checking" && (
                  <p role="status" className="rounded-xl border border-pi-violet-900 bg-pi-violet-900 px-3 py-2 text-sm font-semibold text-white">
                    {t("ui.riderView.lookingForTheOmniDropRiderApp")}
                  </p>
                )}
                {companionGate === "missing" && (
                  <div role="alert" className="flex flex-col gap-2 rounded-xl border-2 border-red-900 bg-red-900 p-3 text-white">
                    <p className="text-sm font-bold">
                      {companion?.linked
                        ? t("ui.riderView.openTheOmniDropRiderAppOnYour2")
                        : t("ui.riderView.weDidNotDetectTheOmniDropRider")}
                    </p>
                    {apkButton()}
                    <button
                      type="button"
                      onClick={() => void startWithCompanion(companionKind)}
                      disabled={isStarting}
                      className="rounded-lg border border-white px-3 py-2 text-sm font-bold text-white disabled:opacity-50"
                    >
                      {t("ui.riderView.retry")}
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
                    {t("ui.riderView.1HourToYourShift")}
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
                        {t("ui.riderView.youReReadyToStartTheShift")}
                      </p>
                    ) : (
                      <p className="text-xs font-semibold uppercase tracking-wide text-pi-violet-700/80 dark:text-pi-violet-100">
                        {t("rider.nextShiftTitle")}
                      </p>
                    )}
                    <p className="mt-1 text-sm font-bold">{shiftWindowLabel}</p>
                    <p className="flex items-center gap-1 text-sm text-muted-foreground">
                      <MapPin className="size-3.5" aria-hidden="true" />
                      {t("ui.riderView.zone")} {shiftZoneName}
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
                      {t("ui.riderView.startThisShift")}
                    </Button>
                    {!shiftReady && (
                      <p className="mt-1 text-center text-xs text-pi-violet-900/70 dark:text-pi-violet-100/70">
                        {t("ui.riderView.opens30MinBeforeTheStartTime")}
                      </p>
                    )}
                  </article>
                )}

                {renderDemoTools()}
              </section>
            )}

            {pausePending && (
              <p role="status" className="rounded-xl bg-secondary p-3 text-sm">
                {t("rider.pause.afterDeliveries")}
              </p>
            )}
            {isPaused && (
              <p role="status" className="rounded-xl border border-pi-gold-400/60 bg-pi-gold-100 p-3 text-xs text-pi-violet-700">
                {pauseReason && (
                  <span className="block font-bold">
                    {t(pauseReason)}
                  </span>
                )}
                {t("ui.riderView.pausedValue1YouGetNoNewOrders", { value1: pauseCountdown })}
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
                              ? t("ui.riderView.expressErrand")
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
                    statusLabel={t(
                      order.pickedUp
                        ? "rider.mapDeliveryStage"
                        : order.status === "preparing"
                          ? "ui.riderView.beingPrepared"
                          : "rider.mapPickupStage",
                    )}
                    action={
                      order.status === "preparing"
                        ? undefined
                        : order.pickedUp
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
                      {order.status === "preparing" ? (
                        <p className="mt-3 rounded-xl bg-secondary/60 p-3 text-xs font-semibold">
                          {t("rider.offer.pinWhenReady")}
                        </p>
                      ) : !order.pickedUp ? (
                        <div className="mt-3 flex flex-col gap-2 rounded-xl bg-secondary/60 p-3">
                          {/* GPS says it by itself near the store; the button covers a weak signal. */}
                          {isRiderAtStore(order) ? (
                            <p role="status" className="flex items-center gap-1.5 text-xs font-semibold text-pi-violet-700">
                              <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                              {t("admin.orderEvents.rider_at_store")}
                            </p>
                          ) : (
                            <Button
                              type="button"
                              variant="outline"
                              onClick={() => reportRiderAtStore(order.id)}
                              className="h-auto min-h-11 w-full whitespace-normal"
                            >
                              <MapPin className="size-4" aria-hidden="true" />
                              {t("rider.atPickup")}
                            </Button>
                          )}
                          <label className="flex flex-col gap-1 text-xs font-semibold">
                            {t("ui.riderView.pickupPIN4Digits")}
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
                              {t("ui.riderView.autofillPINDemo")}
                            </Button>
                          )}
                        </div>
                      ) : (
                        <>
                        {renderContactPanel(order)}
                        {(order.deliveryPin || deliveryPinRequired(order.id)) && (
                        <div className="mt-3 flex flex-col gap-2 rounded-xl bg-secondary/60 p-3">
                          <label className="flex flex-col gap-1 text-xs font-semibold">
                            {t("ui.riderView.customerDeliveryPIN4Digits")}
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
                            {t("ui.riderView.askTheCustomerForTheCodeWhen")}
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
                              {t("ui.riderView.autofillPINDemo")}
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

            {/* Available orders only while on shift and not paused: the ready ones, then those the store is preparing. */}
            {isDelivering && (
              <section aria-labelledby="rider-ready rider-preparing" className="flex flex-col gap-2">
                {previewOrder && available.length > 1 && (
                  <select
                    aria-label={t("rider.selectRoute")}
                    value={previewOrder.id}
                    onChange={(event) => setPreviewOrderId(event.target.value)}
                    className="min-h-11 w-full rounded-md border border-input bg-background px-2 text-sm"
                  >
                    {available.map((order) => (
                      <option key={order.id} value={order.id}>
                        {order.id} · {order.isCourier ? t("ui.riderView.expressErrand") : getStore(order.storeId)?.name}
                      </option>
                    ))}
                  </select>
                )}
                {activeRiders.length === 0 && (
                  <p role="status" className="rounded-xl bg-secondary px-3 py-2 text-xs">
                    {t("rider.pausedRiders")}
                  </p>
                )}
                {offerGroups.map(({ status, title, offers }) => (
                  <Fragment key={status}>
                    <h2
                      id={`rider-${status}`}
                      className="text-xs font-bold uppercase tracking-wide text-muted-foreground"
                    >
                      {title} ({offers.length})
                    </h2>
                    {offers.map((order) => (
                      <RiderTaskCard
                        key={order.id}
                        order={order}
                        config={config}
                        bonusPi={performance.level.bonusPi}
                        t={t}
                        statusLabel={title}
                        estimateVehicle={riderProfiles[selectedRiderId]?.vehicle ?? "bike"}
                        storeKm={storeKmOf(order)}
                        action={
                          shiftPhase === "open"
                            ? {
                                label: t("ui.riderView.accept"),
                                Icon: Bike,
                                onClick: () => acceptAvailableOrder(order),
                                disabled: !isActorActive(selectedRiderId),
                              }
                            : undefined
                        }
                        secondaryAction={
                          shiftPhase === "open"
                            ? {
                                label: t("ui.riderView.reject"),
                                Icon: X,
                                onClick: () => rejectAvailableOrder(order),
                                disabled: !isActorActive(selectedRiderId),
                                note: t("rider.offer.rejecting", { percent: acceptancePercent }),
                              }
                            : undefined
                        }
                      />
                    ))}
                  </Fragment>
                ))}
                {available.length === 0 && (
                  <p className="rounded-xl border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                    {t("rider.noReadyDesc")}
                  </p>
                )}
              </section>
            )}


            {(storageError || riderMetricsError) && (
              <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-xs text-destructive">
                {t("rider.errorStorage")}
              </p>
            )}
          </div>
        </div>
      </section>

      <Sheet open={menuOpen} onOpenChange={closeSheets}>
        <SheetContent
          // Rendimiento opens centered in the mobile column instead of the
          // left edge of a desktop screen.
          side={menuPage === "performance" ? "bottom" : "left"}
          closeLabel={t("rider.close")}
          className={
            menuPage === "performance"
              ? "mx-auto h-[90dvh] w-full max-w-md gap-0 overflow-y-auto rounded-t-3xl p-0 pb-[var(--omni-bottom-safe)]"
              : `w-[88vw] max-w-sm gap-0 overflow-y-auto p-0 pb-[var(--omni-bottom-safe)] ${menuPage === "home" ? "[&>button]:text-white" : ""}`
          }
        >
          {menuPage === "home" ? (
            <>
              <SheetHeader
                className="border-b-0 p-5 pr-14 text-left text-white"
                style={{ backgroundColor: "#154036" }}
              >
                <SheetTitle className="text-2xl font-bold text-white">
                  {t("ui.riderView.hiPioneer")} 👋
                </SheetTitle>
                <SheetDescription className="text-white/80">
                  <bdi>@{user?.username ?? "demo"}</bdi> · {selectedRider?.name ?? t("rider.demoName")}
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
                  {RIDER_MENU_CARDS.map(({ id, icon: Icon, labelKey }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => openMenuEntry(id)}
                      className="relative flex aspect-square flex-col items-start justify-between rounded-2xl border border-border bg-card p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-primary"
                    >
                      <Icon className="size-6 text-pi-violet-700" aria-hidden="true" />
                      <span className="max-w-full text-sm font-semibold hyphens-auto [hyphenate-limit-chars:11] [overflow-wrap:anywhere]">
                        {t(labelKey)}
                      </span>
                      {id === "messages" && (
                        <span
                          className="absolute end-3 top-3 min-w-6 rounded-full px-1.5 py-0.5 text-center text-xs font-bold"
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
                    {RIDER_MENU_LINKS.map(({ id, icon: Icon, labelKey }) => (
                      <li key={id}>
                        <button
                          type="button"
                          onClick={() => openMenuEntry(id)}
                          className="flex w-full items-center gap-3 py-4 text-left text-sm font-medium focus-visible:outline-2 focus-visible:outline-primary"
                        >
                          <Icon className="size-5 text-pi-violet-700" aria-hidden="true" />
                          <span className="flex-1">
                            {t(labelKey)}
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
                {!isOnline && (
                  <Button type="button" className="min-h-11 w-full" onClick={() => {
                    if (needsCompanion) void startWithCompanion(shiftReady ? "scheduled" : "high_demand");
                    else beginShift();
                    nav.closeAll();
                  }}>
                    <Zap className="size-4" aria-hidden="true" />
                    {t("rider.startShift")}
                  </Button>
                )}
              </div>
            </>
          ) : (
            <>
              <SheetHeader className="border-b border-border p-4 pr-14 text-left">
                <OmniBackButton />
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
              <OmniBackButton variant="floating" />
            </>
          )}
        </SheetContent>
      </Sheet>

      <Sheet
        open={scheduleOpen}
        onOpenChange={(open) => {
          if (open) return;
          nav.closeAll();
          setScheduleNotice(null);
        }}
      >
        <SheetContent
          side="bottom"
          closeLabel={t("rider.close")}
          // Same centered phone width as the Rider app, also on desktop.
          className="mx-auto flex h-[88dvh] w-full max-w-md flex-col gap-3 rounded-t-3xl border-pi-violet-100 bg-white p-4 pb-[calc(1rem+var(--omni-bottom-safe))] dark:border-pi-violet-900 dark:bg-background"
        >
          <SheetHeader className="p-0 pr-8 text-left">
            <OmniBackButton />
            <SheetTitle className="text-pi-violet-900 dark:text-pi-violet-100">
              {t("ui.riderView.connectionShifts")}
            </SheetTitle>
            <SheetDescription>
              {t("ui.riderView.bookBandsByDayAndZoneEach")}
            </SheetDescription>
          </SheetHeader>
          {renderScheduleBody()}
        </SheetContent>
      </Sheet>

      <RiderHelpSheet
        open={helpCenterOpen}
        onOpenChange={closeSheets}
        riderId={selectedRiderId}
        activeOrder={selectedRouteOrder}
        isPaused={isPaused}
        storeWait={{
          arrived: Boolean(storeWaitForSelectedOrder && storeWait.arrivedAt !== null),
          remainingLabel: `${Math.floor(storeWaitRemainingMs / 60_000)}:${String(
            Math.ceil((storeWaitRemainingMs % 60_000) / 1000) % 60,
          ).padStart(2, "0")}`,
          canRelease: canReassignForStoreDelay,
        }}
        soundOn={alertSound.enabled}
        demoMode={previewMode}
        onConfirmArrival={confirmArrivalAtStore}
        onSimulateWait={simulateFourMinuteWait}
        onReleaseStoreDelay={releaseFromHelpCenter}
        onOpenReassignment={() => {
          setIncidentReported(false);
          setHelpReason("own_problem");
          setHelpSelection(null);
          nav.open("incident");
        }}
        onNotice={setActionNotice}
      />

      <RiderHubSheet
        open={hubOpen}
        onOpenChange={closeSheets}
        view={hubView}
        riderId={selectedRiderId}
        deliveredOrders={deliveries}
        history={history}
        username={user?.username ?? "demo"}
      />

      <RiderStatusSheet
        open={statusMenuOpen}
        onOpenChange={closeSheets}
        view={statusView}
        onViewChange={(view) =>
          view === "group" ? nav.open("status/group") : nav.close("status/group")
        }
        riderId={selectedRiderId}
        riderName={selectedRider?.name ?? t("rider.demoName")}
        username={user?.username ?? "demo"}
        isPaused={isPaused}
        pauseCountdown={pauseCountdown}
        hasActiveOrders={myDeliveries.length > 0}
        pausePending={pausePending}
        canPauseUntilEnd={activeBooking !== null && !shiftExpired}
        onPause={requestPause}
        onResume={requestResume}
        onEndShift={requestEndShift}
        onOpenSchedule={() => openSchedule("available")}
      />

      <Sheet open={helpOpen} onOpenChange={closeSheets}>
        <SheetContent
          side="bottom"
          closeLabel={t("rider.close")}
          className="max-h-[90dvh] overflow-y-auto rounded-t-3xl p-4 pb-[calc(1rem+var(--omni-bottom-safe))]"
        >
          <SheetHeader className="p-0 pr-8 text-left">
            <OmniBackButton />
            <SheetTitle>{t("rider.incidentTitle")}</SheetTitle>
            <SheetDescription>{t("rider.incidentDescription")}</SheetDescription>
          </SheetHeader>
          <div className="flex flex-col gap-2">
            {selectedRouteOrder && myDeliveries.length > 1 ? (
              <label className="flex flex-col gap-1 text-sm font-semibold">
                {t("ui.riderView.orderThisHelpAppliesTo")}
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
                        ? t("ui.riderView.pickedUp")
                        : t("ui.riderView.toPickUp")}
                    </option>
                  ))}
                </select>
              </label>
            ) : selectedRouteOrder ? (
              <p className="text-sm font-semibold">
                {t("orders.orderLabel").replace("{id}", selectedRouteOrder.id)}
              </p>
            ) : null}
            {!helpSelected ? (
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
                            nav.open("incident/detail");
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
                        ? t("ui.riderView.arrivalRecordedMinimumWait4Minutes")
                        : riderHasLiveGps
                          ? t("ui.riderView.getWithin150MOfTheStore")
                          : t("ui.riderView.enableGPSAndArriveAtTheStore")}
                    </p>
                    {previewMode &&
                      !riderHasLiveGps &&
                      storeWait.arrivedAt === null && (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={confirmArrivalAtStore}
                        >
                          {t("ui.riderView.confirmArrivalAtStoreDemo")}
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
                              {t("ui.riderView.simulate4MinuteWaitDemo")}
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
                            {t("ui.riderView.theOrderWillBeReleasedAndUp", { value1: RIDER_ISSUE_OMNI_PENALTY, value2: RIDER_ISSUE_POINT_PENALTY })}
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
                {helpSelected &&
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
                                {t("rider.contact.recorded", {
                                  count: contactAttempts.length,
                                  time: formatContactTime(lastAttempt.at),
                                  channel: t(lastAttempt.channel === "call" ? "ui.riderView.call" : "ui.riderView.message"),
                                })}
                              </p>
                            ) : (
                              <p
                                role="alert"
                                className="rounded-xl border border-pi-gold-400 bg-pi-gold-100 p-3 text-xs font-semibold text-pi-gold-700"
                              >
                                {t("ui.riderView.noContactAttemptsRecordedBeforeReportingAn")}
                              </p>
                            )
                          ) : (
                            <p className="text-xs text-muted-foreground">
                              {t("ui.riderView.thePriorContactRequirementAppliesAfterPickup")}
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
      {/* NAV-2: Android Back on the map during a shift or delivery. */}
      <Dialog
        open={nav.exitPrompt}
        onOpenChange={(open) => {
          if (!open) nav.stay();
        }}
      >
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{t("nav.exitTitle")}</DialogTitle>
            <DialogDescription>
              {t(deliveriesLeft > 0 ? "nav.exitDelivery" : "nav.exitShift")}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Button type="button" onClick={() => nav.stay()}>
              {t("nav.exitStay")}
            </Button>
            <Button type="button" variant="outline" onClick={() => nav.leave()}>
              {t("nav.exitLeave")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      {/* F6.1: onboarding on the main screen: install the app, then link this phone once. */}
      <Dialog open={onboardingOpen} onOpenChange={() => undefined}>
        <DialogContent
          showCloseButton={false}
          onInteractOutside={(event) => event.preventDefault()}
          onEscapeKeyDown={(event) => event.preventDefault()}
          className="max-h-[90vh] overflow-y-auto"
        >
          <DialogHeader>
            <DialogTitle>{t("ui.riderView.setUpYourWorkGPS")}</DialogTitle>
            <DialogDescription>
              {t("ui.riderView.toTakeOrdersYouNeedTheOmniDrop")}
            </DialogDescription>
          </DialogHeader>
          <ol className="grid grid-cols-2 gap-2 text-center text-xs font-semibold">
            <li
              aria-current={onboardingStep === "install" ? "step" : undefined}
              className={`rounded-lg px-2 py-1 ${onboardingStep === "install" ? "bg-pi-violet-700 text-white" : "bg-pi-violet-100 text-pi-violet-900"}`}
            >
              {t("ui.riderView.1Install")}
            </li>
            <li
              aria-current={onboardingStep === "link" || onboardingStep === "waiting" ? "step" : undefined}
              className={`rounded-lg px-2 py-1 ${onboardingStep === "link" || onboardingStep === "waiting" ? "bg-pi-violet-700 text-white" : "bg-pi-violet-100 text-pi-violet-900"}`}
            >
              {t("ui.riderView.2Link")}
            </li>
          </ol>
          {onboardingStep === "install" && (
            <div className="flex flex-col gap-3">
              {downloadStep === "confirm" ? (
                <div className="flex flex-col gap-2 rounded-lg border-2 border-pi-violet-700 p-3">
                  <p className="text-sm font-semibold">
                    {t("ui.riderView.downloadOmniDropRiderNowTapOnceAnd")}
                  </p>
                  {apkButton(true)}
                  <button
                    type="button"
                    onClick={() => setDownloadStep("idle")}
                    className="min-h-11 rounded-lg border border-pi-violet-700 bg-white px-3 py-2 text-sm font-semibold text-pi-violet-900"
                  >
                    {t("ui.riderView.cancel")}
                  </button>
                </div>
              ) : downloadStep === "started" ? (
                <div className="flex flex-col gap-1">
                  <p role="status" className="rounded-lg bg-green-50 px-3 py-2 text-sm font-semibold text-green-900">
                    {t("nativeApp.installTapOpen")}
                  </p>
                  <button
                    type="button"
                    onClick={() => setDownloadStep("confirm")}
                    className="min-h-11 text-xs font-semibold text-pi-violet-900 underline"
                  >
                    {t("ui.riderView.didNotDownloadTryAgain")}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setDownloadStep("confirm")}
                  className="min-h-11 rounded-lg bg-pi-violet-700 px-3 py-2 text-sm font-semibold text-white"
                >
                  ⬇️ {t("ui.riderView.downloadOmniDropRiderAPK")}
                </button>
              )}
              <ul className="list-disc space-y-1 pl-5 text-xs">
                <li>
                  {t("nativeApp.installAllow")}
                </li>
                <li>
                  {t("ui.riderView.openOmniDropRiderAndAcceptThe4")}
                </li>
                <li>
                  {t("ui.riderView.xiaomiHyperOSAlsoTurnOnAutostartFor")}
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
                {t("ui.riderView.iDownloadedAndInstalledTheAppOn")}
              </label>
            </div>
          )}
          {onboardingStep === "link" && (
            <div className="flex flex-col gap-2">
              <p className="text-sm">
                {t("ui.riderView.generateYourCredentialCopyItAndPaste")}
              </p>
              <button
                type="button"
                onClick={() => void linkPhone()}
                className="min-h-11 rounded-lg bg-pi-violet-700 px-3 py-2 text-sm font-semibold text-white"
              >
                {t("ui.riderView.generateMyCredential")}
              </button>
              {!isNativeApp() && <button
                type="button"
                onClick={() => {
                  setInstallConfirmed(false);
                  writeSessionFlag(INSTALL_CONFIRMED_KEY, false);
                }}
                className="min-h-11 text-xs font-semibold text-pi-violet-900 underline"
              >
                {t("ui.riderView.backToStep1")}
              </button>}
            </div>
          )}
          {onboardingStep === "waiting" && (
            <div className="flex flex-col gap-2">
              {credentialBox(true)}
              <p role="status" className="rounded-lg bg-pi-violet-100 px-3 py-2 text-sm font-semibold text-pi-violet-900">
                {t("ui.riderView.waitingForTheAppToConfirmPaste")}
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
              {t("ui.riderView.doneYourPhoneIsLinked")}
            </p>
          ) : (
            <button
              type="button"
              onClick={skipOnboarding}
              className="min-h-11 text-xs text-muted-foreground underline"
            >
              {t("ui.riderView.notNow")}
            </button>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
