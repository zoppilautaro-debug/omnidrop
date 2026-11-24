"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import {
  Bike,
  Bell,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Clock3,
  CreditCard,
  ArrowLeft,
  Headphones,
  MapPin,
  Menu,
  MessageSquare,
  Settings,
  ShieldAlert,
  Store,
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
import { DEMO_RIDERS, formatPi, getStore, type Order } from "@/lib/omnidrop/data";
import {
  useRiderOperations,
  DEFAULT_RIDER_PROFILE,
  type IncidentType,
  type RiderVehicle,
  type ScheduledShift,
} from "@/contexts/rider-operations-context";
import {
  usePlatformConfig,
  type PlatformConfig,
} from "@/contexts/platform-config-context";
import { calculateOrderFinancials } from "@/lib/omnidrop/financials";
import { useTranslation } from "@/lib/i18n";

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

const SCHEDULE_DAYS = [
  { dayKey: "monday", dayOfWeek: 1 },
  { dayKey: "tuesday", dayOfWeek: 2 },
  { dayKey: "wednesday", dayOfWeek: 3 },
  { dayKey: "thursday", dayOfWeek: 4 },
  { dayKey: "friday", dayOfWeek: 5 },
  { dayKey: "saturday", dayOfWeek: 6 },
  { dayKey: "sunday", dayOfWeek: 0 },
] as const;

const PERFORMANCE_LEVELS = [
  { key: "bronze", minPoints: 0, bonusPi: 0 },
  { key: "silver", minPoints: 50, bonusPi: 0.05 },
  { key: "gold", minPoints: 150, bonusPi: 0.1 },
  { key: "platinum", minPoints: 300, bonusPi: 0.2 },
] as const;

type RiderMenuPage =
  | "home"
  | "messages"
  | "hours"
  | "balance"
  | "payments"
  | "profile"
  | "performance"
  | "settings";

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

const INCIDENT_OPTIONS: {
  type: IncidentType;
  labelKey: string;
  Icon: LucideIcon;
}[] = [
  { type: "cancellation", labelKey: "rider.incidentCancellation", Icon: X },
  { type: "store_problem", labelKey: "rider.incidentStoreProblem", Icon: Store },
  { type: "safety", labelKey: "rider.incidentSafety", Icon: ShieldAlert },
];

