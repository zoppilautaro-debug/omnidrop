"use client";

import { useTranslation } from "@/lib/i18n";

import { useEffect, useState } from "react";
import {
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Clock3,
  MapPin,
  Pause,
  Play,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  AUTO_PAUSE_REASON,
  RIDER_GROUP_BOOKING_OPENINGS,
  useRiderOperations,
  type PauseChoice,
  type RiderGroup,
} from "@/contexts/rider-operations-context";
import { SHIFT_BANDS, formatShiftRange, getRiderZoneName } from "@/lib/omnidrop/data";
import { OmniBackButton } from "@/components/omnidrop/omni-back-button";
import { useOmnidrop } from "@/lib/omnidrop/store";

export type RiderStatusView = "status" | "group";

const WEEKDAY_NAMES = {
  es: ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"],
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
} as const;

function formatDuration(ms: number): string {
  const totalMinutes = Math.max(0, Math.floor(ms / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours} h ${minutes} min` : `${minutes} min`;
}

/**
 * Rider's operational status (opened from the top status pill) and the weekly
 * Group and score view. Centered in the mobile column. Pause and end-shift
 * controls only appear while a shift is active.
 */
export function RiderStatusSheet({
  open,
  onOpenChange,
  view,
  onViewChange,
  riderId,
  riderName,
  username,
  language,
  isPaused,
  pauseCountdown,
  hasActiveOrders,
  pausePending,
  canPauseUntilEnd,
  onPause,
  onResume,
  onEndShift,
  onOpenSchedule,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  view: RiderStatusView;
  onViewChange: (view: RiderStatusView) => void;
  riderId: string;
  riderName: string;
  username: string;
  language: "es" | "en";
  isPaused: boolean;
  pauseCountdown: string;
  hasActiveOrders: boolean;
  pausePending: boolean;
  canPauseUntilEnd: boolean;
  onPause: (minutes: PauseChoice) => void;
  onResume: () => void;
  onEndShift: () => void;
  onOpenSchedule: () => void;
}) {
  const { t } = useTranslation();
  const {
    isOnline,
    connectedSince,
    activeBooking,
    getShiftStatus,
    bookings,
    pauseReason,
    riderMetrics,
    riderProfiles,
    getRiderGroupSummary,
  } = useRiderOperations();
  const { orders } = useOmnidrop();
  const [now, setNow] = useState(() => Date.now());
  const [groupTab, setGroupTab] = useState<"current" | "history">("current");
  const es = language === "es";
  const tx = (spanish: string, english: string) => (es ? spanish : english);
  const weekdays = WEEKDAY_NAMES[language];

  useEffect(() => {
    if (!open) return;
    setNow(Date.now());
    const intervalId = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(intervalId);
  }, [open]);

  const metric = riderMetrics[riderId];
  const summary = getRiderGroupSummary(riderId, now);
  const releases = orders.flatMap((order) =>
    (order.previousRiderAssignments ?? [])
      .filter((record) => record.riderId === riderId)
      .map((record) => ({ orderId: order.id, ...record })),
  );
  const accountReviews = [
    ...(metric?.accountReviews ?? []).map((review) => ({
      id: review.id,
      at: review.createdAt,
      title: t("ui.riderStatusSheet.automaticPauseForRejections"),
      detail: review.note,
    })),
    ...releases.map((item) => ({
      id: `release-${item.orderId}-${item.releasedAt}`,
      at: item.releasedAt,
      title: t("ui.riderStatusSheet.orderValue1Released", { value1: item.orderId }),
      detail: item.reason,
    })),
  ].sort((a, b) => b.at - a.at);

  // No join date is stored yet: first recorded activity or signed agreement.
  const profile = riderProfiles[riderId];
  const firstActivity = [
    profile?.agreementAcceptedAt ?? null,
    ...(metric?.events ?? []).map((event) => event.createdAt),
    ...(metric?.accountReviews ?? []).map((review) => review.createdAt),
  ].filter((value): value is number => typeof value === "number");
  const joinedAt = firstActivity.length > 0 ? Math.min(...firstActivity) : null;
  const formatDate = (at: number) =>
    new Date(at).toLocaleDateString(es ? "es-AR" : "en-US", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  const formatDateTime = (at: number) =>
    new Date(at).toLocaleString(es ? "es-AR" : "en-US", {
      dateStyle: "short",
      timeStyle: "short",
    });

  const { window: current, shiftNow } = getShiftStatus(now);
  const currentId = current && current.startsAt <= shiftNow ? current.shift.bookingId : null;
  const booking = activeBooking
    ? bookings.find((item) => item.id === (currentId ?? activeBooking.bookingId))
    : undefined;
  const band = booking ? SHIFT_BANDS.find((item) => item.id === booking.band) : undefined;
  const autoPaused = isPaused && pauseReason === AUTO_PAUSE_REASON;
  const statusLabel = isPaused
    ? t("ui.riderStatusSheet.paused")
    : isOnline
      ? t("ui.riderStatusSheet.delivering")
      : t("ui.riderStatusSheet.offShift");

  const historyItems = [
    ...(metric?.events ?? []).map((event) => ({
      id: event.id,
      at: event.createdAt,
      text: {
        accepted: t("ui.riderStatusSheet.acceptedValue1", { value1: event.orderId }),
        rejected: t("ui.riderStatusSheet.rejectedValue1", { value1: event.orderId }),
        penalty: t("ui.riderStatusSheet.penaltyOnValue1", { value1: event.orderId }),
        ticket: t("ui.riderStatusSheet.helpTicketOnValue1", { value1: event.orderId }),
      }[event.kind],
    })),
    ...(metric?.accountReviews ?? []).map((review) => ({
      id: review.id,
      at: review.createdAt,
      text: review.note,
    })),
  ].sort((a, b) => b.at - a.at);

  function renderStatus() {
    return (
      <div className="flex flex-col gap-4 p-4">
        <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-lg font-bold">{riderName}</p>
              <p className="truncate text-xs text-muted-foreground">@{username}</p>
            </div>
            <span
              className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${
                isPaused
                  ? "bg-pi-gold-100 text-pi-gold-700"
                  : isOnline
                    ? "bg-pi-violet-700 text-white"
                    : "bg-secondary text-muted-foreground"
              }`}
            >
              {statusLabel}
            </span>
          </div>
          <dl className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-secondary/60 p-2">
              <dt className="text-xs text-muted-foreground">{t("ui.riderStatusSheet.joined")}</dt>
              <dd className="text-xs font-semibold">
                {joinedAt !== null ? formatDate(joinedAt) : tx("Demo", "Demo")}
              </dd>
            </div>
            <div className="rounded-xl bg-secondary/60 p-2">
              <dt className="text-xs text-muted-foreground">{t("ui.riderStatusSheet.group")}</dt>
              <dd>
                <button
                  type="button"
                  onClick={() => onViewChange("group")}
                  aria-label={t("ui.riderStatusSheet.groupValue1SeeDetails", { value1: summary.group })}
                  className="inline-flex items-center gap-0.5 rounded text-xs font-bold text-pi-violet-700 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-primary"
                >
                  {summary.group}
                  <ChevronRight className="size-3" aria-hidden="true" />
                </button>
              </dd>
            </div>
            <div className="rounded-xl bg-secondary/60 p-2">
              <dt className="text-xs text-muted-foreground">{t("ui.riderStatusSheet.acceptance")}</dt>
              <dd className="text-xs font-semibold">
                {summary.acceptanceRate === null ? "—" : `${summary.acceptanceRate}%`}
              </dd>
            </div>
          </dl>
        </section>

        {!isOnline ? (
          <section className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border p-5 text-center">
            <CalendarDays className="size-8 text-pi-violet-700" aria-hidden="true" />
            <p className="text-sm text-muted-foreground">
              {t("ui.riderStatusSheet.youWillSeeYourShiftDetailsAnd")}
            </p>
            <Button
              type="button"
              onClick={onOpenSchedule}
              className="w-full rounded-xl bg-pi-violet-700 text-white hover:bg-pi-violet-700"
            >
              <CalendarDays className="size-4" aria-hidden="true" />
              {t("ui.riderStatusSheet.bookShifts")}
            </Button>
          </section>
        ) : (
          <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
            <h3 className="text-sm font-bold">{t("ui.riderStatusSheet.activeShift")}</h3>
            <dl className="flex flex-col gap-1.5 text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-1.5 text-muted-foreground">
                  <MapPin className="size-3.5" aria-hidden="true" />
                  {t("ui.riderStatusSheet.zone")}
                </dt>
                <dd className="font-medium">
                  {booking
                    ? getRiderZoneName(booking.zone)
                    : t("ui.riderStatusSheet.freeDeliveryHighDemand")}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-1.5 text-muted-foreground">
                  <CalendarDays className="size-3.5" aria-hidden="true" />
                  {t("ui.riderStatusSheet.hours")}
                </dt>
                <dd className="font-medium tabular-nums">
                  {band ? formatShiftRange(band.startTime, band.durationHours) : "—"}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-1.5 text-muted-foreground">
                  <Clock3 className="size-3.5" aria-hidden="true" />
                  {t("ui.riderStatusSheet.connected")}
                </dt>
                <dd className="font-medium tabular-nums">
                  {connectedSince !== null ? formatDuration(now - connectedSince) : "—"}
                </dd>
              </div>
            </dl>

            {isPaused && (
              <p
                role="status"
                className={`rounded-xl border p-3 text-xs ${
                  autoPaused
                    ? "border-destructive/30 bg-destructive/10 text-destructive"
                    : "border-pi-gold-400/60 bg-pi-gold-100 text-pi-violet-700"
                }`}
              >
                {autoPaused
                  ? t("ui.riderStatusSheet.automaticPauseAfter3RejectionsInA", { value1: pauseCountdown })
                  : t("ui.riderStatusSheet.pausedValue1", { value1: pauseCountdown })}
              </p>
            )}

            {pausePending ? (
              <Button type="button" variant="outline" onClick={onResume} className="min-h-11 rounded-xl">
                {es ? "Cancelar pausa programada" : "Cancel scheduled break"}
              </Button>
            ) : isPaused ? (
              <Button type="button" variant="outline" onClick={onResume} className="min-h-11 rounded-xl">
                <Play className="size-4" aria-hidden="true" />
                {es ? "Reanudar turno" : language === "en" ? "Resume shift" : t("ui.riderStatusSheet.resume")} ({pauseCountdown})
              </Button>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {([10, 20, 30] as const).map((minutes) => (
                  <Button
                    key={minutes}
                    type="button"
                    variant="outline"
                    onClick={() => onPause(minutes)}
                    className="min-h-11 rounded-xl"
                  >
                    <Pause className="size-4 text-pi-violet-700" aria-hidden="true" />
                    {minutes} min
                  </Button>
                ))}
              </div>
            )}
            {hasActiveOrders && !isPaused && (
              <p role="status" className="text-xs text-muted-foreground">
                {es ? "La pausa comienza al terminar las entregas pendientes." : "Your break starts after your current deliveries."}
              </p>
            )}
            {!isPaused && !pausePending && canPauseUntilEnd && (
              <Button type="button" variant="outline" onClick={() => onPause("end")}
                className="h-auto min-h-11 whitespace-normal rounded-xl">
                <Pause className="size-4" aria-hidden="true" />
                {es ? "Pausar hasta el final del turno" : "Pause until shift ends"}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={hasActiveOrders}
              onClick={onEndShift}
              className="min-h-11 rounded-xl border-destructive/40 text-destructive hover:bg-destructive/10"
            >
              <X className="size-4" aria-hidden="true" />
              {t("ui.riderStatusSheet.endShift")}
            </Button>
            {hasActiveOrders && (
              <p className="text-xs text-muted-foreground">
                {t("ui.riderStatusSheet.youCannotEndYourShiftWithAn")}
              </p>
            )}
          </section>
        )}
      </div>
    );
  }

  function renderGroup() {
    const opening = RIDER_GROUP_BOOKING_OPENINGS[summary.group];
    const scores = [
      {
        title: t("ui.riderStatusSheet.specialHours"),
        value: `${summary.specialHours} h`,
        detail: t("ui.riderStatusSheet.nights8PmToMidnightAndWeekends"),
      },
      {
        title: t("ui.riderStatusSheet.actualVsPlannedHours"),
        value:
          summary.compliancePercent === null ? "—" : `${summary.compliancePercent}%`,
        detail:
          summary.compliancePercent === null
            ? t("ui.riderStatusSheet.noBookedShiftHasEndedYet")
            : t("ui.riderStatusSheet.value1OfValue2BookedHoursWeighs40", { value1: summary.workedHours, value2: summary.plannedHours }),
      },
      {
        title: t("ui.riderStatusSheet.orderAcceptance"),
        value: summary.acceptanceRate === null ? "—" : `${summary.acceptanceRate}%`,
        detail: t("ui.riderStatusSheet.value1OrdersAcceptedOrRejectedWeighs60", { value1: summary.decisions }),
      },
    ];

    return (
      <div className="flex flex-col gap-4 p-4">
        <div role="tablist" className="grid grid-cols-2 gap-1 rounded-xl bg-secondary p-1">
          {(
            [
              ["current", t("ui.riderStatusSheet.currentGroup")],
              ["history", t("ui.riderStatusSheet.history")],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={groupTab === id}
              onClick={() => setGroupTab(id)}
              className={`rounded-lg py-2 text-sm font-semibold ${
                groupTab === id ? "bg-card text-pi-violet-700 shadow-sm" : "text-muted-foreground"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {groupTab === "current" ? (
          <>
            <section className="flex flex-col gap-2 rounded-2xl bg-pi-violet-700 p-4 text-white">
              <p className="text-xs font-semibold uppercase tracking-wide text-white/70">
                {t("ui.riderStatusSheet.yourGroupThisWeek")}
              </p>
              <p className="text-4xl font-black">
                {t("ui.riderStatusSheet.group")} {summary.group}
                {summary.simulated && (
                  <span className="ml-2 align-middle text-xs font-semibold">(Demo)</span>
                )}
              </p>
              <p className="text-sm text-white/90">
                {tx(
                  `Desde el ${weekdays[opening.dayOfWeek].toLowerCase()} a las ${opening.time} podés reservar los turnos de la semana siguiente.`,
                  `From ${weekdays[opening.dayOfWeek]} at ${opening.time} you can book next week's shifts.`,
                )}
              </p>
              <p className="text-xs text-white/70">
                {t("ui.riderStatusSheet.nextOpening")} {formatDateTime(summary.nextBookingOpensAt)}
                {" · "}
                {summary.score === null
                  ? t("ui.riderStatusSheet.noHistoryYouStartInGroup4")
                  : t("ui.riderStatusSheet.scoreValue1100", { value1: summary.score })}
              </p>
            </section>

            <details className="rounded-2xl border border-border bg-card">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 p-4 text-sm font-semibold text-pi-violet-700">
                {t("ui.riderStatusSheet.howDoesTheGroupSystemWork")}
                <ChevronDown className="size-4" aria-hidden="true" />
              </summary>
              <div className="flex flex-col gap-2 border-t border-border p-4 text-xs text-muted-foreground">
                <p>
                  {t("ui.riderStatusSheet.eachWeekYourGroup1IsBest")}
                </p>
                <table className="w-full text-left text-foreground">
                  <thead>
                    <tr className="text-muted-foreground">
                      <th className="py-1 font-semibold">{t("ui.riderStatusSheet.group")}</th>
                      <th className="py-1 font-semibold">{t("ui.riderStatusSheet.bookingOpens")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(Object.keys(RIDER_GROUP_BOOKING_OPENINGS) as unknown as RiderGroup[]).map(
                      (group) => {
                        const item = RIDER_GROUP_BOOKING_OPENINGS[group];
                        const mine = Number(group) === summary.group;
                        return (
                          <tr
                            key={group}
                            className={`border-t border-border ${mine ? "font-bold text-pi-violet-700" : ""}`}
                          >
                            <td className="py-1">
                              {t("ui.riderStatusSheet.group")} {group}
                              {mine && ` · ${t("ui.riderStatusSheet.you")}`}
                            </td>
                            <td className="py-1">
                              {weekdays[item.dayOfWeek]} {item.time}
                            </td>
                          </tr>
                        );
                      },
                    )}
                  </tbody>
                </table>
              </div>
            </details>

            <section className="flex flex-col gap-2">
              <h3 className="text-sm font-bold">
                {t("ui.riderStatusSheet.thisWeekSScoresLast7Days")}
              </h3>
              {scores.map((score) => (
                <article key={score.title} className="rounded-2xl border border-border bg-card p-3">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-semibold">{score.title}</p>
                    <p className="text-lg font-bold tabular-nums text-pi-violet-700">{score.value}</p>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{score.detail}</p>
                </article>
              ))}
              <p className="text-xs text-muted-foreground">
                {t("ui.riderStatusSheet.localDemoCalculationTheDemoShiftIs")}
              </p>
            </section>
          </>
        ) : (
          <section className="flex flex-col gap-2">
            {historyItems.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                {t("ui.riderStatusSheet.noRecordedActivityYet")}
              </p>
            ) : (
              <ul className="flex flex-col divide-y divide-border rounded-2xl border border-border bg-card">
                {historyItems.map((item) => (
                  <li key={item.id} className="flex flex-col px-3 py-2">
                    <span className="text-sm">{item.text}</span>
                    <span className="text-xs text-muted-foreground">
                      {formatDateTime(item.at)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <details className="rounded-2xl border border-border bg-card">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 p-4 text-sm font-semibold">
            <span className="flex items-center gap-2">
              {accountReviews.length === 0 ? (
                <ShieldCheck className="size-4 text-pi-violet-700" aria-hidden="true" />
              ) : (
                <ShieldAlert className="size-4 text-destructive" aria-hidden="true" />
              )}
              {t("ui.riderStatusSheet.accountReviews")} ({accountReviews.length})
            </span>
            <ChevronDown className="size-4" aria-hidden="true" />
          </summary>
          <div className="border-t border-border p-4">
            {accountReviews.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {t("ui.riderStatusSheet.noRecentReviews")}
              </p>
            ) : (
              <ul className="flex flex-col gap-2 text-sm">
                {accountReviews.map((review) => (
                  <li key={review.id} className="flex flex-col">
                    <span className="font-medium">{review.title}</span>
                    <span className="text-xs text-muted-foreground">
                      {formatDateTime(review.at)} · {review.detail}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </details>
      </div>
    );
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        closeLabel={t("ui.riderStatusSheet.close")}
        className="mx-auto h-[90dvh] w-full max-w-md gap-0 overflow-y-auto rounded-t-3xl p-0 pb-[var(--omni-bottom-safe)]"
      >
        <SheetHeader className="border-b border-border p-4 pr-14 text-left">
          {/* NAV-2: back to the previous screen (Status, the menu...) */}
          <OmniBackButton />
          <SheetTitle>
            {view === "status"
              ? t("ui.riderStatusSheet.statusAndOperationsProfile")
              : t("ui.riderStatusSheet.weeklyGroupAndScore")}
          </SheetTitle>
          <SheetDescription>
            {view === "status"
              ? t("ui.riderStatusSheet.yourShiftPausesAndPerformance")
              : t("ui.riderStatusSheet.howYourGroupIsCalculatedAndWhen")}
          </SheetDescription>
        </SheetHeader>
        {view === "status" ? renderStatus() : renderGroup()}
        <OmniBackButton variant="floating" />
      </SheetContent>
    </Sheet>
  );
}
