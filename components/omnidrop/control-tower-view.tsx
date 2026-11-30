"use client";

import React, { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Activity,
  ArrowLeft,
  BadgePercent,
  Bike,
  Building2,
  CheckCircle2,
  Eye,
  CalendarDays,
  Check,
  CircleDollarSign,
  LifeBuoy,
  MessageSquare,
  Minus,
  Megaphone,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Scale,
  Search,
  ShieldCheck,
  Tag,
  UserPlus,
  Users,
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
import { OrderCard } from "@/components/omnidrop/order-card";
import { OrderSettlement } from "@/components/omnidrop/order-settlement";
import {
  DEMO_RIDERS,
  formatPi,
  getRiderZoneName,
  getStore,
  RIDER_ZONES,
  RIDER_ZONE_CENTERS,
  SHIFT_BANDS,
  SHIFT_WEEK_DAYS,
  STORES,
  type Coordinates,
  type Order,
  type RiderZoneId,
} from "@/lib/omnidrop/data";
import { useOmnidrop } from "@/lib/omnidrop/store";
import { ACTIVE_CITY } from "@/lib/omnidrop/cities";
import {
  SUPPORT_REPLY_MAX_LENGTH,
  getSupportTicketStatus,
  type SupportTicket,
} from "@/lib/omnidrop/store";
import { calculateOrderFinancials } from "@/lib/omnidrop/financials";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import {
  MAX_SLOT_CAPACITY,
  loadRiderDocumentFile,
  type RiderDocumentKind,
  type RiderDocumentStatus,
  type RiderVehicle,
  useRiderOperations,
  type ShiftActionResult,
} from "@/contexts/rider-operations-context";
import { useTranslation } from "@/lib/i18n";
import {
  formatFileSize,
  useOnboardingApplications,
  type OnboardingStatus,
  type RiderApplication,
} from "@/components/omnidrop/role-onboarding-form";
import {
  useMerchantOperations,
  type MerchantPromotionApproval,
} from "@/contexts/merchant-operations-context";
import {
  type AdminPreviewMode,
  useSubAccounts,
} from "@/contexts/subaccount-context";

type SupportActor = {
  id: string;
  name: string;
  type: "Comercio" | "Repartidor";
  Icon: typeof Activity;
};

type AdminSection =
  | "dashboard"
  | "finance"
  | "actors"
  | "audit"
  | "team"
  | "shifts"
  | "audience";

const WEEKEND_NIGHT_DAYS = [5, 6, 0];
const WEEKEND_NIGHT_BOOST = 2;

function formatBandRange(startTime: string, durationHours: number) {
  const [hour, minute] = startTime.split(":").map(Number);
  const endHour = (hour + durationHours) % 24;
  return `${startTime}–${String(endHour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/**
 * Owner only: slots offered to riders per day, band and zone. Changes apply
 * at once to "Horarios disponibles" in Rider (same browser; demo data).
 */
function ShiftCapacityPanel() {
  const {
    shiftSlotGrid,
    capacityOverrides,
    adjustSlotCapacity,
    adjustSlotsCapacity,
    resetSlotCapacities,
  } = useRiderOperations();
  const [day, setDay] = useState(() => new Date().getDay());
  const [zone, setZone] = useState<RiderZoneId | "all">("all");
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const bandIndex = (band: string) => SHIFT_BANDS.findIndex((item) => item.id === band);
  const zoneIndex = (id: string) => RIDER_ZONES.findIndex((item) => item.id === id);
  const daySlots = shiftSlotGrid
    .filter((slot) => slot.dayOfWeek === day && (zone === "all" || slot.zone === zone))
    .sort((a, b) => bandIndex(a.band) - bandIndex(b.band) || zoneIndex(a.zone) - zoneIndex(b.zone));
  const summary = daySlots.reduce(
    (sum, slot) => ({
      offered: sum.offered + slot.totalSlots,
      reserved: sum.reserved + slot.reservedSlots,
      free: sum.free + slot.availableSlots,
    }),
    { offered: 0, reserved: 0, free: 0 },
  );
  const weekendNightIds = shiftSlotGrid
    .filter((slot) => slot.band === "night" && WEEKEND_NIGHT_DAYS.includes(slot.dayOfWeek))
    .map((slot) => slot.id);
  const adjustedCount = Object.keys(capacityOverrides).length;
  const dayName = (dayOfWeek: number) =>
    SHIFT_WEEK_DAYS.find((item) => item.dayOfWeek === dayOfWeek)?.name ?? "";
  const bandName = (band: string) => SHIFT_BANDS.find((item) => item.id === band)?.name ?? band;

  function report(result: ShiftActionResult, okText: string) {
    setNotice(
      result.ok
        ? { ok: true, text: result.message ?? okText }
        : { ok: false, text: result.message ?? "No se pudo cambiar el cupo." },
    );
  }

  return (
    <section
      aria-labelledby="admin-shift-capacity"
      className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm"
    >
      <div>
        <h3 id="admin-shift-capacity" className="flex items-center gap-2 font-bold">
          <CalendarDays className="size-4 text-primary" aria-hidden="true" />
          Gestión de Turnos y Cupos
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Ajustá cuántos riders se ofrecen por día, franja y zona según la demanda o un evento.
          El cambio se ve al instante en &quot;Horarios disponibles&quot; del Rider. Nunca baja de
          los cupos ya reservados. Demo local: queda guardado en este navegador.
        </p>
      </div>

      <div className="flex flex-col gap-2 rounded-xl bg-pi-violet-50 p-3 dark:bg-pi-violet-900/50">
        <p className="text-xs font-semibold text-pi-violet-900 dark:text-pi-violet-100">
          Refuerzo rápido de demanda
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            size="sm"
            className="h-auto whitespace-normal rounded-xl bg-pi-violet-700 py-2 text-white hover:bg-pi-violet-700"
            onClick={() =>
              report(
                adjustSlotsCapacity(weekendNightIds, WEEKEND_NIGHT_BOOST),
                `Listo: +${WEEKEND_NIGHT_BOOST} cupos en cada zona las noches de viernes, sábado y domingo.`,
              )
            }
          >
            <Plus className="size-4" aria-hidden="true" />
            {WEEKEND_NIGHT_BOOST} cupos noches de fin de semana
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-auto whitespace-normal rounded-xl py-2"
            onClick={() =>
              report(
                adjustSlotsCapacity(weekendNightIds, -WEEKEND_NIGHT_BOOST),
                `Listo: −${WEEKEND_NIGHT_BOOST} cupos en cada zona las noches de viernes, sábado y domingo.`,
              )
            }
          >
            <Minus className="size-4" aria-hidden="true" />
            {WEEKEND_NIGHT_BOOST} cupos noches de fin de semana
          </Button>
        </div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={adjustedCount === 0}
          className="w-fit"
          onClick={() => {
            resetSlotCapacities();
            setNotice({ ok: true, text: "Cupos de vuelta a su valor base según la demanda." });
          }}
        >
          <RotateCcw className="size-4" aria-hidden="true" />
          Volver a cupos base
          {adjustedCount > 0 && ` (${adjustedCount} ajustados)`}
        </Button>
      </div>

      <div className="grid grid-cols-7 gap-1" role="group" aria-label="Día">
        {SHIFT_WEEK_DAYS.map(({ dayOfWeek, short, name }) => (
          <button
            key={dayOfWeek}
            type="button"
            aria-pressed={day === dayOfWeek}
            aria-label={name}
            onClick={() => setDay(dayOfWeek)}
            className={`rounded-xl py-2 text-xs font-bold uppercase ${
              day === dayOfWeek
                ? "bg-pi-violet-700 text-white"
                : "bg-white text-pi-violet-900 ring-1 ring-pi-violet-100 dark:bg-pi-violet-900 dark:text-pi-violet-100 dark:ring-pi-violet-900"
            }`}
          >
            {short}
          </button>
        ))}
      </div>
      <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Zona">
        {(["all", ...RIDER_ZONES.map((item) => item.id)] as const).map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={zone === item}
            onClick={() => setZone(item)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${
              zone === item
                ? "bg-pi-violet-700 text-white"
                : "border border-pi-violet-100 bg-white text-pi-violet-900 dark:border-pi-violet-900 dark:bg-pi-violet-900 dark:text-pi-violet-100"
            }`}
          >
            {item === "all" ? "Todas" : getRiderZoneName(item)}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          { label: "Ofertados", value: summary.offered },
          { label: "Reservados", value: summary.reserved },
          { label: "Libres", value: summary.free },
        ].map(({ label, value }) => (
          <div key={label} className="rounded-xl border border-border p-2">
            <p className="text-lg font-bold tabular-nums">{value}</p>
            <p className="text-[11px] text-muted-foreground">{label}</p>
          </div>
        ))}
      </div>
      <p className="text-[11px] text-muted-foreground">
        {dayName(day)}
        {zone === "all" ? " · todas las zonas" : ` · ${getRiderZoneName(zone)}`}
      </p>

      {notice && (
        <p
          role={notice.ok ? "status" : "alert"}
          className={`rounded-xl p-3 text-xs ${
            notice.ok
              ? "bg-pi-violet-50 text-pi-violet-900 dark:bg-pi-violet-900 dark:text-pi-violet-100"
              : "bg-destructive/10 text-destructive"
          }`}
        >
          {notice.text}
        </p>
      )}

      <ul className="flex flex-col gap-2">
        {daySlots.map((slot) => {
          const adjusted = slot.totalSlots !== slot.baseSlots;
          const label = `${bandName(slot.band)} ${getRiderZoneName(slot.zone)}`;
          return (
            <li
              key={slot.id}
              className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${
                adjusted ? "border-pi-violet-600 bg-pi-violet-50/60 dark:bg-pi-violet-900/40" : "border-border"
              }`}
            >
              <div className="min-w-0">
                <p className="text-sm font-bold">
                  {bandName(slot.band)}{" "}
                  <span className="font-medium tabular-nums text-muted-foreground">
                    {formatBandRange(slot.startTime, slot.durationHours)}
                  </span>
                </p>
                <p className="text-xs text-muted-foreground">
                  {getRiderZoneName(slot.zone)}
                  {" · "}
                  {slot.demand === "high"
                    ? "Alta demanda"
                    : slot.demand === "low"
                      ? "Demanda baja"
                      : "Demanda media"}
                </p>
                <p className="mt-1 text-xs tabular-nums">
                  {slot.totalSlots === 0 ? (
                    <span className="font-semibold text-muted-foreground">Cerrado (0 cupos)</span>
                  ) : (
                    <>
                      <span className="font-semibold">{slot.reservedSlots}</span> reservados ·{" "}
                      <span className="font-semibold text-pi-violet-700 dark:text-pi-violet-100">
                        {slot.availableSlots}
                      </span>{" "}
                      libres
                    </>
                  )}
                  {adjusted && (
                    <span className="text-muted-foreground"> · base {slot.baseSlots}</span>
                  )}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  className="size-8 rounded-full"
                  disabled={slot.totalSlots <= slot.reservedSlots}
                  aria-label={`Quitar un cupo: ${label}`}
                  onClick={() => report(adjustSlotCapacity(slot.id, -1), `${label}: −1 cupo.`)}
                >
                  <Minus className="size-4" aria-hidden="true" />
                </Button>
                <span
                  className="w-7 text-center text-base font-bold tabular-nums"
                  aria-label={`${slot.totalSlots} cupos ofertados`}
                >
                  {slot.totalSlots}
                </span>
                <Button
                  type="button"
                  size="icon"
                  className="size-8 rounded-full bg-pi-violet-700 text-white hover:bg-pi-violet-700"
                  disabled={slot.totalSlots >= MAX_SLOT_CAPACITY}
                  aria-label={`Sumar un cupo: ${label}`}
                  onClick={() => report(adjustSlotCapacity(slot.id, 1), `${label}: +1 cupo.`)}
                >
                  <Plus className="size-4" aria-hidden="true" />
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * Approximate centres of the active city zones, used only to group
 * locations into zones. A point farther than ZONE_RADIUS_KM from every centre
 * counts as "outside the pilot zones".
 */
// Zone centers of the active city (lib/omnidrop/cities.ts via data.ts).
const ZONE_CENTERS: Record<RiderZoneId, Coordinates> = RIDER_ZONE_CENTERS;
const ZONE_RADIUS_KM = 1.5;

function distanceBetweenKm(a: Coordinates, b: Coordinates) {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/** Nearest pilot zone, or null when the point is outside every zone. */
function getPilotZone(coordinates: Coordinates | undefined): RiderZoneId | null {
  if (!coordinates) return null;
  let best: { zone: RiderZoneId; km: number } | null = null;
  for (const zone of RIDER_ZONES) {
    const km = distanceBetweenKm(coordinates, ZONE_CENTERS[zone.id]);
    if (!best || km < best.km) best = { zone: zone.id, km };
  }
  return best && best.km <= ZONE_RADIUS_KM ? best.zone : null;
}

/** Rider in charge of an order, with the same fallback the store uses. */
function getOrderRiderId(order: Order): string | undefined {
  return (
    order.riderId ??
    order.claimedByRiderId ??
    (order.claimed ? DEMO_RIDERS[0].id : undefined)
  );
}

function isToday(timestamp: number | undefined, now: number) {
  if (timestamp === undefined) return false;
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  return timestamp >= day.getTime() && timestamp < day.getTime() + 24 * 60 * 60_000;
}

/** When an order was cancelled, from its event log (falls back to creation). */
function getCancelledAt(order: Order) {
  const event = [...(order.events ?? [])].reverse().find((item) => item.status === "cancelled");
  const parsed = event ? Date.parse(event.timestamp) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : order.createdAt;
}

function formatDateTime(timestamp: number, language: string) {
  return new Date(timestamp).toLocaleString(language === "es" ? "es-AR" : "en-US", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

type OrderFinancials = ReturnType<typeof calculateOrderFinancials>;

function StatTile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-border bg-pi-violet-50 p-3">
      <p className="text-lg font-extrabold tabular-nums text-pi-violet-900">{value}</p>
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      {hint && <p className="mt-0.5 text-[10px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function ShareBar({ label, count, total }: { label: string; count: number; total: number }) {
  const percent = total > 0 ? Math.round((count / total) * 100) : 0;
  return (
    <li className="flex flex-col gap-1">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium">{label}</span>
        <span className="tabular-nums text-muted-foreground">
          {count} · {percent}%
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-pi-violet-100 dark:bg-pi-violet-900" aria-hidden="true">
        <div className="h-full rounded-full bg-pi-violet-700" style={{ width: `${percent}%` }} />
      </div>
    </li>
  );
}

/** Live funnel: orders in each stage now; delivered and cancelled count today only. */
/** A ready order with no rider for this long gets a way out in /admin. */
const STALE_READY_MS = 10 * 60_000;

/** When the order became "ready" (its ready event), or when it was created. */
function getReadySince(order: Order): number {
  const readyEvent = [...(order.events ?? [])]
    .reverse()
    .find((event) => event.status === "ready" || event.status === "reassigned");
  const at = readyEvent ? Date.parse(readyEvent.timestamp) : Number.NaN;
  return Number.isFinite(at) ? at : order.createdAt;
}

/** Not picked up, not delivered and not cancelled: it can still be refunded. */
function canRefundBeforePickup(order: Order | undefined): order is Order {
  return (
    order !== undefined &&
    order.status !== "delivered" &&
    order.status !== "cancelled" &&
    order.pickedUp !== true
  );
}

/**
 * "Cancelar y reembolsar" for the Owner and the Main Moderator only. Reuses
 * the store's cancelOrder (refunds the customer's Test-Pi and records the
 * "cancelled" event with the reason). Support sees why it cannot.
 */
function CancelRefundButton({
  order,
  role,
  reason,
  onDone,
}: {
  order: Order;
  role: AdminPreviewMode;
  reason: string;
  onDone?: (message: string) => void;
}) {
  const { cancelOrder } = useOmnidrop();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (role === "support") {
    return (
      <p className="text-[11px] text-muted-foreground">
        Cancelar y reembolsar lo hacen el Moderador Principal o el Propietario.
      </p>
    );
  }

  function run() {
    const result = cancelOrder(
      order.id,
      `Cancelado y reembolsado por ${ADMIN_ROLE_LABELS[role]}: ${reason}`,
      `admin_${role}`,
    );
    if (!result.ok) {
      setError("No se pudo cancelar: el pedido ya fue retirado, entregado o cancelado.");
      setConfirming(false);
      return;
    }
    setError(null);
    setConfirming(false);
    onDone?.(`Pedido ${order.id} cancelado y reembolsado al cliente.`);
  }

  return (
    <div className="flex flex-col gap-1">
      {confirming ? (
        <div className="grid grid-cols-2 gap-1.5">
          <Button type="button" size="sm" variant="destructive" onClick={run}>
            Confirmar reembolso
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setConfirming(false)}>
            Volver
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setConfirming(true)}
          className="border-destructive/40 text-destructive hover:bg-destructive/10"
        >
          <RotateCcw className="size-4" aria-hidden="true" />
          Cancelar y reembolsar {order.id}
        </Button>
      )}
      {error && (
        <p role="alert" className="text-[11px] text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** Ready orders that no rider has taken for more than 10 minutes. */
function StaleReadyOrders({ orders, role }: { orders: Order[]; role: AdminPreviewMode }) {
  const [now, setNow] = useState(() => Date.now());
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    const intervalId = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(intervalId);
  }, []);
  const stale = orders
    .filter(
      (order) =>
        order.status === "ready" &&
        !order.claimed &&
        !order.pickedUp &&
        now - getReadySince(order) > STALE_READY_MS,
    )
    .sort((a, b) => getReadySince(a) - getReadySince(b));
  if (stale.length === 0 && !notice) return null;
  return (
    <section
      aria-labelledby="admin-stale-ready"
      className="flex flex-col gap-2 rounded-2xl border border-destructive/30 bg-destructive/5 p-4"
    >
      <h3 id="admin-stale-ready" className="text-sm font-bold text-destructive">
        Listos sin rider hace más de 10 min ({stale.length})
      </h3>
      {notice && (
        <p role="status" className="rounded-lg bg-card p-2 text-xs text-primary">
          {notice}
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {stale.map((order) => (
          <li key={order.id} className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3">
            <p className="text-sm font-semibold">
              {order.id} · {getStore(order.storeId)?.name ?? order.storeId}
            </p>
            <p className="text-xs text-muted-foreground">
              Listo hace {Math.floor((now - getReadySince(order)) / 60_000)} min
              {(order.previousRiderAssignments?.length ?? 0) > 0
                ? ` · liberado ${order.previousRiderAssignments?.length} vez/veces`
                : ""}
            </p>
            <CancelRefundButton
              order={order}
              role={role}
              reason="pedido listo sin rider disponible"
              onDone={setNotice}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

function OperationalFunnel({ orders }: { orders: Order[] }) {
  const now = Date.now();
  const stages = [
    { label: "Nuevos", count: orders.filter((order) => order.status === "new").length },
    { label: "Preparando", count: orders.filter((order) => order.status === "preparing").length },
    {
      label: "Listos sin rider",
      count: orders.filter((order) => order.status === "ready" && !order.claimed).length,
    },
    {
      label: "En camino",
      count: orders.filter((order) => order.status === "ready" && order.claimed).length,
    },
    {
      label: "Entregados hoy",
      count: orders.filter(
        (order) =>
          order.status === "delivered" && isToday(order.deliveredAt ?? order.createdAt, now),
      ).length,
    },
    {
      label: "Cancelados hoy",
      count: orders.filter(
        (order) => order.status === "cancelled" && isToday(getCancelledAt(order), now),
      ).length,
    },
  ];
  return (
    <section aria-labelledby="admin-funnel" className="flex flex-col gap-2">
      <div>
        <h3 id="admin-funnel" className="flex items-center gap-2 text-base font-bold">
          <Activity className="size-4 text-primary" aria-hidden="true" />
          Embudo Operativo en Vivo
        </h3>
        <p className="text-xs text-muted-foreground">
          Pedidos en cada etapa ahora. &quot;En camino&quot; incluye al rider que va a retirar.
        </p>
      </div>
      <ol className="grid grid-cols-3 gap-2">
        {stages.map((stage) => (
          <li
            key={stage.label}
            className={`rounded-xl border p-3 ${
              stage.label === "Listos sin rider" && stage.count > 0
                ? "border-pi-gold-400 bg-pi-gold-100 text-pi-gold-700"
                : "border-border bg-card"
            }`}
          >
            <p className="text-xl font-bold tabular-nums">{stage.count}</p>
            <p className="text-[11px] font-medium leading-tight">{stage.label}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

const DEMAND_HOUR_BANDS = [
  { label: "Mañana (06–12)", from: 6, to: 12 },
  { label: "Mediodía (12–16)", from: 12, to: 16 },
  { label: "Tarde (16–20)", from: 16, to: 20 },
  { label: "Noche (20–06)", from: 20, to: 30 },
];

/**
 * Customer audience and demand, aggregated only: no names, addresses or
 * individual orders are shown, just counts and shares.
 */
function AudienceInsights({
  orders,
  omni,
  getFinancials,
}: {
  orders: Order[];
  omni: ReturnType<typeof useOmnidrop>["omni"];
  getFinancials: (order: Order) => OrderFinancials;
}) {
  const now = Date.now();
  const placed = orders.filter((order) => order.status !== "cancelled");
  const delivered = orders.filter((order) => order.status === "delivered");

  // Customers are counted by an internal key that is never displayed.
  const customers = new Map<string, { count: number; lastAt: number }>();
  for (const order of placed) {
    const entry = customers.get(order.customer) ?? { count: 0, lastAt: 0 };
    entry.count += 1;
    entry.lastAt = Math.max(entry.lastAt, order.createdAt);
    customers.set(order.customer, entry);
  }
  const activeCustomers = [...customers.values()].filter(
    (entry) => now - entry.lastAt <= 30 * 24 * 60 * 60_000,
  ).length;
  const recurringCustomers = [...customers.values()].filter((entry) => entry.count >= 2).length;
  const averageTicket =
    delivered.length > 0
      ? delivered.reduce((sum, order) => sum + getFinancials(order).productSubtotal, 0) /
        delivered.length
      : 0;

  const zoneCounts = new Map<string, number>();
  for (const order of placed) {
    const zone = getPilotZone(order.deliveryCoordinates);
    const key = order.deliveryCoordinates ? zone ?? "other" : "unknown";
    zoneCounts.set(key, (zoneCounts.get(key) ?? 0) + 1);
  }
  const zoneRows = [
    ...RIDER_ZONES.map((zone) => ({ label: zone.name, count: zoneCounts.get(zone.id) ?? 0 })),
    { label: "Fuera de las zonas piloto", count: zoneCounts.get("other") ?? 0 },
    ...((zoneCounts.get("unknown") ?? 0) > 0
      ? [{ label: "Sin ubicación", count: zoneCounts.get("unknown") ?? 0 }]
      : []),
  ];

  const bandRows = DEMAND_HOUR_BANDS.map((band) => ({
    label: band.label,
    count: placed.filter((order) => {
      const hour = new Date(order.createdAt).getHours();
      const shifted = hour < 6 ? hour + 24 : hour;
      return shifted >= band.from && shifted < band.to;
    }).length,
  }));
  const peak = bandRows.reduce<(typeof bandRows)[number] | null>(
    (best, row) => (row.count > 0 && (!best || row.count > best.count) ? row : best),
    null,
  );

  const promoOrders = placed.filter(
    (order) => (order.promoDiscountPi ?? 0) > 0 || order.freeDelivery || Boolean(order.promoLabel),
  ).length;
  const customerRedemptions = omni.redemptions.filter((item) => item.roleKey === "customer");
  const customerOmniEarned = omni.events
    .filter((event) => event.roleKey === "customer" && event.kind === "earned")
    .reduce((sum, event) => sum + event.amount, 0);

  return (
    <section aria-labelledby="admin-audience" className="flex flex-col gap-4">
      <div>
        <h3 id="admin-audience" className="flex items-center gap-2 text-base font-bold">
          <Users className="size-4 text-primary" aria-hidden="true" />
          Audiencia y Demanda (Privacidad protegida)
        </h3>
        <p className="text-xs text-muted-foreground">
          Solo totales y porcentajes: no se muestran nombres, domicilios ni pedidos individuales.
          La zona se estima por cercanía a cada barrio piloto.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <StatTile label="Clientes únicos" value={String(customers.size)} />
        <StatTile label="Activos (30 días)" value={String(activeCustomers)} />
        <StatTile
          label="Recurrentes"
          value={String(recurringCustomers)}
          hint="2 pedidos o más"
        />
        <StatTile
          label="Ticket promedio"
          value={`π ${formatPi(averageTicket)}`}
          hint="Productos, pedidos entregados"
        />
      </div>

      <div className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4">
        <p className="text-sm font-bold">Pedidos por zona · {ACTIVE_CITY.name}</p>
        {placed.length === 0 ? (
          <p className="text-xs text-muted-foreground">Todavía no hay pedidos.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {zoneRows.map((row) => (
              <ShareBar key={row.label} label={row.label} count={row.count} total={placed.length} />
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4">
        <p className="text-sm font-bold">Franjas horarias pico</p>
        {placed.length === 0 ? (
          <p className="text-xs text-muted-foreground">Todavía no hay pedidos.</p>
        ) : (
          <>
            <ul className="flex flex-col gap-2">
              {bandRows.map((row) => (
                <ShareBar key={row.label} label={row.label} count={row.count} total={placed.length} />
              ))}
            </ul>
            {peak && (
              <p className="text-xs font-semibold text-pi-violet-700 dark:text-pi-violet-100">
                Pico: {peak.label}
              </p>
            )}
          </>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <StatTile
          label="Pedidos con promoción"
          value={placed.length > 0 ? `${Math.round((promoOrders / placed.length) * 100)}%` : "0%"}
          hint={`${promoOrders} de ${placed.length}`}
        />
        <StatTile
          label="Canjes $OMNI de clientes"
          value={String(customerRedemptions.length)}
          hint={`${customerOmniEarned} $OMNI ganados en total`}
        />
      </div>
      <p className="text-[11px] text-muted-foreground">
        Cancelados excluidos de estas cifras. Datos de la demo en este navegador.
      </p>
    </section>
  );
}

function DetailRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium">{value}</dd>
    </div>
  );
}

function DetailBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-1 rounded-2xl border border-border bg-card p-4 shadow-sm">
      <h4 className="border-l-4 border-pi-gold-400 pl-2 text-sm font-bold text-pi-violet-900">{title}</h4>
      {children}
    </section>
  );
}

/** Store sheet. Support sees operations and open tickets, never money figures. */
function MerchantDetail({
  storeId,
  orders,
  supportTickets,
  promotions,
  getStoreDetails,
  getFinancials,
  active,
  isSupport,
  language,
}: {
  storeId: string;
  orders: Order[];
  supportTickets: SupportTicket[];
  promotions: ReturnType<typeof useMerchantOperations>["promotions"];
  getStoreDetails: ReturnType<typeof useMerchantOperations>["getStoreDetails"];
  getFinancials: (order: Order) => OrderFinancials;
  active: boolean;
  isSupport: boolean;
  language: string;
}) {
  const store = getStoreDetails(storeId);
  if (!store) return <p className="text-sm text-muted-foreground">Comercio no encontrado.</p>;
  const storeOrders = orders.filter((order) => order.storeId === storeId);
  const delivered = storeOrders.filter((order) => order.status === "delivered");
  const cancelled = storeOrders.filter((order) => order.status === "cancelled");
  const inProgress = storeOrders.length - delivered.length - cancelled.length;
  const money = delivered.reduce(
    (sum, order) => {
      const row = getFinancials(order);
      sum.gmv += row.productSubtotal;
      sum.commission += row.platformCommissionPi;
      sum.merchantNet += row.merchantNetPi;
      return sum;
    },
    { gmv: 0, commission: 0, merchantNet: 0 },
  );
  const zone = getPilotZone(store.coordinates);
  const storePromotions = promotions.filter((promotion) => promotion.storeId === storeId);
  const activePromotions = storePromotions.filter((promotion) => promotion.approval === "approved");
  const pendingPromotions = storePromotions.filter((promotion) => promotion.approval === "pending");
  const orderIds = new Set(storeOrders.map((order) => order.id));
  const tickets = supportTickets
    .filter(
      (ticket) =>
        ticket.storeId === storeId || (ticket.orderId !== undefined && orderIds.has(ticket.orderId)),
    )
    .filter((ticket) => !isSupport || ticket.resolvedAt === undefined)
    .sort((a, b) => b.createdAt - a.createdAt);

  return (
    <div className="flex flex-col gap-3">
      <DetailBlock title="Local">
        <dl className="divide-y divide-border">
          <DetailRow label="Dirección del local" value={store.address} />
          <DetailRow
            label="Zona"
            value={zone ? getRiderZoneName(zone) : "Fuera de las zonas piloto"}
          />
          <DetailRow label="Rubro" value={store.category} />
          <DetailRow
            label="Estado"
            value={
              <span className={active ? "text-primary" : "text-muted-foreground"}>
                {active ? "Activo" : "Pausado"}
              </span>
            }
          />
          <DetailRow label="KYC" value={store.kycVerified ? "Verificado" : "Pendiente"} />
        </dl>
      </DetailBlock>

      <div className="grid grid-cols-3 gap-2">
        <StatTile label="Entregados" value={String(delivered.length)} />
        <StatTile label="Cancelados" value={String(cancelled.length)} />
        <StatTile label="En curso" value={String(inProgress)} />
      </div>

      {!isSupport && (
        <div className="grid grid-cols-2 gap-2">
          <StatTile label="GMV total (productos)" value={`π ${formatPi(money.gmv)}`} />
          <StatTile label="Comisiones generadas" value={`π ${formatPi(money.commission)}`} />
          <StatTile label="Neto al comercio" value={`π ${formatPi(money.merchantNet)}`} hint="Cálculo local, sin liquidar" />
        </div>
      )}

      <DetailBlock title={`Promociones vigentes (${activePromotions.length})`}>
        {activePromotions.length === 0 ? (
          <p className="text-xs text-muted-foreground">Sin promociones aprobadas.</p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {activePromotions.map((promotion) => (
              <li key={promotion.id}>
                {promotion.title}
                <span className="text-xs text-muted-foreground">
                  {" · "}
                  {promotion.kind === "discount"
                    ? `${promotion.discountPercent ?? 0}% de descuento`
                    : "Envío gratis"}
                </span>
              </li>
            ))}
          </ul>
        )}
        {pendingPromotions.length > 0 && (
          <p className="text-xs text-muted-foreground">
            {pendingPromotions.length} pendiente(s) de revisión.
          </p>
        )}
      </DetailBlock>

      <DetailBlock title={`${isSupport ? "Reclamos abiertos" : "Reclamos y tickets"} (${tickets.length})`}>
        {tickets.length === 0 ? (
          <p className="text-xs text-muted-foreground">Sin reclamos vinculados.</p>
        ) : (
          <ul className="flex flex-col gap-2 text-sm">
            {tickets.map((ticket) => (
              <li key={ticket.id} className="flex flex-col">
                <span className="font-medium">{ticket.issue}</span>
                <span className="text-xs text-muted-foreground">
                  {ticket.category}
                  {ticket.orderId ? ` · Pedido ${ticket.orderId}` : ""}
                  {" · "}
                  {formatDateTime(ticket.createdAt, language)}
                  {" · "}
                  {ticket.resolvedAt === undefined ? "Abierto" : "Resuelto"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </DetailBlock>
    </div>
  );
}

/**
 * Rider sheet. The demo keeps a single shift state on this device, shared by
 * the test riders, so the shift block says so. Incidents carry no rider id:
 * only those tied to one of this rider's orders are attributed.
 */
function RiderDetail({
  riderId,
  orders,
  omni,
  getOmniBalance,
  getFinancials,
  active,
  isSupport,
  language,
  registeredName,
}: {
  riderId: string;
  orders: Order[];
  omni: ReturnType<typeof useOmnidrop>["omni"];
  getOmniBalance: (roleKey: string) => number;
  getFinancials: (order: Order) => OrderFinancials;
  active: boolean;
  isSupport: boolean;
  language: string;
  /** Name of a rider registered through "Registrarme" (not a demo rider). */
  registeredName?: string;
}) {
  const {
    riderProfiles,
    incidents,
    isOnline,
    pausedUntil,
    bookings,
    activeBooking,
    pauseReason,
    riderMetrics,
    demoMode,
    getRiderGroupSummary,
    setRiderGroupOverride,
  } = useRiderOperations();
  // Demo riders, or riders registered through the sign-up (KYC pending).
  const rider =
    DEMO_RIDERS.find((item) => item.id === riderId) ??
    (registeredName ? { id: riderId, name: registeredName, kycVerified: false } : undefined);
  if (!rider) return <p className="text-sm text-muted-foreground">Repartidor no encontrado.</p>;
  const profile = riderProfiles[riderId];
  const mine = orders.filter((order) => getOrderRiderId(order) === riderId);
  const delivered = mine.filter((order) => order.status === "delivered");
  const current = mine.filter((order) => order.status === "ready" && order.claimed);
  const releases = orders
    .flatMap((order) =>
      (order.previousRiderAssignments ?? [])
        .filter((record) => record.riderId === riderId)
        .map((record) => ({ orderId: order.id, ...record })),
    )
    .sort((a, b) => b.releasedAt - a.releasedAt);
  const relatedOrderIds = new Set([...mine.map((order) => order.id), ...releases.map((item) => item.orderId)]);
  const riderIncidents = incidents.filter(
    (incident) => incident.orderId !== undefined && relatedOrderIds.has(incident.orderId),
  );
  const unattributed = incidents.filter((incident) => incident.orderId === undefined).length;
  const roleKey = `rider_${riderId}`;
  const omniEarned = omni.events
    .filter((event) => event.roleKey === roleKey && event.kind === "earned")
    .reduce((sum, event) => sum + event.amount, 0);
  const omniPenalties = omni.events
    .filter((event) => event.roleKey === roleKey && event.kind === "penalty")
    .reduce((sum, event) => sum + Math.abs(event.amount), 0);
  const earnings = delivered.reduce(
    (sum, order) => sum + getFinancials(order).riderFeePi + (order.riderPerformanceBonusPi ?? 0),
    0,
  );
  const paused = pausedUntil !== null && pausedUntil > Date.now();
  const activeZone = activeBooking
    ? bookings.find((booking) => booking.id === activeBooking.bookingId)?.zone
    : undefined;
  const verified = Boolean(
    profile && profile.agreementAcceptedAt !== null && profile.insurancePolicyNumber.trim(),
  );
  // Recalculated on every render, so the profile follows the context live.
  const groupSummary = getRiderGroupSummary(riderId, Date.now());
  const accountReviews = [
    ...(riderMetrics[riderId]?.accountReviews ?? []).map((review) => ({
      id: review.id,
      at: review.createdAt,
      title: "Pausa automática por rechazos",
      detail: review.note,
    })),
    ...releases.map((item) => ({
      id: `release-${item.orderId}-${item.releasedAt}`,
      at: item.releasedAt,
      title: `Pedido ${item.orderId} liberado`,
      detail: item.reason,
    })),
  ].sort((a, b) => b.at - a.at);
  const weekdayNames = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];

  return (
    <div className="flex flex-col gap-3">
      <DetailBlock title="Perfil">
        <dl className="divide-y divide-border">
          <DetailRow label="ID" value={<span className="font-mono text-xs">{rider.id}</span>} />
          <DetailRow
            label="Estado en plataforma"
            value={
              <span className={active ? "text-primary" : "text-muted-foreground"}>
                {active ? "Activo" : "Pausado"}
              </span>
            }
          />
          <DetailRow
            label="Vehículo"
            value={
              profile
                ? { bike: "Bicicleta", motorcycle: "Moto", car: "Auto" }[profile.vehicle]
                : "Sin cargar"
            }
          />
          <DetailRow label="KYC" value={rider.kycVerified ? "Verificado" : "Pendiente"} />
          <DetailRow
            label="Seguro y acuerdo"
            value={verified ? "Póliza cargada y acuerdo firmado" : "Pendiente"}
          />
        </dl>
      </DetailBlock>

      <DetailBlock title="Turno y zona (demo compartida)">
        <dl className="divide-y divide-border">
          <DetailRow
            label="Estado"
            value={isOnline ? (paused ? "En pausa" : "En turno") : "Sin turno"}
          />
          <DetailRow
            label="Zona actual"
            value={activeZone ? getRiderZoneName(activeZone) : isOnline ? "Reparto libre" : "—"}
          />
          <DetailRow label="Horarios agendados" value={String(bookings.length)} />
        </dl>
        <p className="text-[11px] text-muted-foreground">
          La demo guarda un solo turno en este navegador, compartido por los riders de prueba.
        </p>
        {paused && pauseReason && (
          <p className="text-[11px] font-semibold text-pi-gold-700">Motivo de la pausa: {pauseReason}</p>
        )}
      </DetailBlock>

      <DetailBlock title="Grupo semanal y cumplimiento">
        <div className="flex items-center justify-between gap-3 py-1">
          <span className="text-sm text-muted-foreground">Grupo actual</span>
          <span className="rounded-full bg-pi-violet-700 px-3 py-1 text-sm font-bold text-white">
            Grupo {groupSummary.group}
            {groupSummary.simulated && " (Demo)"}
          </span>
        </div>
        <dl className="divide-y divide-border">
          <DetailRow
            label="Aceptación"
            value={
              groupSummary.acceptanceRate === null
                ? "Sin decisiones"
                : `${groupSummary.acceptanceRate}% de ${groupSummary.decisions}`
            }
          />
          <DetailRow
            label="Cumplimiento de turnos (7 días)"
            value={
              groupSummary.compliancePercent === null
                ? "Sin turnos vencidos"
                : `${groupSummary.compliancePercent}% · ${groupSummary.workedHours} de ${groupSummary.plannedHours} h`
            }
          />
          <DetailRow
            label="Horas especiales (noche y fin de semana)"
            value={`${groupSummary.specialHours} h`}
          />
          <DetailRow
            label="Rechazos seguidos"
            value={`${groupSummary.consecutiveRejections} de 3`}
          />
          <DetailRow
            label="Puntaje"
            value={groupSummary.score === null ? "Sin historial (Grupo 4 inicial)" : `${groupSummary.score} / 100`}
          />
          <DetailRow
            label="Habilita reservas"
            value={`${weekdayNames[groupSummary.bookingOpening.dayOfWeek]} ${groupSummary.bookingOpening.time} · próxima ${formatDateTime(groupSummary.nextBookingOpensAt, language)}`}
          />
        </dl>
        {groupSummary.simulated && (
          <p className="text-[11px] text-muted-foreground">
            Grupo calculado: {groupSummary.computedGroup}. El grupo mostrado es una simulación de demo.
          </p>
        )}
        <p className="text-[11px] text-muted-foreground">
          Cálculo local: aceptación 60% + cumplimiento 40%, hasta +10 por horas especiales y −5 por
          pausa automática en 7 días. Grupo 1 reserva primero (miércoles 09:00) y Grupo 6 último
          (sábado 10:00); por ahora es informativo, no bloquea reservas. Turnos: demo compartida.
        </p>
        {demoMode && (
          <label className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-dashed border-border px-3 py-2 text-xs">
            <span>Simular grupo (Demo)</span>
            <select
              value={riderMetrics[riderId]?.groupOverride ?? ""}
              onChange={(event) =>
                setRiderGroupOverride(
                  riderId,
                  event.target.value === ""
                    ? null
                    : (Number(event.target.value) as 1 | 2 | 3 | 4 | 5 | 6),
                )
              }
              className="rounded-lg border border-border bg-background px-2 py-1"
            >
              <option value="">Calculado</option>
              {[1, 2, 3, 4, 5, 6].map((group) => (
                <option key={group} value={group}>
                  Grupo {group}
                </option>
              ))}
            </select>
          </label>
        )}
      </DetailBlock>

      <DetailBlock title={`Revisiones de cuenta (${accountReviews.length})`}>
        {accountReviews.length === 0 ? (
          <p className="text-xs text-muted-foreground">Sin alertas ni revisiones.</p>
        ) : (
          <ul className="flex flex-col gap-2 text-sm">
            {accountReviews.map((review) => (
              <li key={review.id} className="flex flex-col">
                <span className="font-medium">{review.title}</span>
                <span className="text-xs text-muted-foreground">
                  {formatDateTime(review.at, language)} · {review.detail}
                </span>
              </li>
            ))}
          </ul>
        )}
      </DetailBlock>

      <div className="grid grid-cols-3 gap-2">
        <StatTile label="Entregas" value={String(delivered.length)} />
        <StatTile label="En curso" value={String(current.length)} />
        <StatTile label="Liberados" value={String(releases.length)} />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <StatTile
          label="$OMNI acumulados"
          value={String(omniEarned)}
          hint={`Saldo actual ${getOmniBalance(roleKey)}${omniPenalties > 0 ? ` · penalidades ${omniPenalties}` : ""}`}
        />
        {!isSupport && (
          <StatTile
            label="Ganancias de reparto"
            value={`π ${formatPi(earnings)}`}
            hint="Tarifa + bono, cálculo local"
          />
        )}
      </div>

      <DetailBlock title={`Pedidos liberados (${releases.length})`}>
        {releases.length === 0 ? (
          <p className="text-xs text-muted-foreground">No liberó pedidos.</p>
        ) : (
          <ul className="flex flex-col gap-2 text-sm">
            {releases.map((item) => (
              <li key={`${item.orderId}-${item.releasedAt}`} className="flex flex-col">
                <span className="font-medium">Pedido {item.orderId}</span>
                <span className="text-xs text-muted-foreground">
                  {formatDateTime(item.releasedAt, language)} · {item.reason}
                </span>
              </li>
            ))}
          </ul>
        )}
      </DetailBlock>

      <DetailBlock title={`Incidentes reportados (${riderIncidents.length})`}>
        {riderIncidents.length === 0 ? (
          <p className="text-xs text-muted-foreground">Sin incidentes en sus pedidos.</p>
        ) : (
          <ul className="flex flex-col gap-2 text-sm">
            {riderIncidents.map((incident) => (
              <li key={incident.id} className="flex flex-col">
                <span className="font-medium">
                  {{
                    cancellation: "Cancelación",
                    store_problem: "Problema en el comercio",
                    safety: "Seguridad",
                    merchant_help: "Ayuda a comercio",
                  }[incident.type]}
                </span>
                <span className="text-xs text-muted-foreground">
                  Pedido {incident.orderId} · {formatDateTime(incident.createdAt, language)}
                </span>
              </li>
            ))}
          </ul>
        )}
        {unattributed > 0 && (
          <p className="text-[11px] text-muted-foreground">
            {unattributed} incidente(s) sin pedido no se pueden atribuir a un rider.
          </p>
        )}
      </DetailBlock>
    </div>
  );
}

function PromotionReview({
  promotions,
  getStoreDetails,
  setPromotionApproval,
  ready,
  t,
}: {
  promotions: ReturnType<typeof useMerchantOperations>["promotions"];
  getStoreDetails: ReturnType<typeof useMerchantOperations>["getStoreDetails"];
  setPromotionApproval: ReturnType<typeof useMerchantOperations>["setPromotionApproval"];
  ready: boolean;
  t: (key: string) => string;
}) {
  const [hasError, setHasError] = useState(false);

  function review(promotionId: string, approval: MerchantPromotionApproval) {
    try {
      setPromotionApproval(promotionId, approval);
      setHasError(false);
    } catch (error) {
      console.error("Could not review merchant promotion:", error);
      setHasError(true);
    }
  }

  return (
    <section aria-labelledby="admin-promotions" className="flex flex-col gap-3">
      <h3 id="admin-promotions" className="flex items-center gap-2 font-bold">
        <Tag className="size-4 text-primary" aria-hidden="true" />
        {t("admin.supportPromos")}
      </h3>
      {hasError && (
        <p role="alert" className="text-sm text-destructive">
          {t("admin.promoReviewError")}
        </p>
      )}
      {promotions.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
          {t("admin.noSupportPromos")}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {promotions.map((promotion) => (
            <li
              key={promotion.id}
              className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3"
            >
              <div>
                <p className="font-semibold">{promotion.title}</p>
                <p className="text-xs text-muted-foreground">
                  {getStoreDetails(promotion.storeId)?.name ?? promotion.storeId}
                  {" · "}
                  {promotion.kind === "discount"
                    ? t("admin.promoDiscount").replace(
                        "{percent}",
                        String(promotion.discountPercent),
                      )
                    : t("merchant.freeDeliveryOffer")}
                </p>
                <p className="mt-1 text-xs font-medium text-primary">
                  {t(`admin.promoStatus.${promotion.approval}`)}
                </p>
              </div>
              {promotion.approval === "pending" && (
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={!ready}
                    onClick={() => review(promotion.id, "approved")}
                  >
                    <Check className="size-4" aria-hidden="true" />
                    {t("admin.approvePromo")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!ready}
                    onClick={() => review(promotion.id, "rejected")}
                  >
                    <X className="size-4" aria-hidden="true" />
                    {t("admin.rejectPromo")}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Proposed split of the platform commission (Owner view, design only). */
const BOOTSTRAP_FUND_SPLIT = [
  { label: "Fondo de Soporte y Moderación", percent: 40, hint: "Paga por ticket o turno a moderadores y soporte, sin nómina fija." },
  { label: "Infraestructura y operación", percent: 30, hint: "Servidores, mapas, notificaciones y herramientas." },
  { label: "Reserva y crecimiento", percent: 30, hint: "Colchón para incidentes, promociones y expansión del piloto." },
] as const;

/**
 * Owner only: how the per-order commission would fund support and moderation
 * without an initial fixed payroll. Local calculation over delivered orders.
 */
function BootstrapFundCard({
  orders,
  getFinancials,
}: {
  orders: Order[];
  getFinancials: (order: Order) => OrderFinancials;
}) {
  const delivered = orders.filter((order) => order.status === "delivered");
  const commission = delivered.reduce(
    (sum, order) => sum + getFinancials(order).platformCommissionPi,
    0,
  );
  const perOrder = delivered.length > 0 ? commission / delivered.length : 0;
  return (
    <section
      aria-labelledby="admin-bootstrap-fund"
      className="flex flex-col gap-3 rounded-2xl border border-pi-violet-700/30 bg-pi-violet-700/5 p-4"
    >
      <div>
        <h3 id="admin-bootstrap-fund" className="text-base font-bold text-pi-violet-700">
          Modelo Autosustentable (Bootstrap Pi)
        </h3>
        <p className="text-xs text-muted-foreground">
          La comisión de cada pedido entregado alimenta el Fondo de Soporte y Moderación: el
          equipo cobra según la actividad real, sin nómina fija al arrancar.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <StatTile label="Comisión acumulada" value={`π ${formatPi(commission)}`} hint={`${delivered.length} pedidos entregados`} />
        <StatTile label="Comisión promedio" value={`π ${formatPi(perOrder)}`} hint="por pedido entregado" />
      </div>
      <ul className="flex flex-col gap-2">
        {BOOTSTRAP_FUND_SPLIT.map((item) => (
          <li key={item.label} className="rounded-xl border border-border bg-card p-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-semibold">
                {item.label} · {item.percent}%
              </span>
              <span className="text-sm font-bold tabular-nums">
                π {formatPi((commission * item.percent) / 100)}
              </span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-secondary">
              <div className="h-full rounded-full bg-pi-violet-700" style={{ width: `${item.percent}%` }} />
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">{item.hint}</p>
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-muted-foreground">
        Modelo propuesto y cálculo local de la demo: no es una liquidación ni un fondo real en
        Mainnet. Los porcentajes se definen antes del piloto.
      </p>
    </section>
  );
}

const ADMIN_ROLE_LABELS: Record<AdminPreviewMode, string> = {
  owner: "Propietario",
  moderator: "Moderador Principal",
  support: "Soporte",
};

/**
 * Ticket inbox shared by the three Admin roles. Everyone can take a ticket
 * for review and reply (the rider sees it in "Mis Tickets"). Urgent tickets
 * (emergency, custody handover) and appeals can only be closed by the Main
 * Moderator or the Owner; Support closes the operational ones.
 */
function SupportTicketAudit({
  tickets,
  resolveSupportTicket,
  getStoreDetails,
  language,
  t,
  ready,
  role,
}: {
  tickets: SupportTicket[];
  resolveSupportTicket: ReturnType<typeof useOmnidrop>["resolveSupportTicket"];
  getStoreDetails: ReturnType<typeof useMerchantOperations>["getStoreDetails"];
  language: "es" | "en";
  t: (key: string) => string;
  ready: boolean;
  role: AdminPreviewMode;
}) {
  const { reviewSupportTicket, replySupportTicket, orders } = useOmnidrop();
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<"all" | "critical" | "pending">(
    role === "moderator" ? "critical" : "all",
  );

  function report(result: { ok: boolean; message?: string }) {
    setError(
      result.ok
        ? null
        : language === "es"
          ? t("admin.ticketResolveError")
          : result.message ?? t("admin.ticketResolveError"),
    );
    return result.ok;
  }

  const isCritical = (ticket: SupportTicket) =>
    ticket.priority === "urgent" || ticket.appeal === true;
  const canClose = (ticket: SupportTicket) => role !== "support" || !isCritical(ticket);

  const sortedTickets = [...tickets]
    .filter((ticket) =>
      filter === "critical"
        ? isCritical(ticket)
        : filter === "pending"
          ? getSupportTicketStatus(ticket) !== "resolved"
          : true,
    )
    .sort(
      (a, b) =>
        Number(getSupportTicketStatus(a) === "resolved") -
          Number(getSupportTicketStatus(b) === "resolved") ||
        Number(isCritical(b)) - Number(isCritical(a)) ||
        b.createdAt - a.createdAt,
    );
  const statusStyles = {
    open: "bg-warning/20 text-warning-foreground",
    in_review: "bg-pi-violet-700/10 text-pi-violet-700",
    resolved: "bg-primary/10 text-primary",
  } as const;
  const statusLabels = {
    open: t("admin.ticketOpen"),
    in_review: language === "es" ? "En revisión" : "In review",
    resolved: t("admin.ticketResolved"),
  } as const;
  const formatTime = (at: number) =>
    new Date(at).toLocaleString(language === "es" ? "es-AR" : "en-US");

  return (
    <section aria-labelledby="admin-support-ticket-audit" className="flex flex-col gap-3">
      <div>
        <h3 id="admin-support-ticket-audit" className="text-base font-bold">
          {t("admin.supportTicketsTitle")}
        </h3>
        <p className="text-xs text-muted-foreground">
          {t("admin.supportTicketsDescription")} Atendés como {ADMIN_ROLE_LABELS[role]}.
          {role === "support" &&
            " Urgentes y apelaciones: podés responder, las cierra el Moderador Principal."}
        </p>
      </div>
      <div
        role="group"
        aria-label="Filtrar tickets"
        className="grid grid-cols-3 gap-1 rounded-xl bg-secondary p-1 text-xs"
      >
        {(
          [
            ["all", "Todos"],
            ["critical", "Urgentes y apelaciones"],
            ["pending", "Sin resolver"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={filter === id}
            onClick={() => setFilter(id)}
            className={`rounded-lg px-1 py-1.5 font-semibold ${
              filter === id ? "bg-card text-pi-violet-700 shadow-sm" : "text-muted-foreground"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="rounded-lg bg-destructive/10 p-2 text-sm text-destructive">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-lg bg-primary/10 p-2 text-sm text-primary">
          {notice}
        </p>
      )}
      {sortedTickets.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
          {filter === "critical"
            ? "Sin urgentes ni apelaciones pendientes. Usá \"Todos\" para ver el resto."
            : filter === "pending"
              ? "No hay tickets sin resolver."
              : t("admin.noSupportTickets")}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {sortedTickets.map((ticket) => {
            const status = getSupportTicketStatus(ticket);
            const draft = drafts[ticket.id] ?? "";
            return (
              <li
                key={ticket.id}
                className={`flex flex-col gap-2 rounded-xl border bg-card p-3 ${
                  ticket.priority === "urgent" && status !== "resolved"
                    ? "border-destructive/50"
                    : "border-border"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-primary">
                      {t(`admin.ticketSources.${ticket.source}`)}
                      {ticket.riderId ? ` · ${ticket.riderId}` : ""}
                      {" · "}
                      {t(ticket.category)}
                    </p>
                    <p className="font-semibold">{t(ticket.issue)}</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {ticket.priority === "urgent" && (
                        <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-[10px] font-bold text-destructive">
                          URGENTE
                        </span>
                      )}
                      {ticket.appeal && (
                        <span className="rounded-full bg-pi-gold-100 px-2 py-0.5 text-[10px] font-bold text-pi-gold-700">
                          APELACIÓN
                        </span>
                      )}
                    </div>
                  </div>
                  <span className={`rounded-full px-2 py-1 text-[10px] font-bold ${statusStyles[status]}`}>
                    {statusLabels[status]}
                  </span>
                </div>
                <p className="text-sm text-muted-foreground">{ticket.details}</p>
                {(ticket.storeId || ticket.orderId) && (
                  <p className="text-xs text-muted-foreground">
                    {ticket.storeId && getStoreDetails(ticket.storeId)?.name}
                    {ticket.storeId && ticket.orderId ? " · " : ""}
                    {ticket.orderId &&
                      t("admin.incidentOrder").replace("{id}", ticket.orderId)}
                  </p>
                )}
                <p className="text-xs text-muted-foreground">{formatTime(ticket.createdAt)}</p>
                {(ticket.replies ?? []).length > 0 && (
                  <ul className="flex flex-col gap-1 rounded-lg bg-secondary/60 p-2 text-xs">
                    {(ticket.replies ?? []).map((reply) => (
                      <li key={reply.id}>
                        <span className="font-semibold">{reply.author}</span>
                        <span className="text-muted-foreground"> · {formatTime(reply.at)}</span>
                        <p>{reply.text}</p>
                      </li>
                    ))}
                  </ul>
                )}
                {status === "resolved" ? (
                  <p className="text-xs text-muted-foreground">
                    {t("admin.ticketResolvedAt").replace(
                      "{date}",
                      formatTime(ticket.resolvedAt ?? ticket.createdAt),
                    )}
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    <label className="sr-only" htmlFor={`reply-${ticket.id}`}>
                      Respuesta para quien abrió el ticket
                    </label>
                    <textarea
                      id={`reply-${ticket.id}`}
                      value={draft}
                      maxLength={SUPPORT_REPLY_MAX_LENGTH}
                      onChange={(event) =>
                        setDrafts((current) => ({ ...current, [ticket.id]: event.target.value }))
                      }
                      placeholder="Escribí una respuesta (la ve quien abrió el ticket, en Mis reclamos o Mis Tickets)…"
                      rows={2}
                      className="rounded-lg border border-input bg-background px-2 py-1.5 text-sm"
                    />
                    <div className="grid grid-cols-3 gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={!ready || status !== "open"}
                        onClick={() => report(reviewSupportTicket(ticket.id))}
                      >
                        En revisión
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={!ready || !draft.trim()}
                        onClick={() => {
                          if (report(replySupportTicket(ticket.id, ADMIN_ROLE_LABELS[role], draft))) {
                            setDrafts((current) => ({ ...current, [ticket.id]: "" }));
                          }
                        }}
                      >
                        <MessageSquare className="size-4" aria-hidden="true" />
                        Responder
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={!ready || !canClose(ticket)}
                        title={
                          canClose(ticket)
                            ? undefined
                            : "Urgentes y apelaciones: los cierra el Moderador Principal o el Propietario."
                        }
                        onClick={() => report(resolveSupportTicket(ticket.id))}
                      >
                        <Check className="size-4" aria-hidden="true" />
                        Resuelto
                      </Button>
                    </div>
                    {(() => {
                      const ticketOrder = ticket.orderId
                        ? orders.find((item) => item.id === ticket.orderId)
                        : undefined;
                      if (!canRefundBeforePickup(ticketOrder)) return null;
                      return (
                        <CancelRefundButton
                          order={ticketOrder}
                          role={role}
                          reason={`ticket ${ticket.id}`}
                          onDone={(message) => {
                            replySupportTicket(
                              ticket.id,
                              ADMIN_ROLE_LABELS[role],
                              "Cancelamos el pedido y reembolsamos el saldo Test-Pi al cliente.",
                            );
                            setError(null);
                            setNotice(message);
                          }}
                        />
                      );
                    })()}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function OrderEventAudit({
  orders,
  getStoreDetails,
  language,
  t,
}: {
  orders: ReturnType<typeof useOmnidrop>["orders"];
  getStoreDetails: ReturnType<typeof useMerchantOperations>["getStoreDetails"];
  language: "es" | "en";
  t: (key: string) => string;
}) {
  const sortedOrders = [...orders].sort((a, b) => b.createdAt - a.createdAt);
  return (
    <section aria-labelledby="admin-order-event-audit" className="flex flex-col gap-3">
      <div>
        <h3 id="admin-order-event-audit" className="text-base font-bold">
          {t("admin.orderEventsTitle")}
        </h3>
        <p className="text-xs text-muted-foreground">
          {t("admin.orderEventsDescription")}
        </p>
      </div>
      {sortedOrders.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
          {t("admin.noOrders")}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {sortedOrders.map((order) => {
            const events = [...(order.events ?? [])].sort(
              (a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp),
            );
            return (
              <li key={order.id}>
                <details className="rounded-xl border border-border bg-card">
                  <summary className="cursor-pointer list-none p-3">
                    <span className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <span className="block font-semibold">{order.id}</span>
                        <span className="text-xs text-muted-foreground">
                          {getStoreDetails(order.storeId)?.name ?? order.storeId}
                          {" · "}
                          {order.customer}
                        </span>
                      </span>
                      <span
                        className={`rounded-full px-2 py-1 text-[10px] font-bold ${
                          order.status === "cancelled"
                            ? "bg-destructive/10 text-destructive"
                            : "bg-secondary text-secondary-foreground"
                        }`}
                      >
                        {t(`status.${order.status}`)}
                      </span>
                    </span>
                  </summary>
                  {events.length === 0 ? (
                    <p className="border-t border-border p-3 text-xs text-muted-foreground">
                      {t("admin.noOrderEvents")}
                    </p>
                  ) : (
                    <ol className="flex flex-col gap-2 border-t border-border p-3">
                      {events.map((event, index) => (
                        <li
                          key={`${event.timestamp}-${event.status}-${index}`}
                          className="border-l-2 border-pi-violet-700/30 pl-3"
                        >
                          <p className="text-sm font-semibold">
                            {t(`admin.orderEvents.${event.status}`)}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {event.actor}
                            {" · "}
                            {new Date(event.timestamp).toLocaleString(
                              language === "es" ? "es-AR" : "en-US",
                            )}
                          </p>
                          {event.note && (
                            <p className="mt-1 text-xs text-muted-foreground">
                              {event.note}
                            </p>
                          )}
                        </li>
                      ))}
                    </ol>
                  )}
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function AdminViewSwitcher({
  mode,
  supportUsername,
  onChange,
  t,
}: {
  mode: AdminPreviewMode;
  supportUsername: string | null;
  onChange: (mode: AdminPreviewMode) => void;
  t: (key: string) => string;
}) {
  return (
    <div
      role="group"
      aria-label={t("admin.previewView")}
      className="flex flex-col gap-2"
    >
      <div className="grid grid-cols-3 gap-2">
        <Button
          type="button"
          size="sm"
          variant={mode === "owner" ? "default" : "outline"}
          onClick={() => onChange("owner")}
          className="h-auto flex-col gap-1 py-2 text-[11px]"
        >
          <ShieldCheck className="size-4" aria-hidden="true" />
          {ADMIN_ROLE_LABELS.owner}
        </Button>
        <Button
          type="button"
          size="sm"
          variant={mode === "moderator" ? "default" : "outline"}
          onClick={() => onChange("moderator")}
          className="h-auto flex-col gap-1 py-2 text-[11px]"
        >
          <Scale className="size-4" aria-hidden="true" />
          {ADMIN_ROLE_LABELS.moderator}
        </Button>
        <Button
          type="button"
          size="sm"
          variant={mode === "support" ? "default" : "outline"}
          onClick={() => onChange("support")}
          className="h-auto flex-col gap-1 py-2 text-[11px]"
        >
          <LifeBuoy className="size-4" aria-hidden="true" />
          {supportUsername ? `${ADMIN_ROLE_LABELS.support} (${supportUsername})` : ADMIN_ROLE_LABELS.support}
        </Button>
      </div>
      <p className="text-[11px] text-muted-foreground">
        {mode === "owner"
          ? "Propietario: acceso total y finanzas globales."
          : mode === "moderator"
            ? "Moderador Principal: incidentes críticos, apelaciones de grupos y pausas, y supervisión de tickets. Sin finanzas globales."
            : "Soporte: atiende y responde tickets operativos. Sin finanzas globales."}
        {" "}Roles de la demo: no son autorización real de servidor.
      </p>
    </div>
  );
}

function SupportPreview({
  incidents,
  promotions,
  getStoreDetails,
  language,
  t,
  supportUsername,
  orders,
  supportTickets,
  resolveSupportTicket,
  supportTicketsReady,
  setPromotionApproval,
  promotionsReady,
  role,
}: {
  incidents: ReturnType<typeof useRiderOperations>["incidents"];
  promotions: ReturnType<typeof useMerchantOperations>["promotions"];
  getStoreDetails: ReturnType<typeof useMerchantOperations>["getStoreDetails"];
  language: "es" | "en";
  t: (key: string) => string;
  supportUsername: string | null;
  orders: ReturnType<typeof useOmnidrop>["orders"];
  supportTickets: SupportTicket[];
  resolveSupportTicket: ReturnType<typeof useOmnidrop>["resolveSupportTicket"];
  supportTicketsReady: boolean;
  setPromotionApproval: ReturnType<typeof useMerchantOperations>["setPromotionApproval"];
  promotionsReady: boolean;
  role: AdminPreviewMode;
}) {
  return (
    <div className="flex flex-col gap-5">
      <header className="rounded-2xl border border-border bg-card p-4">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-primary">
          <LifeBuoy className="size-4" aria-hidden="true" />
          {ADMIN_ROLE_LABELS[role]}
        </p>
        <h2 className="mt-1 text-xl font-bold">
          {role === "moderator" ? "Centro de moderación" : t("admin.supportTitle")}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("admin.supportDescription")}
        </p>
        {supportUsername && (
          <p className="mt-2 text-xs text-muted-foreground">{supportUsername}</p>
        )}
      </header>

      <section aria-labelledby="admin-support-disputes" className="flex flex-col gap-3">
        <h3 id="admin-support-disputes" className="flex items-center gap-2 font-bold">
          <MessageSquare className="size-4 text-primary" aria-hidden="true" />
          {t("admin.supportDisputes")}
        </h3>
        {incidents.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
            {t("admin.noRiderIncidents")}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {incidents.map((incident) => (
              <li key={incident.id} className="rounded-xl border border-border bg-card p-3 text-sm">
                <p className="font-semibold">
                  {incident.type === "merchant_help"
                    ? t("admin.merchantHelp")
                    : t(`rider.incident${incident.type === "store_problem" ? "StoreProblem" : incident.type === "safety" ? "Safety" : "Cancellation"}`)}
                </p>
                {(incident.orderId || incident.storeId) && (
                  <p className="text-xs text-muted-foreground">
                    {incident.storeId &&
                      t("admin.incidentStore").replace(
                        "{store}",
                        getStoreDetails(incident.storeId)?.name ?? incident.storeId,
                      )}
                    {incident.storeId && incident.orderId ? " · " : ""}
                    {incident.orderId &&
                      t("admin.incidentOrder").replace("{id}", incident.orderId)}
                  </p>
                )}
                <p className="mt-1 text-xs text-muted-foreground">
                  {new Date(incident.createdAt).toLocaleString(
                    language === "es" ? "es-AR" : "en-US",
                  )}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <SupportTicketAudit
        tickets={supportTickets}
        resolveSupportTicket={resolveSupportTicket}
        getStoreDetails={getStoreDetails}
        language={language}
        t={t}
        ready={supportTicketsReady}
        role={role}
      />

      <OrderEventAudit
        orders={orders}
        getStoreDetails={getStoreDetails}
        language={language}
        t={t}
      />

      <PromotionReview
        promotions={promotions}
        getStoreDetails={getStoreDetails}
        setPromotionApproval={setPromotionApproval}
        ready={promotionsReady}
        t={t}
      />

      <section aria-labelledby="admin-support-order-audit" className="flex flex-col gap-3">
        <h3 id="admin-support-order-audit" className="font-bold">
          {t("admin.supportOrderAudit")}
        </h3>
        {orders.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
            {t("admin.noOrders")}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {orders.map((order) => (
              <li key={order.id} className="rounded-xl border border-border bg-card p-3">
                <p className="font-semibold">{order.id}</p>
                <p className="text-xs text-muted-foreground">
                  {getStoreDetails(order.storeId)?.name ?? order.storeId}
                  {" · "}
                  {t(`status.${order.status}`)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {new Date(order.createdAt).toLocaleString(
                    language === "es" ? "es-AR" : "en-US",
                  )}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function MetricCard({
  label,
  value,
  referenceValue,
  Icon,
}: {
  label: string;
  value: number;
  referenceValue: number;
  Icon: typeof Activity;
}) {
  return (
    <article className="rounded-2xl border border-border border-t-4 border-t-pi-gold-400 bg-card p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 text-xs font-semibold text-muted-foreground">{label}</p>
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-pi-violet-100 text-pi-violet-700">
          <Icon className="size-4" aria-hidden="true" />
        </span>
      </div>
      <p className="mt-2 whitespace-nowrap text-lg font-extrabold tabular-nums text-pi-violet-900 sm:text-xl">
        π {formatPi(value)}
      </p>
      <p className="mt-1 whitespace-nowrap text-xs tabular-nums text-muted-foreground">
        Ref. {formatPi(referenceValue)}
      </p>
    </article>
  );
}

const ONBOARDING_STATUS_LABELS: Record<OnboardingStatus, string> = {
  pending: "Pendiente de verificación",
  approved: "Aprobada",
  rejected: "Rechazada",
};

function OnboardingStatusBadge({ status }: { status: OnboardingStatus }) {
  const tone =
    status === "approved"
      ? "bg-pi-violet-100 text-pi-violet-700"
      : status === "rejected"
        ? "bg-destructive/10 text-destructive"
        : "bg-pi-gold-100 text-pi-gold-700";
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${tone}`}>
      {ONBOARDING_STATUS_LABELS[status]}
    </span>
  );
}

/**
 * Sign-up requests from the Merchant and Rider access screens (demo, stored
 * in this browser). Owner and Lead Moderator approve or reject; Support only
 * reads. Approving a store does not create an operating store in the demo.
 */
function OnboardingRequests({
  role,
  reviewer,
  language,
  onOpenRider,
}: {
  role: AdminPreviewMode;
  reviewer: string;
  language: string;
  onOpenRider: (application: RiderApplication) => void;
}) {
  const { t } = useTranslation();
  const { ready, storageError, merchantApplications, riderApplications, reviewApplication } =
    useOnboardingApplications();
  const canReview = role === "owner" || role === "moderator";
  const pendingCount = [...merchantApplications, ...riderApplications].filter(
    (application) => application.status === "pending",
  ).length;

  return (
    <section aria-labelledby="admin-onboarding" className="flex flex-col gap-3">
      <div>
        <h3 id="admin-onboarding" className="flex items-center gap-2 text-base font-bold">
          Solicitudes de alta
          {pendingCount > 0 && (
            <span className="rounded-full bg-pi-gold-100 px-2 py-0.5 text-xs font-bold text-pi-gold-700">
              {pendingCount} pendiente{pendingCount === 1 ? "" : "s"}
            </span>
          )}
        </h3>
        <p className="text-xs text-muted-foreground">
          Registros desde &quot;Registrarme&quot; en Comercio y Rider. Demo: datos guardados solo en este
          navegador, sin verificación real de documentos.
          {canReview ? "" : " Solo Propietario o Moderador Principal pueden aprobar."}
        </p>
      </div>
      {storageError && (
        <p role="alert" className="text-sm text-destructive">
          No se pudieron leer o guardar las solicitudes en este navegador.
        </p>
      )}
      {merchantApplications.length === 0 && riderApplications.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-3 text-sm text-muted-foreground">
          Todavía no hay solicitudes de alta.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {merchantApplications.map((application) => (
            <li key={application.id} className="rounded-xl border border-border bg-card p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-sm font-semibold">
                    <Building2 className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span className="truncate">{application.storeName}</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Comercio · {t(`customer.categories.${application.category}`)}
                  </p>
                </div>
                <OnboardingStatusBadge status={application.status} />
              </div>
              <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                <dt className="text-muted-foreground">Titular</dt>
                <dd>{application.ownerName} ({application.piUsername})</dd>
                <dt className="text-muted-foreground">Dirección</dt>
                <dd>{application.address}, {application.city}</dd>
                <dt className="text-muted-foreground">Contacto</dt>
                <dd className="break-all">{application.contact}</dd>
                <dt className="text-muted-foreground">Comisión</dt>
                <dd>
                  {application.commissionPercent}% aceptada el {formatDateTime(application.termsAcceptedAt, language)}
                </dd>
                <dt className="text-muted-foreground">Contrato</dt>
                <dd>
                  {application.contractVersion && application.signedAt !== undefined
                    ? `Acuerdo Marco v. ${application.contractVersion} · firmado por ${application.signatureName ?? "—"} el ${formatDateTime(application.signedAt, language)}`
                    : "Solicitud anterior a los contratos (sin firma)"}
                </dd>
                {application.reviewedAt !== null && (
                  <>
                    <dt className="text-muted-foreground">Revisión</dt>
                    <dd>
                      {application.reviewedBy} · {formatDateTime(application.reviewedAt, language)}
                    </dd>
                  </>
                )}
              </dl>
              {application.status === "approved" && (
                <p className="mt-2 text-xs text-muted-foreground">
                  Aprobado en la demo: el alta operativa con catálogo propio requiere backend (los locales
                  demo son fijos).
                </p>
              )}
              {canReview && application.status === "pending" && (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={!ready}
                    onClick={() => reviewApplication("merchant", application.id, "approved", reviewer)}
                  >
                    <CheckCircle2 className="size-4" aria-hidden="true" />
                    Aprobar local
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!ready}
                    onClick={() => reviewApplication("merchant", application.id, "rejected", reviewer)}
                  >
                    <X className="size-4" aria-hidden="true" />
                    Rechazar
                  </Button>
                </div>
              )}
            </li>
          ))}
          {riderApplications.map((application) => (
            <li key={application.id} className="rounded-xl border border-border bg-card p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-sm font-semibold">
                    <Bike className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span className="min-w-0 break-words">{application.fullName}</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Repartidor · {t(`rider.vehicles.${application.vehicle}`)} · {application.piUsername}
                  </p>
                </div>
                <OnboardingStatusBadge status={application.status} />
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                Contrato v. {application.contractVersion} firmado el {formatDateTime(application.signedAt, language)}
              </p>
              <div className={`mt-3 grid gap-2 ${canReview && application.status === "pending" ? "grid-cols-3" : "grid-cols-1"}`}>
                <Button type="button" size="sm" variant="outline" onClick={() => onOpenRider(application)}>
                  Ver ficha
                </Button>
                {canReview && application.status === "pending" && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      disabled={!ready}
                      onClick={() => reviewApplication("rider", application.id, "approved", reviewer)}
                    >
                      Aprobar alta
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!ready}
                      onClick={() => reviewApplication("rider", application.id, "rejected", reviewer)}
                    >
                      Rechazar
                    </Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Featured Placement requests from Merchant (optional advertising). Owner and
 * Lead Moderator approve or reject; the featured window starts on approval.
 * DEMO: nothing is charged; the payment method is only a preference.
 */
function PlacementRequests({ role, language }: { role: AdminPreviewMode; language: string }) {
  const { placementRequests, setPlacementApproval, getStoreDetails, ready } = useMerchantOperations();
  const canReview = role === "owner" || role === "moderator";
  const now = Date.now();
  const pendingCount = placementRequests.filter((request) => request.approval === "pending").length;
  return (
    <section aria-labelledby="admin-placements" className="flex flex-col gap-3">
      <div>
        <h3 id="admin-placements" className="flex items-center gap-2 text-base font-bold">
          Posicionamiento Destacado
          {pendingCount > 0 && (
            <span className="rounded-full bg-pi-gold-100 px-2 py-0.5 text-xs font-bold text-pi-gold-700">
              {pendingCount} pendiente{pendingCount === 1 ? "" : "s"}
            </span>
          )}
        </h3>
        <p className="text-xs text-muted-foreground">
          Publicidad opcional pedida desde Comercio. Al aprobar, el local aparece primero en Cliente hasta la fecha
          de fin. Demo: no se cobra; Pi o $OMNI es solo la preferencia de pago.
          {canReview ? "" : " Solo Propietario o Moderador Principal pueden aprobar."}
        </p>
      </div>
      {placementRequests.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-3 text-sm text-muted-foreground">
          Todavía no hay solicitudes de destacado.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {placementRequests.map((request) => {
            const store = getStoreDetails(request.storeId);
            const active = request.approval === "approved" && (request.featuredUntil ?? 0) > now;
            const label =
              request.approval === "pending"
                ? "Pendiente"
                : request.approval === "rejected"
                  ? "Rechazada"
                  : active
                    ? "Activa"
                    : "Finalizada";
            const tone =
              request.approval === "pending"
                ? "bg-pi-gold-100 text-pi-gold-700"
                : request.approval === "rejected"
                  ? "bg-destructive/10 text-destructive"
                  : active
                    ? "bg-pi-violet-100 text-pi-violet-700"
                    : "bg-muted text-muted-foreground";
            return (
              <li key={request.id} className="rounded-xl border border-border bg-card p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-sm font-semibold">
                      <Megaphone className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="truncate">{store?.name ?? request.storeId}</span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {request.days} días · preferencia de pago {request.paymentPreference === "pi" ? "Pi" : "$OMNI"} ·
                      pedida el {formatDateTime(request.createdAt, language)}
                    </p>
                    {request.featuredUntil !== null && (
                      <p className="text-xs text-muted-foreground">
                        Destacado hasta el {formatDateTime(request.featuredUntil, language)}
                      </p>
                    )}
                  </div>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${tone}`}>{label}</span>
                </div>
                {canReview && request.approval === "pending" && (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={!ready}
                      onClick={() => setPlacementApproval(request.id, "approved")}
                    >
                      <CheckCircle2 className="size-4" aria-hidden="true" />
                      Aprobar destacado
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!ready}
                      onClick={() => setPlacementApproval(request.id, "rejected")}
                    >
                      <X className="size-4" aria-hidden="true" />
                      Rechazar
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const RIDER_DOCUMENT_STATUS_LABELS: Record<RiderDocumentStatus, string> = {
  not_required: "No requerida · Bici",
  pending_review: "Pendiente de revisión",
  verified: "Documentación verificada ✓",
};

const RIDER_DOCUMENT_KIND_LABELS: Record<RiderDocumentKind, string> = {
  license: "Licencia de conducir",
  insurance: "Seguro y cédula del vehículo",
};

/**
 * Vehicle document check in the Rider file. Owner and Lead Moderator verify
 * pending documents; Support only reads. DEMO: only the file names, types and
 * sizes were recorded; the files themselves were not uploaded.
 */
function RiderDocumentReview({
  riderId,
  role,
  reviewer,
  language,
  hasApplication,
}: {
  riderId: string;
  role: AdminPreviewMode;
  reviewer: string;
  language: string;
  /** The rider signed up through "Registrarme" (shows a notice if no record). */
  hasApplication: boolean;
}) {
  const { riderDocuments, verifyRiderDocuments } = useRiderOperations();
  const [viewerMessage, setViewerMessage] = useState<string | null>(null);
  const record = riderDocuments[riderId];
  const canReview = role === "owner" || role === "moderator";

  /**
   * Opens a saved file in a new tab. The tab is opened right away (inside the
   * tap, so pop-up blockers allow it) and then pointed to a temporary URL of
   * the file read from this browser.
   */
  async function openDocument(fileId: string) {
    setViewerMessage(null);
    const viewer = window.open("", "_blank");
    try {
      const blob = await loadRiderDocumentFile(fileId);
      if (!blob) {
        viewer?.close();
        setViewerMessage("Este archivo no está guardado en este navegador (se adjuntó en otro dispositivo o se borraron los datos).");
        return;
      }
      const url = URL.createObjectURL(blob);
      if (viewer) viewer.location.href = url;
      else window.open(url, "_blank");
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      console.error("Could not open the document:", error);
      viewer?.close();
      setViewerMessage("No se pudo abrir el archivo en este navegador.");
    }
  }

  if (!record) {
    return hasApplication ? (
      <DetailBlock title="Documentación vehicular">
        <p className="text-xs text-muted-foreground">
          Este alta se registró antes de la carga de documentos: no hay archivos para revisar.
        </p>
      </DetailBlock>
    ) : null;
  }
  const tone =
    record.status === "verified"
      ? "bg-pi-violet-100 text-pi-violet-700"
      : record.status === "pending_review"
        ? "bg-pi-gold-100 text-pi-gold-700"
        : "bg-muted text-muted-foreground";
  return (
    <DetailBlock title="Documentación vehicular">
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">{vehicleLabel(record.vehicle)}</span>
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${tone}`}>
          {RIDER_DOCUMENT_STATUS_LABELS[record.status]}
        </span>
      </div>
      {record.documents.length > 0 && (
        <ul className="flex flex-col gap-2">
          {record.documents.map((document) => (
            <li
              key={`${document.kind}-${document.fileName}`}
              className="flex flex-col gap-2 rounded-xl border border-border p-3 text-sm"
            >
              <div>
                <p className="text-xs text-muted-foreground">{RIDER_DOCUMENT_KIND_LABELS[document.kind]}</p>
                <p className="break-all font-medium">{document.fileName}</p>
                <p className="text-xs text-muted-foreground">
                  {formatFileSize(document.sizeBytes)} · {formatDateTime(document.attachedAt, language)}
                </p>
              </div>
              {canReview &&
                (document.fileId ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void openDocument(document.fileId as string)}
                  >
                    <Eye className="size-4" aria-hidden="true" />
                    Ver documento
                  </Button>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Archivo no disponible: solo se registraron su nombre, tipo y tamaño.
                  </p>
                ))}
            </li>
          ))}
        </ul>
      )}
      {viewerMessage && (
        <p role="alert" className="mt-1 text-xs text-destructive">
          {viewerMessage}
        </p>
      )}
      {record.status === "verified" && record.verifiedAt !== null && (
        <p className="mt-1 text-xs text-muted-foreground">
          Verificada por {record.verifiedBy ?? "—"} el {formatDateTime(record.verifiedAt, language)}
        </p>
      )}
      {record.status === "pending_review" && canReview && (
        <Button
          type="button"
          size="sm"
          className="mt-2 w-full"
          onClick={() => verifyRiderDocuments(riderId, reviewer)}
        >
          <CheckCircle2 className="size-4" aria-hidden="true" />
          Verificar documentación
        </Button>
      )}
      {record.status === "pending_review" && !canReview && (
        <p className="mt-1 text-xs text-muted-foreground">
          Solo Propietario o Moderador Principal pueden ver los archivos y verificar la documentación.
        </p>
      )}
      <p className="mt-2 text-xs text-muted-foreground">
        Demo: los archivos se guardan solo en este navegador, no en un servidor. En producción la verificación se
        hace con Pi KYC y revisión documental.
      </p>
    </DetailBlock>
  );
}

function vehicleLabel(vehicle: RiderVehicle): string {
  return vehicle === "bike" ? "Bicicleta" : vehicle === "motorcycle" ? "Moto" : "Auto";
}

/** Sign-up documents and signed agreement, shown in the Rider file. */
function RiderOnboardingFile({
  application,
  language,
}: {
  application: RiderApplication;
  language: string;
}) {
  const { t } = useTranslation();
  const motorized = application.vehicle !== "bike";
  return (
    <DetailBlock title="Alta y contrato operativo">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">Registro por &quot;Registrarme&quot; (demo)</span>
        <OnboardingStatusBadge status={application.status} />
      </div>
      <dl className="divide-y divide-border">
      <DetailRow label="Nombre completo" value={application.fullName} />
      <DetailRow label="Usuario Pi" value={application.piUsername} />
      <DetailRow label="Vehículo" value={t(`rider.vehicles.${application.vehicle}`)} />
      <DetailRow label="Documento (declarado)" value={application.documentMasked} />
      <DetailRow
        label="Licencia de conducir"
        value={motorized ? (application.licenseConfirmed ? "Vigente (declarada)" : "Falta") : "No requerida (bicicleta)"}
      />
      <DetailRow
        label="Seguro resp. civil"
        value={motorized ? application.insurancePolicyNumber || "Falta" : "No requerido (bicicleta)"}
      />
      <DetailRow
        label="Contacto de emergencia"
        value={`${application.emergencyContactName} · ${application.emergencyContactPhone}`}
      />
      <DetailRow label="Contrato" value={`v. ${application.contractVersion}`} />
      <DetailRow label="Seguridad vial aceptada" value={formatDateTime(application.safetyAcceptedAt, language)} />
      <DetailRow
        label="Firma digital (nombre escrito)"
        value={`${application.signatureName} · ${formatDateTime(application.signedAt, language)}`}
      />
      {application.reviewedAt !== null && (
        <DetailRow
          label="Revisión"
          value={`${application.reviewedBy} · ${formatDateTime(application.reviewedAt, language)}`}
        />
      )}
      </dl>
      <p className="mt-2 text-xs text-muted-foreground">
        Demo: documentos declarados, no verificados. La firma es el nombre escrito con fecha y hora; no es una
        firma electrónica con validez legal.
      </p>
    </DetailBlock>
  );
}

export function ControlTowerView() {
  const {
    orders,
    supportTickets,
    resolveSupportTicket,
    omni,
    getOmniBalance,
    ready: omnidropReady,
  } = useOmnidrop();
  // Dashboard alert: emergencies, custody handovers and appeals still open.
  const criticalOpenTickets = supportTickets.filter(
    (ticket) =>
      (ticket.priority === "urgent" || ticket.appeal === true) &&
      getSupportTicketStatus(ticket) !== "resolved",
  ).length;
  const {
    products,
    promotions,
    getStoreDetails,
    ready: merchantOperationsReady,
    setPromotionApproval,
    isStoreClosed,
    getStorePause,
  } = useMerchantOperations();
  const { incidents, riderProfiles } = useRiderOperations();
  const { riderApplications } = useOnboardingApplications();
  const { language, t } = useTranslation();
  const {
    adminSupportUsername,
    ready: subAccountsReady,
    error: subAccountError,
    saveAdminSupport,
    adminPreviewMode,
    setAdminPreviewMode,
    previewAccess,
    setPreviewAccess,
  } = useSubAccounts();
  const {
    config,
    ready,
    storageError,
    updateConfig,
    isActorActive,
    setActorActive,
  } = usePlatformConfig();
  const [query, setQuery] = useState("");
  const [activeSection, setActiveSection] = useState<AdminSection>("dashboard");
  const [selectedActor, setSelectedActor] = useState<SupportActor | null>(null);
  const [supportUsernameInput, setSupportUsernameInput] = useState("");
  const [supportAccountSaved, setSupportAccountSaved] = useState<
    "saved" | "failed" | null
  >(null);

  useEffect(() => {
    if (subAccountsReady) {
      setSupportUsernameInput(adminSupportUsername ?? "");
    }
  }, [adminSupportUsername, subAccountsReady]);

  useEffect(() => {
    setActiveSection("dashboard");
    setSelectedActor(null);
  }, [adminPreviewMode]);

  const getFinancials = (order: Order) => calculateOrderFinancials(order, config, products);

  // Financial totals count delivered orders only: cancelled or in-progress
  // orders must not inflate GMV, commissions or settlements.
  const totals = useMemo(
    () =>
      orders.reduce(
        (sum, order) => {
          if (order.status !== "delivered") return sum;
          const row = calculateOrderFinancials(order, config, products);
          sum.gmv += row.productSubtotal;
          sum.commission += row.platformCommissionPi;
          sum.merchants += row.merchantNetPi;
          const performanceBonus = order.riderPerformanceBonusPi ?? 0;
          sum.riders += row.riderFeePi + performanceBonus;
          sum.riderBonuses += performanceBonus;
          return sum;
        },
        { gmv: 0, commission: 0, merchants: 0, riders: 0, riderBonuses: 0 },
      ),
    [orders, config, products],
  );
  const todayTotals = useMemo(() => {
    const now = new Date();
    const todayStart = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
    ).getTime();
    const tomorrowStart = todayStart + 24 * 60 * 60 * 1000;
    return orders.reduce(
      (sum, order) => {
        if (
          order.status !== "delivered" ||
          order.createdAt < todayStart ||
          order.createdAt >= tomorrowStart
        ) {
          return sum;
        }
        const row = calculateOrderFinancials(order, config, products);
        sum.gmv += row.productSubtotal;
        sum.commission += row.platformCommissionPi;
        return sum;
      },
      { gmv: 0, commission: 0 },
    );
  }, [orders, config, products]);
  // Main Moderator and Support never see global finances; only the Owner does.
  const isSupport = adminPreviewMode !== "owner";
  /** Commissions, Team (support account setup) and rider slots are for the Owner only. */
  const isOwnerOnlySection = (id: AdminSection) =>
    id === "finance" || id === "team" || id === "shifts";
  const canSeeSection = (id: AdminSection) =>
    !isSupport || !isOwnerOnlySection(id);
  const canSwitchAdminView =
    previewAccess?.module !== "admin" ||
    previewAccess.accessLevel !== "support";
  const sectionCards: {
    id: Exclude<AdminSection, "dashboard">;
    title: string;
    description: string;
    Icon: typeof Activity;
  }[] = [
    {
      id: "finance",
      title: t("admin.sectionFinance"),
      description: t("admin.sectionFinanceDescription"),
      Icon: CircleDollarSign,
    },
    {
      id: "actors",
      title: t("admin.sectionActors"),
      description: t("admin.sectionActorsDescription"),
      Icon: Building2,
    },
    {
      id: "audit",
      title: t("admin.sectionAudit"),
      description: t("admin.sectionAuditDescription"),
      Icon: Search,
    },
    {
      id: "team",
      title: t("admin.sectionTeam"),
      description: t("admin.sectionTeamDescription"),
      Icon: UserPlus,
    },
    {
      id: "audience",
      title: language === "es" ? "Audiencia y Demanda" : "Audience and demand",
      description:
        language === "es"
          ? "Clientes y demanda en totales, sin datos personales."
          : "Customers and demand as totals, no personal data.",
      Icon: Users,
    },
    {
      id: "shifts",
      title: language === "es" ? "Turnos y cupos" : "Shifts and slots",
      description:
        language === "es"
          ? "Cupos de riders por día, franja y zona."
          : "Rider slots by day, band and zone.",
      Icon: CalendarDays,
    },
  ];
  const sectionTitle =
    sectionCards.find(({ id }) => id === activeSection)?.title ??
    t("admin.dashboardTitle");

  const filteredOrders = orders.filter((order) => {
    const storeName = getStoreDetails(order.storeId)?.name ?? "";
    const haystack = `${order.id} ${order.customer} ${storeName} ${order.status}`;
    return haystack.toLowerCase().includes(query.trim().toLowerCase());
  });

  function updateNumber(
    field:
      | "platformCommissionPercent"
      | "riderBaseFeePi"
      | "riderBonusPerKmPi"
      | "piExchangeRate",
    rawValue: string,
  ) {
    if (rawValue.trim() === "") return;
    const value = Number(rawValue);
    if (Number.isFinite(value)) updateConfig({ [field]: value });
  }

  const actors: SupportActor[] = [
    ...STORES.flatMap((baseStore) => {
      const store = getStoreDetails(baseStore.id);
      return store ? [{
        id: store.id,
        name: store.name,
        type: "Comercio" as const,
        Icon: Building2,
      }] : [];
    }),
    ...DEMO_RIDERS.map((rider) => ({
      id: rider.id,
      name: rider.name,
      type: "Repartidor" as const,
      Icon: Bike,
    })),
    // Riders registered through "Registrarme" (not rejected).
    ...riderApplications
      .filter(
        (application) =>
          application.status !== "rejected" &&
          !DEMO_RIDERS.some((rider) => rider.id === application.riderId),
      )
      .map((application) => ({
        id: application.riderId,
        name: application.fullName,
        type: "Repartidor" as const,
        Icon: Bike,
      })),
  ];
  const onboardingReviewer = previewAccess?.username ?? ADMIN_ROLE_LABELS[adminPreviewMode];
  function getRiderApplication(riderId: string): RiderApplication | undefined {
    return riderApplications.find(
      (application) => application.riderId === riderId && application.status !== "rejected",
    );
  }

  function saveSupportAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const saved = saveAdminSupport(supportUsernameInput);
    setSupportAccountSaved(saved ? "saved" : "failed");
    if (saved && !supportUsernameInput.trim().startsWith("@")) {
      setSupportUsernameInput(`@${supportUsernameInput.trim()}`);
    }
  }

  return (
    // pb-24 keeps the fixed bottom navigation from covering the last content.
    <div className="mx-auto flex w-full max-w-md flex-col gap-5 pb-24">
      {activeSection === "dashboard" ? (
        <>
          <header className="flex items-start justify-between gap-3">
            <div>
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-primary">
                <ShieldCheck className="size-4" aria-hidden="true" />
                Torre de Control
              </p>
              <h2 className="mt-1 text-2xl font-bold">{t("admin.dashboardTitle")}</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {t("admin.dashboardDescription")}
              </p>
              {previewAccess?.module === "admin" && (
                <p className="mt-2 text-xs text-muted-foreground">
                  {previewAccess.username}
                </p>
              )}
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-xs font-medium">
              <Activity className="size-3.5 text-primary" aria-hidden="true" />
              Vista previa
            </span>
          </header>

          {canSwitchAdminView && (
            <AdminViewSwitcher
              mode={adminPreviewMode}
              supportUsername={adminSupportUsername}
              onChange={setAdminPreviewMode}
              t={t}
            />
          )}

          {previewAccess?.module === "admin" && (
            <Button
              type="button"
              variant="outline"
              className="w-fit"
              onClick={() => setPreviewAccess(null)}
            >
              {t("previewAccess.changeAccount")}
            </Button>
          )}

          {!isSupport && (
            <div className="grid grid-cols-2 gap-3">
              <MetricCard
                label={t("admin.gmvToday")}
                value={todayTotals.gmv}
                referenceValue={todayTotals.gmv * config.piExchangeRate}
                Icon={CircleDollarSign}
              />
              <MetricCard
                label={t("admin.netCommissionToday")}
                value={todayTotals.commission}
                referenceValue={todayTotals.commission * config.piExchangeRate}
                Icon={BadgePercent}
              />
            </div>
          )}

          <OperationalFunnel orders={orders} />

          <StaleReadyOrders orders={orders} role={adminPreviewMode} />

          {criticalOpenTickets > 0 && (
            <button
              type="button"
              onClick={() => setActiveSection("audit")}
              className="flex items-center justify-between gap-3 rounded-2xl border-2 border-destructive/50 bg-destructive/10 p-4 text-left text-destructive focus-visible:outline-2 focus-visible:outline-ring"
            >
              <span>
                <span className="block text-base font-bold">
                  🚨 {criticalOpenTickets} {criticalOpenTickets === 1 ? "urgente o apelación sin resolver" : "urgentes o apelaciones sin resolver"}
                </span>
                <span className="block text-xs">Emergencias, relevos de custodia y apelaciones de pausas o grupos. Tocá para ir a Auditoría.</span>
              </span>
              <ArrowLeft className="size-5 shrink-0 rotate-180" aria-hidden="true" />
            </button>
          )}

          <nav aria-label={t("admin.dashboardTitle")} className="grid grid-cols-2 gap-3">
            {sectionCards
              .filter(({ id }) => canSeeSection(id))
              .map(({ id, title, description, Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveSection(id)}
                  className="flex min-h-36 flex-col items-start rounded-2xl border border-border bg-card p-4 text-left shadow-sm transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <Icon className="size-5 text-primary" aria-hidden="true" />
                  <span className="mt-3 font-bold">{title}</span>
                  <span className="mt-1 text-xs text-muted-foreground">
                    {description}
                  </span>
                </button>
              ))}
          </nav>
        </>
      ) : (
        <>
          <Button
            type="button"
            variant="outline"
            className="w-fit"
            onClick={() => setActiveSection("dashboard")}
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            {t("admin.backToDashboard")}
          </Button>
          <header>
            <p className="text-xs font-semibold uppercase tracking-wide text-primary">
              Torre de Control
            </p>
            <h2 className="mt-1 text-xl font-bold">{sectionTitle}</h2>
          </header>

      {activeSection === "shifts" && !isSupport && <ShiftCapacityPanel />}

      {activeSection === "audience" && (
        <AudienceInsights orders={orders} omni={omni} getFinancials={getFinancials} />
      )}

      {activeSection === "team" && !isSupport && (
      <section
        aria-labelledby="admin-team"
        className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm"
      >
        <div>
          <h3 id="admin-team" className="flex items-center gap-2 font-bold">
            <UserPlus className="size-4 text-primary" aria-hidden="true" />
            {t("admin.teamTitle")}
          </h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("admin.teamDescription")}
          </p>
        </div>
        <form onSubmit={saveSupportAccount} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm font-medium">
            {t("admin.piUsername")}
            <input
              required
              type="text"
              autoComplete="off"
              maxLength={31}
              pattern="@?[A-Za-z0-9_]{3,30}"
              value={supportUsernameInput}
              onChange={(event) => {
                setSupportUsernameInput(event.target.value);
                setSupportAccountSaved(null);
              }}
              placeholder="@soporte"
              className="rounded-lg border border-border bg-background px-3 py-2"
            />
          </label>
          <p className="rounded-lg bg-secondary px-3 py-2 text-sm">
            {t("admin.supportRole")}
          </p>
          {supportAccountSaved === "failed" && (
            <p role="alert" className="text-sm text-destructive">
              {t("admin.accountSaveError")}
            </p>
          )}
          {supportAccountSaved === "saved" && adminSupportUsername && (
            <p role="status" className="text-sm text-muted-foreground">
              {t("admin.accountSaved").replace("{username}", adminSupportUsername)}
            </p>
          )}
          {subAccountError && (
            <p role="alert" className="text-sm text-destructive">
              {t("admin.accountSaveError")}
            </p>
          )}
          <Button type="submit" disabled={!subAccountsReady}>
            <UserPlus className="size-4" aria-hidden="true" />
            {t("admin.saveTeamAccount")}
          </Button>
        </form>
      </section>
      )}

      {activeSection === "finance" && !isSupport && (
        <>
      <BootstrapFundCard orders={orders} getFinancials={getFinancials} />

      {storageError && (
        <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {storageError}
        </p>
      )}

      <section aria-labelledby="admin-income" className="flex flex-col gap-3">
        <div>
          <h3 id="admin-income" className="text-base font-bold">
            Ingresos en tiempo real
          </h3>
          <p className="text-xs text-muted-foreground">
            Actualizado al cambiar pedidos o parámetros de plataforma.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <MetricCard
            label="GMV (productos)"
            value={totals.gmv}
            referenceValue={totals.gmv * config.piExchangeRate}
            Icon={CircleDollarSign}
          />
          <MetricCard
            label="Comisiones netas OmniDrop"
            value={totals.commission}
            referenceValue={totals.commission * config.piExchangeRate}
            Icon={BadgePercent}
          />
          <MetricCard
            label="Total a comercios"
            value={totals.merchants}
            referenceValue={totals.merchants * config.piExchangeRate}
            Icon={Building2}
          />
          <MetricCard
            label="Total a repartidores (incluye bonos)"
            value={totals.riders}
            referenceValue={totals.riders * config.piExchangeRate}
            Icon={Bike}
          />
          <MetricCard
            label={t("admin.riderPerformanceBonuses")}
            value={totals.riderBonuses}
            referenceValue={totals.riderBonuses * config.piExchangeRate}
            Icon={Activity}
          />
        </div>
        <p className="text-right text-xs text-muted-foreground">
          Tasa Pi: 1 Pi = {formatPi(config.piExchangeRate)} unidades de referencia
        </p>
      </section>

      <section aria-labelledby="admin-config" className="rounded-2xl border border-border bg-card p-4 shadow-sm">
        <div className="mb-4">
          <h3 id="admin-config" className="text-base font-bold">
            Motor dinámico de comisiones
          </h3>
          <p className="text-xs text-muted-foreground">
            Los cambios se guardan en este navegador y recalculan los importes al instante.
          </p>
        </div>
        <div className="flex flex-col gap-5">
          <label className="flex flex-col gap-2">
            <span className="flex items-center justify-between text-sm font-medium">
              <span>Comisión Plataforma OmniDrop</span>
              <span className="tabular-nums">{config.platformCommissionPercent}%</span>
            </span>
            <input
              type="range"
              min="0"
              max="100"
              step="0.5"
              value={config.platformCommissionPercent}
              disabled={!ready}
              onChange={(event) =>
                updateNumber("platformCommissionPercent", event.target.value)
              }
              className="w-full accent-primary"
              aria-label="Comisión Plataforma OmniDrop"
            />
          </label>

          <label className="flex items-center justify-between gap-3 text-sm font-medium">
            <span>Tarifa Base del Repartidor (Pi)</span>
            <input
              type="number"
              min="0"
              step="0.1"
              value={config.riderBaseFeePi}
              disabled={!ready}
              onChange={(event) => updateNumber("riderBaseFeePi", event.target.value)}
              className="w-24 rounded-lg border border-border bg-background px-2 py-1.5 text-right tabular-nums"
            />
          </label>

          <label className="flex items-center justify-between gap-3 text-sm font-medium">
            <span>Bono por Km (Pi)</span>
            <input
              type="number"
              min="0"
              step="0.1"
              value={config.riderBonusPerKmPi}
              disabled={!ready}
              onChange={(event) => updateNumber("riderBonusPerKmPi", event.target.value)}
              className="w-24 rounded-lg border border-border bg-background px-2 py-1.5 text-right tabular-nums"
            />
          </label>

          <label className="flex items-center justify-between gap-3 text-sm font-medium">
            <span>Tasa de cambio Pi (unidades de referencia)</span>
            <input
              type="number"
              min="0.000001"
              step="0.01"
              value={config.piExchangeRate}
              disabled={!ready}
              onChange={(event) => updateNumber("piExchangeRate", event.target.value)}
              className="w-24 rounded-lg border border-border bg-background px-2 py-1.5 text-right tabular-nums"
            />
          </label>
        </div>
      </section>
        </>
      )}

      {activeSection === "actors" && (
        <>
      {storageError && (
        <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {storageError}
        </p>
      )}
      <OnboardingRequests
        role={adminPreviewMode}
        reviewer={onboardingReviewer}
        language={language}
        onOpenRider={(application) =>
          setSelectedActor({
            id: application.riderId,
            name: application.fullName,
            type: "Repartidor",
            Icon: Bike,
          })
        }
      />
      <PlacementRequests role={adminPreviewMode} language={language} />
      <section aria-labelledby="admin-actors" className="flex flex-col gap-3">
        <div>
          <h3 id="admin-actors" className="text-base font-bold">
            Gestión de comercios y repartidores
          </h3>
          <p className="text-xs text-muted-foreground">
            Pausar un comercio impide nuevos pedidos; pausar todos los repartidores impide reclamar entregas.
          </p>
        </div>
        <ul className="flex flex-col gap-2">
          {actors.map(({ id, name, type, Icon }) => {
            const active = isActorActive(id);
            const riderProfile = riderProfiles[id];
            const riderVerified = Boolean(
              riderProfile &&
                riderProfile.agreementAcceptedAt !== null &&
                riderProfile.insurancePolicyNumber.trim(),
            );
            const riderApplication = type === "Repartidor" ? getRiderApplication(id) : undefined;
            return (
              <li
                key={id}
                className="flex items-center gap-3 rounded-xl border border-border bg-card p-3"
              >
                <button
                  type="button"
                  onClick={() => setSelectedActor({ id, name, type, Icon })}
                  aria-label={`Ver ficha de ${name}`}
                  className="flex min-w-0 flex-1 items-start gap-3 rounded-lg text-left hover:bg-secondary/60 focus-visible:outline-2 focus-visible:outline-ring"
                >
                <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-sm font-semibold underline-offset-2 hover:underline">{name}</span>
                  <span className="text-xs text-muted-foreground">{type}</span>
                  {type === "Comercio" && (isStoreClosed(id) || getStorePause(id)) && (
                    <span className="mt-1 block text-xs font-semibold text-pi-gold-700">
                      {isStoreClosed(id) ? "Cerrado por el comercio" : "Pausado por demanda"}
                    </span>
                  )}
                  {type === "Repartidor" && (
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {riderProfile && (
                        <>
                          {t("admin.riderVehicle")}:{" "}
                          {t(`rider.vehicles.${riderProfile.vehicle}`)}
                          {" · "}
                        </>
                      )}
                      {riderApplication?.vehicle === "bike"
                        ? "Contrato firmado · bicicleta, sin seguro requerido"
                        : t(
                            riderVerified
                              ? "admin.riderAgreementVerified"
                              : "admin.riderAgreementPending",
                          )}
                    </span>
                  )}
                  {riderApplication && (
                    <span className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                      Alta por registro:
                      <OnboardingStatusBadge status={riderApplication.status} />
                    </span>
                  )}
                  <span className="mt-1 block text-[11px] font-semibold text-primary">
                    Ver ficha
                  </span>
                </span>
                </button>
                <span className={active ? "text-xs text-primary" : "text-xs text-muted-foreground"}>
                  {active ? "Activo" : "Pausado"}
                </span>
                <Button
                  type="button"
                  variant={active ? "outline" : "default"}
                  size="sm"
                  disabled={!ready}
                  onClick={() => setActorActive(id, !active)}
                  aria-label={`${active ? "Pausar" : "Activar"} ${name}`}
                >
                  {active ? (
                    <Pause className="size-4" aria-hidden="true" />
                  ) : (
                    <Play className="size-4" aria-hidden="true" />
                  )}
                  <span className="sr-only">{active ? "Pausar" : "Activar"}</span>
                </Button>
              </li>
            );
          })}
        </ul>
      </section>
        </>
      )}

      {activeSection === "audit" && (
        isSupport ? (
          <SupportPreview
            incidents={incidents}
            promotions={promotions}
            getStoreDetails={getStoreDetails}
            language={language}
            t={t}
            supportUsername={previewAccess?.username ?? adminSupportUsername}
            orders={orders}
            supportTickets={supportTickets}
            resolveSupportTicket={resolveSupportTicket}
            supportTicketsReady={omnidropReady}
            setPromotionApproval={setPromotionApproval}
            promotionsReady={merchantOperationsReady}
            role={adminPreviewMode}
          />
        ) : (
          <>
      <section aria-labelledby="admin-rider-audit" className="flex flex-col gap-3">
        <div>
          <h3 id="admin-rider-audit" className="text-base font-bold">
            {t("admin.riderAuditTitle")}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t("admin.riderAuditDescription")}
          </p>
        </div>
        {incidents.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
            {t("admin.noRiderIncidents")}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {incidents.map((incident) => (
              <li
                key={incident.id}
                className="rounded-xl border border-border bg-card p-3 text-sm"
              >
                <p className="font-semibold">
                  {incident.type === "merchant_help"
                    ? t("admin.merchantHelp")
                    : t(`rider.incident${incident.type === "store_problem" ? "StoreProblem" : incident.type === "safety" ? "Safety" : "Cancellation"}`)}
                </p>
                {incident.storeId && (
                  <p className="text-xs text-muted-foreground">
                    {t("admin.incidentStore").replace(
                      "{store}",
                      getStoreDetails(incident.storeId)?.name ?? incident.storeId,
                    )}
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  {incident.orderId
                    ? t("admin.incidentOrder").replace("{id}", incident.orderId)
                    : t("rider.noIncidentOrder")}
                  {" · "}
                  {new Date(incident.createdAt).toLocaleString(
                    language === "es" ? "es-AR" : "en-US",
                  )}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="admin-audit" className="flex flex-col gap-3">
        <div>
          <h3 id="admin-audit" className="text-base font-bold">
            Auditoría de pedidos
          </h3>
          <p className="text-xs text-muted-foreground">
            Desglose de producto, comisión, pago a comercio y tarifa de reparto.
          </p>
        </div>
        <label className="relative block">
          <Search
            className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar ID, cliente, comercio o estado"
            className="w-full rounded-xl border border-border bg-card py-2.5 pl-9 pr-3 text-sm"
          />
        </label>
        {filteredOrders.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
            No se encontraron pedidos.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {filteredOrders.map((order) => (
              <li key={order.id}>
                <OrderCard
                  order={order}
                  footer={<OrderSettlement order={order} role="admin" />}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

          <SupportTicketAudit
            tickets={supportTickets}
            resolveSupportTicket={resolveSupportTicket}
            getStoreDetails={getStoreDetails}
            language={language}
            t={t}
            ready={omnidropReady}
            role={adminPreviewMode}
          />

          <OrderEventAudit
            orders={orders}
            getStoreDetails={getStoreDetails}
            language={language}
            t={t}
          />
          <PromotionReview
            promotions={promotions}
            getStoreDetails={getStoreDetails}
            setPromotionApproval={setPromotionApproval}
            ready={merchantOperationsReady}
            t={t}
          />
          </>
        )
      )}
        </>
      )}

      <Sheet
        open={selectedActor !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedActor(null);
        }}
      >
        <SheetContent
          side="bottom"
          closeLabel="Cerrar ficha"
          // Centered at the same phone width as Admin, also on desktop.
          className="mx-auto h-[90dvh] w-full max-w-md gap-0 overflow-y-auto rounded-t-3xl p-0"
        >
          {selectedActor && (
            <>
              <SheetHeader className="border-b border-border p-5 pr-14 text-left">
                <SheetTitle className="text-xl font-bold">{selectedActor.name}</SheetTitle>
                <SheetDescription>
                  {selectedActor.type === "Comercio" ? "Ficha del comercio" : "Ficha del repartidor"}
                  {isSupport ? " · vista Soporte (sin cifras de dinero)" : ""}
                </SheetDescription>
              </SheetHeader>
              <div className="p-4 pb-10">
                {selectedActor.type === "Comercio" ? (
                  <MerchantDetail
                    storeId={selectedActor.id}
                    orders={orders}
                    supportTickets={supportTickets}
                    promotions={promotions}
                    getStoreDetails={getStoreDetails}
                    getFinancials={getFinancials}
                    active={isActorActive(selectedActor.id)}
                    isSupport={isSupport}
                    language={language}
                  />
                ) : (
                  <div className="flex flex-col gap-4">
                    {(() => {
                      // Latest sign-up of this rider (newest first), rejected included.
                      const application = riderApplications.find(
                        (item) => item.riderId === selectedActor.id,
                      );
                      return application ? (
                        <RiderOnboardingFile application={application} language={language} />
                      ) : null;
                    })()}
                    <RiderDocumentReview
                      riderId={selectedActor.id}
                      role={adminPreviewMode}
                      reviewer={onboardingReviewer}
                      language={language}
                      hasApplication={riderApplications.some((item) => item.riderId === selectedActor.id)}
                    />
                    <RiderDetail
                      riderId={selectedActor.id}
                      orders={orders}
                      omni={omni}
                      getOmniBalance={getOmniBalance}
                      getFinancials={getFinancials}
                      active={isActorActive(selectedActor.id)}
                      isSupport={isSupport}
                      language={language}
                      registeredName={
                        riderApplications.find((item) => item.riderId === selectedActor.id)?.fullName
                      }
                    />
                  </div>
                )}
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      {/* Nueva barra de navegación inferior */}
      <nav
        aria-label="Admin Navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card pb-[env(safe-area-inset-bottom)]"
      >
        <ul
          className={`mx-auto grid gap-1 px-2 py-1.5 max-w-md ${
            isSupport ? "grid-cols-3" : "grid-cols-5"
          }`}
        >
          {(
            [
              { id: "dashboard", label: "Tablero", Icon: Activity },
              { id: "finance", label: "Comisiones", Icon: CircleDollarSign },
              { id: "actors", label: "Actores", Icon: Building2 },
              { id: "audit", label: "Auditoría", Icon: Search },
              { id: "team", label: "Equipo", Icon: UserPlus },
            ] satisfies { id: AdminSection; label: string; Icon: typeof Activity }[]
          )
            // Support sees neither Commissions nor Team, same as the dashboard cards.
            .filter(({ id }) => canSeeSection(id))
            .map(({ id, label, Icon }) => (
            <li key={id}>
              <button
                type="button"
                aria-current={activeSection === id ? "page" : undefined}
                onClick={() => setActiveSection(id)}
                className={`flex min-h-14 w-full flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-semibold ${
                  activeSection === id ? "bg-pi-violet-700 text-white" : "text-muted-foreground hover:bg-pi-violet-100"
                }`}
              >
                <Icon className="size-5" aria-hidden="true" />
                <span className="leading-none">{label}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