function getPerformance(orders: Order[]) {
  const completedDeliveries = orders.filter(
    (order) => order.status === "delivered" && order.claimed,
  );
  const punctualDeliveries = completedDeliveries.filter(
    (order) =>
      typeof order.claimedAt === "number" &&
      typeof order.deliveredAt === "number" &&
      order.deliveredAt >= order.claimedAt &&
      order.deliveredAt - order.claimedAt <= 45 * 60 * 1000,
  ).length;
  const points = completedDeliveries.length * 5 + punctualDeliveries * 10;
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

function getNextShift(shifts: ScheduledShift[], now: number) {
  if (shifts.length === 0) return null;
  const current = new Date(now);

  for (let offset = 0; offset <= 7; offset += 1) {
    const dayOfWeek = (current.getDay() + offset) % 7;
    const shift = shifts.find((item) => item.dayOfWeek === dayOfWeek);
    if (!shift) continue;

    const startsAt = new Date(now);
    startsAt.setDate(current.getDate() + offset);
    const [hour, minute] = shift.startTime.split(":").map(Number);
    startsAt.setHours(hour, minute, 0, 0);
    if (startsAt.getTime() > now) return { shift, startsAt };
  }

  return null;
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

function RiderTaskCard({
  order,
  config,
  bonusPi,
  t,
  statusLabel,
  action,
}: {
  order: Order;
  config: PlatformConfig;
  bonusPi: number;
  t: (key: string) => string;
  statusLabel: string;
  action?: {
    label: string;
    Icon: LucideIcon;
    onClick: () => void;
    disabled?: boolean;
    variant?: "default" | "outline";
  };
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
          <h4 className="truncate text-sm font-bold">{store?.name ?? t("orders.storeFallback")}</h4>
          <p className="text-xs text-muted-foreground">
            {t("orders.orderLabel").replace("{id}", order.id)}
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-secondary px-2.5 py-1 text-[11px] font-semibold">
          {statusLabel}
        </span>
      </header>

      <p className="mt-2 flex items-center gap-1.5 truncate text-xs text-muted-foreground">
        <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
        {order.pickedUp ? order.address : store?.address}
      </p>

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

      {action && (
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
      )}
    </article>
  );
}

export function RiderView() {
  const { orders, claimOrder, confirmPickup, markDelivered } = useOmnidrop();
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
    startShift,
    endShift,
    saveWeeklySchedule,
    reportIncident,
    updateRiderProfile,
    signIndependentAgreement,
    updatePreferences,
  } = useRiderOperations();
  const { language, setLanguage, t } = useTranslation();

  const [selectedRouteOrderId, setSelectedRouteOrderId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPage, setMenuPage] = useState<RiderMenuPage>("home");
  const [helpOpen, setHelpOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [incidentReported, setIncidentReported] = useState(false);
  const [scheduleDraft, setScheduleDraft] = useState<ScheduledShift[]>([]);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [selectedRiderId, setSelectedRiderId] = useState(DEMO_RIDERS[0].id);
  const activeRiders = DEMO_RIDERS.filter((rider) => isActorActive(rider.id));
  const riderProfile =
    riderProfiles[selectedRiderId] ?? DEFAULT_RIDER_PROFILE;
  const selectedRider =
    DEMO_RIDERS.find((rider) => rider.id === selectedRiderId) ?? DEMO_RIDERS[0];

  const myDeliveries = orders.filter((order) => order.status === "ready" && order.claimed);
  const available = orders.filter((order) => order.status === "ready" && !order.claimed);
  const completedOrders = orders.filter(
    (order) => order.status === "delivered" && order.claimed,
  );
  const completed = completedOrders.slice(0, 6);
  const selectedRouteOrder =
    myDeliveries.find((order) => order.id === selectedRouteOrderId) ??
    myDeliveries[0] ??
    null;
  const performance = useMemo(() => getPerformance(orders), [orders]);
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
  const claimedOrderCount = orders.filter((order) => order.claimed).length;
  const completionPercent =
    claimedOrderCount > 0
      ? Math.round((completedOrders.length / claimedOrderCount) * 100)
      : 0;
  const nextShift = useMemo(
    () => getNextShift(weeklySchedule, clockNow),
    [weeklySchedule, clockNow],
  );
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
            : getStore(order.storeId)?.address ?? "",
        });
      }
      if (isOnline && activeRiders.length > 0) {
        for (const order of available) {
          items.push({
            id: `ready-${order.id}`,
            title: t("rider.noticeReadyOrder").replace("{id}", order.id),
            detail: getStore(order.storeId)?.name ?? "",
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

    if (storageError) {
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
    isOnline,
    myDeliveries,
    nextShift,
    preferences.inAppOrderUpdates,
    preferences.shiftReminders,
    storageError,
    t,
  ]);

  useEffect(() => {
    const intervalId = window.setInterval(() => setClockNow(Date.now()), 30_000);
    return () => window.clearInterval(intervalId);
  }, []);

  useEffect(() => {
    if (scheduleOpen) setScheduleDraft(weeklySchedule);
  }, [scheduleOpen, weeklySchedule]);

  useEffect(() => {
    if (menuOpen && menuPage === "hours") setScheduleDraft(weeklySchedule);
  }, [menuOpen, menuPage, weeklySchedule]);

  function updateScheduleDay(dayOfWeek: number, enabled: boolean) {
    setScheduleDraft((current) => {
      const withoutDay = current.filter((shift) => shift.dayOfWeek !== dayOfWeek);
      if (!enabled) return withoutDay;
      return [
        ...withoutDay,
        { dayOfWeek, startTime: "09:00", durationHours: 3 as const },
      ].sort((a, b) => a.dayOfWeek - b.dayOfWeek);
    });
  }

  function updateScheduleShift(
    dayOfWeek: number,
    patch: Partial<Pick<ScheduledShift, "startTime" | "durationHours">>,
  ) {
    setScheduleDraft((current) =>
      current.map((shift) =>
        shift.dayOfWeek === dayOfWeek ? { ...shift, ...patch } : shift,
      ),
    );
  }

  function beginShift() {
    setClockNow(Date.now());
    startShift();
  }

  function finishDelivery(order: Order) {
    markDelivered(order.id, performance.level.bonusPi);
    setClockNow(Date.now());
  }

  const upcomingShiftMessage = nextShift
    ? Math.ceil((nextShift.startsAt.getTime() - clockNow) / 60_000) <= 30
      ? t("rider.nextShiftIn").replace(
          "{minutes}",
          String(Math.max(0, Math.ceil((nextShift.startsAt.getTime() - clockNow) / 60_000))),
        )
      : t("rider.nextShiftAt")
          .replace(
            "{day}",
            t(`rider.weekdays.${WEEKDAYS[nextShift.shift.dayOfWeek]}`),
          )
          .replace("{time}", nextShift.shift.startTime)
          .replace("{hours}", String(nextShift.shift.durationHours))
    : t("rider.noShiftScheduled");

  function renderScheduleFields() {
    return (
      <div className="flex flex-col divide-y divide-border">
        {SCHEDULE_DAYS.map(({ dayKey, dayOfWeek }) => {
          const shift = scheduleDraft.find(
            (item) => item.dayOfWeek === dayOfWeek,
          );
          return (
            <div key={dayKey} className="py-3">
              <label className="flex items-center gap-2 text-sm font-semibold">
                <input
                  type="checkbox"
                  checked={Boolean(shift)}
                  onChange={(event) =>
                    updateScheduleDay(dayOfWeek, event.target.checked)
                  }
                  className="size-4 accent-primary"
                />
                {t(`rider.weekdays.${dayKey}`)}
              </label>
              {shift && (
                <div className="mt-2 grid grid-cols-2 gap-3 pl-6">
                  <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                    {t("rider.startTime")}
                    <input
                      type="time"
                      value={shift.startTime}
                      onChange={(event) =>
                        updateScheduleShift(dayOfWeek, {
                          startTime: event.target.value,
                        })
                      }
                      className="rounded-lg border border-input bg-background px-2 py-2 text-sm text-foreground"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                    {t("rider.duration")}
                    <select
                      value={shift.durationHours}
                      onChange={(event) =>
                        updateScheduleShift(dayOfWeek, {
                          durationHours: event.target.value === "4" ? 4 : 3,
                        })
                      }
                      className="rounded-lg border border-input bg-background px-2 py-2 text-sm text-foreground"
                    >
                      <option value={3}>3 {t("rider.hours")}</option>
                      <option value={4}>4 {t("rider.hours")}</option>
                    </select>
                  </label>
                </div>
              )}
            </div>
          );
        })}
      </div>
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
            <section className="rounded-2xl border border-border bg-card px-4">
              <h3 className="pt-4 text-sm font-semibold">
                {t("rider.scheduleTitle")}
              </h3>
              <p className="mt-1 text-xs text-muted-foreground">
                {t("rider.scheduleDescription")}
              </p>
              {renderScheduleFields()}
            </section>
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setScheduleDraft(weeklySchedule);
                  setMenuPage("home");
                }}
              >
                {t("rider.cancel")}
              </Button>
              <Button
                type="button"
                onClick={() => saveWeeklySchedule(scheduleDraft)}
              >
                {t("rider.saveSchedule")}
              </Button>
            </div>
          </div>
        );
      case "balance":
        return (
          <div className="flex flex-col gap-3">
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
        <RiderMap order={selectedRouteOrder} />

        <header className="absolute inset-x-3 top-3 z-[1200] flex items-center justify-between gap-3">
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

          <div
            role="status"
            aria-live="polite"
            className="rounded-full border border-border/70 bg-card/95 px-4 py-2 text-sm font-semibold shadow-lg backdrop-blur"
          >
            {t(isOnline ? "rider.statusOn" : "rider.statusOff")}
          </div>

          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={t("rider.help")}
            onClick={() => {
              setIncidentReported(false);
              setHelpOpen(true);
            }}
            className="size-11 rounded-full border-border/70 bg-card/95 shadow-lg backdrop-blur"
          >
            <Headphones className="size-5" aria-hidden="true" />
          </Button>
        </header>

        <div className="absolute inset-x-2 bottom-2 z-[1200] max-h-[58%] overflow-y-auto rounded-3xl border border-border/70 bg-card/95 shadow-2xl backdrop-blur-md">
          <div className="flex flex-col gap-3 p-3">
            {!isOnline && (
              <section className="rounded-2xl bg-secondary/80 p-4">
                <h2 className="text-sm font-bold">{t("rider.nextShiftTitle")}</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {upcomingShiftMessage}
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <Button type="button" onClick={beginShift} className="h-12">
                    <Zap className="size-4" aria-hidden="true" />
                    {t("rider.startShift")}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setScheduleOpen(true)}
                    className="h-12"
                  >
                    <CalendarDays className="size-4" aria-hidden="true" />
                    {t("rider.schedule")}
                  </Button>
                </div>
              </section>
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
                            {order.id} · {getStore(order.storeId)?.name}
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
                        : "rider.mapPickupStage",
                    )}
                    action={
                      order.pickedUp
                        ? {
                            label: t("rider.deliver"),
                            Icon: CheckCircle2,
                            onClick: () => finishDelivery(order),
                          }
                        : {
                            label: t("rider.confirmPickup"),
                            Icon: CheckCircle2,
                            onClick: () => confirmPickup(order.id),
                          }
                    }
                  />
                ))}
              </section>
            )}

            {isOnline && (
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
                      statusLabel={t("rider.readySection")}
                      action={{
                        label: t("rider.claim"),
                        Icon: Bike,
                        onClick: () => claimOrder(order.id),
                        disabled: activeRiders.length === 0,
                        variant: "outline",
                      }}
                    />
                  ))
                )}
              </section>
            )}

            {completed.length > 0 && (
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
                      statusLabel={t("status.delivered")}
                    />
                  ))}
                </div>
              </details>
            )}

            {storageError && (
              <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-xs text-destructive">
                {t("rider.errorStorage")}
              </p>
            )}
          </div>
        </div>
      </section>

      <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent
          side="left"
          closeLabel={t("rider.close")}
          className="w-[88vw] max-w-sm gap-0 overflow-y-auto p-0"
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
                {storageError && (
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
                      endShift();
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
                {storageError && (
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
          if (!open) setScheduleDraft(weeklySchedule);
        }}
      >
        <SheetContent
          side="bottom"
          closeLabel={t("rider.close")}
          className="max-h-[85dvh] rounded-t-3xl p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
        >
          <SheetHeader className="p-0 pr-8 text-left">
            <SheetTitle>{t("rider.scheduleTitle")}</SheetTitle>
            <SheetDescription>{t("rider.scheduleDescription")}</SheetDescription>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto">{renderScheduleFields()}</div>
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setScheduleOpen(false)}
            >
              {t("rider.cancel")}
            </Button>
            <Button
              type="button"
              onClick={() => {
                saveWeeklySchedule(scheduleDraft);
                setScheduleOpen(false);
              }}
            >
              {t("rider.saveSchedule")}
            </Button>
          </div>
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
            {INCIDENT_OPTIONS.map(({ type, labelKey, Icon }) => (
              <Button
                key={type}
                type="button"
                variant="outline"
                className="h-12 justify-start"
                onClick={() => {
                  reportIncident(
                    type,
                    selectedRouteOrder?.id ?? available[0]?.id,
                  );
                  setIncidentReported(true);
                }}
              >
                <Icon className="size-4" aria-hidden="true" />
                {t(labelKey)}
              </Button>
            ))}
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
