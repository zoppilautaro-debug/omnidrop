"use client";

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
  type PauseMinutes,
  type RiderGroup,
} from "@/contexts/rider-operations-context";
import { SHIFT_BANDS, getRiderZoneName } from "@/lib/omnidrop/data";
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

function formatShiftRange(startTime: string, durationHours: number): string {
  const [hour, minute] = startTime.split(":").map(Number);
  const end = (hour + durationHours) % 24;
  return `${startTime} – ${String(end).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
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
  onPause: (minutes: PauseMinutes) => void;
  onResume: () => void;
  onEndShift: () => void;
  onOpenSchedule: () => void;
}) {
  const {
    isOnline,
    connectedSince,
    activeBooking,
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
      title: tx("Pausa automática por rechazos", "Automatic pause for rejections"),
      detail: review.note,
    })),
    ...releases.map((item) => ({
      id: `release-${item.orderId}-${item.releasedAt}`,
      at: item.releasedAt,
      title: tx(`Pedido ${item.orderId} liberado`, `Order ${item.orderId} released`),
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

  const booking = activeBooking
    ? bookings.find((item) => item.id === activeBooking.bookingId)
    : undefined;
  const band = booking ? SHIFT_BANDS.find((item) => item.id === booking.band) : undefined;
  const autoPaused = isPaused && pauseReason === AUTO_PAUSE_REASON;
  const statusLabel = isPaused
    ? tx("En pausa", "Paused")
    : isOnline
      ? tx("Repartiendo", "Delivering")
      : tx("Sin turno", "Off shift");

  const historyItems = [
    ...(metric?.events ?? []).map((event) => ({
      id: event.id,
      at: event.createdAt,
      text: {
        accepted: tx(`Aceptó ${event.orderId}`, `Accepted ${event.orderId}`),
        rejected: tx(`Rechazó ${event.orderId}`, `Rejected ${event.orderId}`),
        penalty: tx(`Penalidad en ${event.orderId}`, `Penalty on ${event.orderId}`),
        ticket: tx(`Ticket de ayuda en ${event.orderId}`, `Help ticket on ${event.orderId}`),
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
              <dt className="text-xs text-muted-foreground">{tx("Ingreso", "Joined")}</dt>
              <dd className="text-xs font-semibold">
                {joinedAt !== null ? formatDate(joinedAt) : tx("Demo", "Demo")}
              </dd>
            </div>
            <div className="rounded-xl bg-secondary/60 p-2">
              <dt className="text-xs text-muted-foreground">{tx("Grupo", "Group")}</dt>
              <dd>
                <button
                  type="button"
                  onClick={() => onViewChange("group")}
                  aria-label={tx(`Grupo ${summary.group}: ver detalle`, `Group ${summary.group}: see details`)}
                  className="inline-flex items-center gap-0.5 rounded text-xs font-bold text-pi-violet-700 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-primary"
                >
                  {summary.group}
                  <ChevronRight className="size-3" aria-hidden="true" />
                </button>
              </dd>
            </div>
            <div className="rounded-xl bg-secondary/60 p-2">
              <dt className="text-xs text-muted-foreground">{tx("Aceptación", "Acceptance")}</dt>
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
              {tx(
                "Verás información de tu turno y opciones de pausa cuando te encuentres repartiendo.",
                "You will see your shift details and pause options while you are delivering.",
              )}
            </p>
            <Button
              type="button"
              onClick={onOpenSchedule}
              className="w-full rounded-xl bg-pi-violet-700 text-white hover:bg-pi-violet-700"
            >
              <CalendarDays className="size-4" aria-hidden="true" />
              {tx("Agendar horarios", "Book shifts")}
            </Button>
          </section>
        ) : (
          <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
            <h3 className="text-sm font-bold">{tx("Turno activo", "Active shift")}</h3>
            <dl className="flex flex-col gap-1.5 text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-1.5 text-muted-foreground">
                  <MapPin className="size-3.5" aria-hidden="true" />
                  {tx("Zona", "Zone")}
                </dt>
                <dd className="font-medium">
                  {booking
                    ? getRiderZoneName(booking.zone)
                    : tx("Reparto libre (alta demanda)", "Free delivery (high demand)")}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-1.5 text-muted-foreground">
                  <CalendarDays className="size-3.5" aria-hidden="true" />
                  {tx("Horario", "Hours")}
                </dt>
                <dd className="font-medium tabular-nums">
                  {band ? formatShiftRange(band.startTime, band.durationHours) : "—"}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="flex items-center gap-1.5 text-muted-foreground">
                  <Clock3 className="size-3.5" aria-hidden="true" />
                  {tx("Conectado", "Connected")}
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
                  ? tx(
                      `Pausa automática por 3 rechazos seguidos · ${pauseCountdown}. Quedó registrado en tu cuenta.`,
                      `Automatic pause after 3 rejections in a row · ${pauseCountdown}. It was recorded on your account.`,
                    )
                  : tx(`En pausa · ${pauseCountdown}`, `Paused · ${pauseCountdown}`)}
              </p>
            )}

            {isPaused ? (
              <Button type="button" variant="outline" onClick={onResume} className="rounded-xl">
                <Play className="size-4" aria-hidden="true" />
                {tx("Reanudar", "Resume")} ({pauseCountdown})
              </Button>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {([10, 20, 30] as const).map((minutes) => (
                  <Button
                    key={minutes}
                    type="button"
                    variant="outline"
                    onClick={() => onPause(minutes)}
                    className="rounded-xl"
                  >
                    <Pause className="size-4 text-pi-violet-700" aria-hidden="true" />
                    {minutes} min
                  </Button>
                ))}
              </div>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={onEndShift}
              className="rounded-xl border-destructive/40 text-destructive hover:bg-destructive/10"
            >
              <X className="size-4" aria-hidden="true" />
              {tx("Finalizar turno", "End shift")}
            </Button>
            {hasActiveOrders && (
              <p className="text-xs text-muted-foreground">
                {tx(
                  "Con un pedido activo no se puede finalizar el turno.",
                  "You cannot end your shift with an active order.",
                )}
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
        title: tx("Horas especiales", "Special hours"),
        value: `${summary.specialHours} h`,
        detail: tx(
          "Noches (20 a 24 h) y fines de semana: hay más demanda y mejor tarifa o bono. Suman hasta +10 puntos.",
          "Nights (8 pm to midnight) and weekends: higher demand and better fee or bonus. Up to +10 points.",
        ),
      },
      {
        title: tx("Horas reales vs. planeadas", "Actual vs. planned hours"),
        value:
          summary.compliancePercent === null ? "—" : `${summary.compliancePercent}%`,
        detail:
          summary.compliancePercent === null
            ? tx("Todavía no terminó ningún turno agendado.", "No booked shift has ended yet.")
            : tx(
                `${summary.workedHours} de ${summary.plannedHours} h agendadas. Pesa 40%.`,
                `${summary.workedHours} of ${summary.plannedHours} booked hours. Weighs 40%.`,
              ),
      },
      {
        title: tx("Aceptación de pedidos", "Order acceptance"),
        value: summary.acceptanceRate === null ? "—" : `${summary.acceptanceRate}%`,
        detail: tx(
          `${summary.decisions} pedidos aceptados o rechazados. Pesa 60%.`,
          `${summary.decisions} orders accepted or rejected. Weighs 60%.`,
        ),
      },
    ];

    return (
      <div className="flex flex-col gap-4 p-4">
        <div role="tablist" className="grid grid-cols-2 gap-1 rounded-xl bg-secondary p-1">
          {(
            [
              ["current", tx("Grupo actual", "Current group")],
              ["history", tx("Historial", "History")],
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
                {tx("Tu grupo esta semana", "Your group this week")}
              </p>
              <p className="text-4xl font-black">
                {tx("Grupo", "Group")} {summary.group}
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
                {tx("Próxima apertura:", "Next opening:")} {formatDateTime(summary.nextBookingOpensAt)}
                {" · "}
                {summary.score === null
                  ? tx("Sin historial (arrancás en Grupo 4)", "No history (you start in Group 4)")
                  : tx(`Puntaje ${summary.score}/100`, `Score ${summary.score}/100`)}
              </p>
            </section>

            <details className="rounded-2xl border border-border bg-card">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 p-4 text-sm font-semibold text-pi-violet-700">
                {tx("¿Cómo funciona el sistema de grupos?", "How does the group system work?")}
                <ChevronDown className="size-4" aria-hidden="true" />
              </summary>
              <div className="flex flex-col gap-2 border-t border-border p-4 text-xs text-muted-foreground">
                <p>
                  {tx(
                    "Cada semana tu grupo (1 es el mejor) se calcula con tu aceptación, tus horas reales contra las agendadas y tus horas especiales. Cada pausa automática resta puntos. Los grupos mejores reservan antes los turnos de la semana siguiente.",
                    "Each week your group (1 is best) is calculated from acceptance, actual vs. booked hours and special hours. Each automatic pause takes points off. Better groups book next week's shifts first.",
                  )}
                </p>
                <table className="w-full text-left text-foreground">
                  <thead>
                    <tr className="text-muted-foreground">
                      <th className="py-1 font-semibold">{tx("Grupo", "Group")}</th>
                      <th className="py-1 font-semibold">{tx("Reserva desde", "Booking opens")}</th>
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
                              {tx("Grupo", "Group")} {group}
                              {mine && ` · ${tx("vos", "you")}`}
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
                {tx("Puntajes de la semana (últimos 7 días)", "This week's scores (last 7 days)")}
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
                {tx(
                  "Cálculo local de la demo. El turno de la demo es compartido por los riders de prueba.",
                  "Local demo calculation. The demo shift is shared by the test riders.",
                )}
              </p>
            </section>
          </>
        ) : (
          <section className="flex flex-col gap-2">
            {historyItems.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                {tx("Todavía no hay actividad registrada.", "No recorded activity yet.")}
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
              {tx("Revisiones de cuenta", "Account reviews")} ({accountReviews.length})
            </span>
            <ChevronDown className="size-4" aria-hidden="true" />
          </summary>
          <div className="border-t border-border p-4">
            {accountReviews.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {tx("Sin revisiones recientes.", "No recent reviews.")}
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
        closeLabel={tx("Cerrar", "Close")}
        className="mx-auto h-[90dvh] w-full max-w-md gap-0 overflow-y-auto rounded-t-3xl p-0"
      >
        <SheetHeader className="border-b border-border p-4 pr-14 text-left">
          {view === "group" && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => onViewChange("status")}
              className="w-fit justify-start px-0 text-pi-violet-700"
            >
              ← {tx("Estado", "Status")}
            </Button>
          )}
          <SheetTitle>
            {view === "status"
              ? tx("Estado y perfil operativo", "Status and operations profile")
              : tx("Grupo y puntuación semanal", "Weekly group and score")}
          </SheetTitle>
          <SheetDescription>
            {view === "status"
              ? tx("Tu turno, pausas y desempeño.", "Your shift, pauses and performance.")
              : tx("Cómo se calcula tu grupo y cuándo reservás.", "How your group is calculated and when you book.")}
          </SheetDescription>
        </SheetHeader>
        {view === "status" ? renderStatus() : renderGroup()}
      </SheetContent>
    </Sheet>
  );
}
