"use client";

import React, { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Activity,
  ArrowLeft,
  BadgePercent,
  Bike,
  Building2,
  CheckCircle2,
  ChevronDown,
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
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { OrderCard } from "@/components/omnidrop/order-card";
import { OrderSettlement } from "@/components/omnidrop/order-settlement";
import { OlderOrders, useOrderHistory } from "@/components/omnidrop/order-history";
import {
  DEMO_RIDERS,
  DEMO_RIDER_PROFILES,
  formatPi,
  getRiderZoneName,
  getStore,
  RIDER_ZONES,
  RIDER_ZONE_CENTERS,
  SHIFT_BANDS,
  formatShiftRange,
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
import {
  RIDER_TIER_1_MAX_KM,
  RIDER_TIER_2_MAX_KM,
  calculateOrderFinancials,
  calculateRiderFee,
  treasuryBudget,
} from "@/lib/omnidrop/financials";
import {
  DEFAULT_TREASURY_BUDGET,
  usePlatformConfig,
  type PlatformConfig,
} from "@/contexts/platform-config-context";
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
  AD_SLOTS,
  getOfferAdDiscount,
  useMerchantOperations,
  type AdSlotId,
  type MerchantPromotionApproval,
} from "@/contexts/merchant-operations-context";
import {
  type AdminPreviewMode,
  useSubAccounts,
} from "@/contexts/subaccount-context";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { sessionAuthHeaders } from "@/lib/omnidrop/session-client";

/**
 * Demo mode = Pi preview mode (browser demo). Only then do simulated bases
 * (analytics history, shift pipeline, fleet, audit logs, chat history) add to
 * the real data. Authenticated in Pi Browser, /admin shows real data only.
 */
function useDemoMode(): boolean {
  return usePiAuth().previewMode;
}

/** Label for figures that include a simulated base. */
function simulatedBaseLabel(language: string): string {
  return language === "es" ? "Base simulada · Demo" : "Simulated base · Demo";
}

type SupportActor = {
  id: string;
  name: string;
  type: "Comercio" | "Repartidor";
  Icon: typeof Activity;
};

type AdminSection =
  | "dashboard"
  | "messages"
  | "finance"
  | "actors"
  | "audit"
  | "team"
  | "shifts"
  | "audience";

const WEEKEND_NIGHT_DAYS = [5, 6, 0];
const WEEKEND_NIGHT_BOOST = 2;

/**
 * Owner only: slots offered to riders per day, band and zone. Changes apply
 * at once to "Horarios disponibles" in Rider (same browser; demo data).
 */
function ShiftCapacityPanel() {
  const { t, language } = useTranslation();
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
  const bandName = (band: string) => language === "es"
    ? SHIFT_BANDS.find((item) => item.id === band)?.name ?? band
    : band.charAt(0).toUpperCase() + band.slice(1);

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
          {t("ui.controlTowerView.shiftAndQuotaManagement")}
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">
          {t("ui.controlTowerView.adjustHowManyRidersAreOfferedPer")}
        </p>
      </div>

      <div className="flex flex-col gap-2 rounded-xl bg-pi-violet-50 p-3 dark:bg-pi-violet-900/50">
        <p className="text-xs font-semibold text-pi-violet-900 dark:text-pi-violet-100">
          {t("ui.controlTowerView.rapidDemandReinforcement")}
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
            {WEEKEND_NIGHT_BOOST}{" "}{t("ui.controlTowerView.weekendNightQuotas")}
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
            {WEEKEND_NIGHT_BOOST}{" "}{t("ui.controlTowerView.weekendNightQuotas")}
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
          {t("ui.controlTowerView.returnToBaseQuotas")}
          {adjustedCount > 0 && ` (${adjustedCount} ajustados)`}
        </Button>
      </div>

      <div className="grid grid-cols-7 gap-1" role="group" aria-label={t("ui.controlTowerView.day")}>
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
      <div className="flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label={t("ui.controlTowerView.area")}>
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
                    {formatShiftRange(slot.startTime, slot.durationHours)}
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
                    <span className="font-semibold text-muted-foreground">{t("ui.controlTowerView.closed0Places")}</span>
                  ) : (
                    <>
                      <span className="font-semibold">{slot.reservedSlots}</span>{" "}{t("ui.controlTowerView.reserved")}{" "}
                      <span className="font-semibold text-pi-violet-700 dark:text-pi-violet-100">
                        {slot.availableSlots}
                      </span>{" "}
                      {t("ui.controlTowerView.free")}
                    </>
                  )}
                  {adjusted && (
                    <span className="text-muted-foreground">{" "}{t("ui.controlTowerView.base")}{" "}{slot.baseSlots}</span>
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
  const locale = language === "es" ? "es-AR" : language === "en" ? "en-US" : language;
  return new Date(timestamp).toLocaleString(locale, {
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
  const { t } = useTranslation();
  const { cancelOrder } = useOmnidrop();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (role === "support") {
    return (
      <p className="text-[11px] text-muted-foreground">
        {t("ui.controlTowerView.cancellationAndRefundsAreDoneByThe")}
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
            {t("ui.controlTowerView.confirmRefund")}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setConfirming(false)}>
            {t("ui.controlTowerView.back")}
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
          {t("ui.controlTowerView.cancelAndRefund")}{" "}{order.id}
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
  const { t } = useTranslation();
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
        {t("ui.controlTowerView.readyWithoutRiderMoreThan10Min")}{stale.length})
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
              {t("ui.controlTowerView.readyAgo")}{" "}{Math.floor((now - getReadySince(order)) / 60_000)} min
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

function OperationalFunnel({
  orders,
  last24h,
}: {
  orders: Order[];
  /** Delivered / cancelled in the last 24 h (simulated base + live), same as "Hoy". */
  last24h: { delivered: number; cancelled: number };
}) {
  const { t } = useTranslation();
  const now = Date.now();
  const demo = useDemoMode();
  // Demo: a few simulated orders moving right now, plus the live ones.
  const pipeline = demo
    ? demoLivePipeline(now)
    : { created: 0, preparing: 0, readyWithoutRider: 0, onTheWay: 0 };
  const stages = [
    { label: "Nuevos", count: pipeline.created + orders.filter((order) => order.status === "new").length },
    {
      label: "Preparando",
      count: pipeline.preparing + orders.filter((order) => order.status === "preparing").length,
    },
    {
      label: "Listos sin rider",
      count:
        pipeline.readyWithoutRider +
        orders.filter((order) => order.status === "ready" && !order.claimed).length,
    },
    {
      label: "En camino",
      count: pipeline.onTheWay + orders.filter((order) => order.status === "ready" && order.claimed).length,
    },
    { label: "Entregados hoy", count: last24h.delivered },
    { label: "Cancelados hoy", count: last24h.cancelled },
  ];
  return (
    <section aria-labelledby="admin-funnel" className="flex flex-col gap-2">
      <div>
        <h3 id="admin-funnel" className="flex items-center gap-2 text-base font-bold">
          <Activity className="size-4 text-primary" aria-hidden="true" />
          {t("ui.controlTowerView.liveOperationalFunnel")}
        </h3>
        <p className="text-xs text-muted-foreground">
          {t("ui.controlTowerView.ordersAtEveryStageNowOnThe")}{" "}
          {demo
            ? "Base simulada · Demo: incluye operación simulada del turno más los pedidos reales."
            : "Solo pedidos reales."}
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
  const { t } = useTranslation();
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
          {t("ui.controlTowerView.hearingAndLawsuitPrivacyProtected")}
        </h3>
        <p className="text-xs text-muted-foreground">
          {t("ui.controlTowerView.totalsAndPercentagesOnlyNoNamesAddresses")}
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
        <p className="text-sm font-bold">{t("ui.controlTowerView.ordersByArea")}{" "}{ACTIVE_CITY.name}</p>
        {placed.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t("ui.controlTowerView.thereAreNoOrdersYet")}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {zoneRows.map((row) => (
              <ShareBar key={row.label} label={row.label} count={row.count} total={placed.length} />
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4">
        <p className="text-sm font-bold">{t("ui.controlTowerView.peakTimeSlots")}</p>
        {placed.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t("ui.controlTowerView.thereAreNoOrdersYet")}</p>
        ) : (
          <>
            <ul className="flex flex-col gap-2">
              {bandRows.map((row) => (
                <ShareBar key={row.label} label={row.label} count={row.count} total={placed.length} />
              ))}
            </ul>
            {peak && (
              <p className="text-xs font-semibold text-pi-violet-700 dark:text-pi-violet-100">
                {t("ui.controlTowerView.peak")}{" "}{peak.label}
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
        {t("ui.controlTowerView.canceledExcludedFromTheseFiguresDemoData")}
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
  hideStats = false,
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
  /** Support role: no performance numbers, only operational data. */
  hideStats?: boolean;
  language: string;
}) {
  const { t } = useTranslation();
  const store = getStoreDetails(storeId);
  if (!store) return <p className="text-sm text-muted-foreground">{t("ui.controlTowerView.tradeNotFound")}</p>;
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
      <DetailBlock title={t("ui.controlTowerView.local")}>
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

      {!hideStats && (
      <div className="grid grid-cols-3 gap-2">
        <StatTile label="Entregados" value={String(delivered.length)} />
        <StatTile label="Cancelados" value={String(cancelled.length)} />
        <StatTile label="En curso" value={String(inProgress)} />
      </div>
      )}

      {!isSupport && (
        <div className="grid grid-cols-2 gap-2">
          <StatTile label="GMV total (productos)" value={`π ${formatPi(money.gmv)}`} />
          <StatTile label="Comisiones generadas" value={`π ${formatPi(money.commission)}`} />
          <StatTile label="Neto al comercio" value={`π ${formatPi(money.merchantNet)}`} hint="Cálculo local, sin liquidar" />
        </div>
      )}

      <DetailBlock title={`Promociones vigentes (${activePromotions.length})`}>
        {activePromotions.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t("ui.controlTowerView.noApprovedPromotions")}</p>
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
            {pendingPromotions.length}{" "}{t("ui.controlTowerView.pendingReviewS")}
          </p>
        )}
      </DetailBlock>

      <DetailBlock title={`${isSupport ? "Reclamos abiertos" : "Reclamos y tickets"} (${tickets.length})`}>
        {tickets.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t("ui.controlTowerView.noLinkedClaims")}</p>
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

// ---------------------------------------------------------------------------
// Period analytics (Hoy · 7d · 30d · 6m · 1a · Todo), shared by /admin and the
// merchant view so a store shows the same numbers in both places.
// Base history is SIMULATED and deterministic per store id (same numbers on
// every render and reload); real orders of this demo are added on top.
// ---------------------------------------------------------------------------

export type AnalyticsPeriod = "today" | "7d" | "30d" | "6m" | "1y" | "all";

const ANALYTICS_PERIODS: { id: AnalyticsPeriod; es: string; en: string }[] = [
  { id: "today", es: "Hoy", en: "Today" },
  { id: "7d", es: "7d", en: "7d" },
  { id: "30d", es: "30d", en: "30d" },
  { id: "6m", es: "6m", en: "6m" },
  { id: "1y", es: "1a", en: "1y" },
  { id: "all", es: "Todo", en: "All" },
];

const ANALYTICS_DAY_MS = 24 * 60 * 60 * 1000;
/** Months of simulated history behind "Todo". */
const DEMO_HISTORY_MONTHS = 24;
/** Share of a day's orders per 2-hour block (00-02 h … 22-24 h). */
const HOUR_BLOCK_WEIGHTS = [0.5, 0.2, 0.1, 0.3, 1, 2, 3.5, 2.5, 2, 2.5, 3.5, 2.5];
const HOUR_BLOCK_TOTAL = HOUR_BLOCK_WEIGHTS.reduce((sum, weight) => sum + weight, 0);

/** Y domain from 85 % of the lowest value to 110 % of the highest. */
const TIGHT_DOMAIN: [(dataMin: number) => number, (dataMax: number) => number] = [
  (dataMin) => Math.max(0, Math.floor(dataMin * 0.85)),
  (dataMax) => Math.ceil(dataMax * 1.1) || 1,
];

/** Stable pseudo-random number in [0, 1) for a text key (FNV-1a). */
function seededUnit(key: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) / 4294967296;
}

function localDayStart(time: number): number {
  const date = new Date(time);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

function dayKey(dayStart: number): string {
  const date = new Date(dayStart);
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

interface AnalyticsValues {
  delivered: number;
  cancelled: number;
  gmv: number;
  commission: number;
}

const EMPTY_VALUES: AnalyticsValues = { delivered: 0, cancelled: 0, gmv: 0, commission: 0 };

/** Simulated full day of one store (fractional; rounded per chart bucket). */
function demoStoreDay(storeId: string, dayStart: number, commissionPercent: number): AnalyticsValues {
  const now = Date.now();
  const monthsAgo = Math.max(0, (now - dayStart) / (30 * ANALYTICS_DAY_MS));
  if (monthsAgo > DEMO_HISTORY_MONTHS) return EMPTY_VALUES;
  const storeRate = 6 + 16 * seededUnit(`${storeId}:rate`);
  const ticket = 2.5 + 6 * seededUnit(`${storeId}:ticket`);
  const cancelRate = 0.03 + 0.05 * seededUnit(`${storeId}:cancel`);
  const weekday = new Date(dayStart).getDay();
  const weekdayFactor = weekday === 5 ? 1.15 : weekday === 6 ? 1.3 : weekday === 0 ? 1.2 : 1;
  const trend = Math.max(0.45, 1 - monthsAgo * 0.025);
  const noise = 0.8 + 0.4 * seededUnit(`${storeId}:${dayKey(dayStart)}`);
  const delivered = storeRate * weekdayFactor * trend * noise;
  const gmv = delivered * ticket * (0.9 + 0.2 * seededUnit(`${storeId}:${dayKey(dayStart)}:t`));
  return {
    delivered,
    cancelled: delivered * cancelRate,
    gmv,
    commission: (gmv * commissionPercent) / 100,
  };
}

/** Share of a day's activity between two times of that day (by hour-block weights). */
function dayShare(dayStart: number, from: number, to: number): number {
  let share = 0;
  for (let block = 0; block < 12; block += 1) {
    const blockStart = dayStart + block * 2 * 60 * 60 * 1000;
    const blockEnd = blockStart + 2 * 60 * 60 * 1000;
    const overlap = Math.max(0, Math.min(to, blockEnd) - Math.max(from, blockStart));
    share += (HOUR_BLOCK_WEIGHTS[block] / HOUR_BLOCK_TOTAL) * (overlap / (blockEnd - blockStart));
  }
  return share;
}

/** Simulated activity of some stores between two moments (only up to now). */
function demoValuesBetween(
  storeIds: readonly string[],
  from: number,
  to: number,
  commissionPercent: number,
): AnalyticsValues {
  const end = Math.min(to, Date.now());
  const total = { ...EMPTY_VALUES };
  for (let day = localDayStart(from); day < end; day += ANALYTICS_DAY_MS) {
    const dayStart = localDayStart(day + 2 * 60 * 60 * 1000);
    const share = dayShare(dayStart, Math.max(from, dayStart), Math.min(end, dayStart + ANALYTICS_DAY_MS));
    if (share <= 0) continue;
    for (const storeId of storeIds) {
      const values = demoStoreDay(storeId, dayStart, commissionPercent);
      total.delivered += values.delivered * share;
      total.cancelled += values.cancelled * share;
      total.gmv += values.gmv * share;
      total.commission += values.commission * share;
    }
  }
  return total;
}

interface AnalyticsBucket {
  label: string;
  from: number;
  to: number;
}

function analyticsBuckets(period: AnalyticsPeriod, now: number, locale: string): AnalyticsBucket[] {
  const today = localDayStart(now);
  const days = (count: number) =>
    Array.from({ length: count }, (_, index) => {
      const from = today - (count - 1 - index) * ANALYTICS_DAY_MS;
      return {
        label: new Date(from).toLocaleDateString(locale, count <= 7 ? { weekday: "short" } : { day: "numeric", month: "numeric" }),
        from,
        to: from + ANALYTICS_DAY_MS,
      };
    });
  const months = (count: number) =>
    Array.from({ length: count }, (_, index) => {
      const date = new Date(now);
      const from = new Date(date.getFullYear(), date.getMonth() - (count - 1 - index), 1).getTime();
      const to = new Date(date.getFullYear(), date.getMonth() - (count - 1 - index) + 1, 1).getTime();
      return {
        label: new Date(from).toLocaleDateString(locale, { month: "short", ...(count > 12 ? { year: "2-digit" } : {}) }),
        from,
        to,
      };
    });
  switch (period) {
    case "today": {
      // Last 24 hours in 2-hour blocks, so "Hoy" always shows the latest shift.
      const currentBlockEnd = Math.ceil(now / (2 * 60 * 60 * 1000)) * 2 * 60 * 60 * 1000;
      return Array.from({ length: 12 }, (_, index) => {
        const from = currentBlockEnd - (12 - index) * 2 * 60 * 60 * 1000;
        return {
          label: `${String(new Date(from).getHours()).padStart(2, "0")}h`,
          from,
          to: from + 2 * 60 * 60 * 1000,
        };
      });
    }
    case "7d":
      return days(7);
    case "30d":
      return days(30);
    case "6m": {
      // 26 weeks, Monday to Sunday.
      const monday = today - ((new Date(today).getDay() + 6) % 7) * ANALYTICS_DAY_MS;
      return Array.from({ length: 26 }, (_, index) => {
        const from = monday - (25 - index) * 7 * ANALYTICS_DAY_MS;
        return {
          label: new Date(from).toLocaleDateString(locale, { day: "numeric", month: "numeric" }),
          from,
          to: from + 7 * ANALYTICS_DAY_MS,
        };
      });
    }
    case "1y":
      return months(12);
    case "all":
      return months(DEMO_HISTORY_MONTHS);
  }
}

/**
 * Chart rows and totals for a period: simulated base history of the stores
 * plus the real orders of this demo (delivered and cancelled).
 */
export function buildPeriodAnalytics({
  storeIds,
  orders,
  period,
  commissionPercent,
  getFinancials,
  locale,
  includeBase = true,
}: {
  storeIds: readonly string[];
  orders: readonly Order[];
  period: AnalyticsPeriod;
  /** Add the simulated base history (demo mode only). */
  includeBase?: boolean;
  commissionPercent: number;
  getFinancials: (order: Order) => { productSubtotal: number; platformCommissionPi: number };
  locale: string;
}) {
  const now = Date.now();
  const stores = new Set(storeIds);
  const liveOrders = orders.filter((order) => stores.has(order.storeId));
  const rows = analyticsBuckets(period, now, locale).map((bucket) => {
    const base = includeBase
      ? demoValuesBetween(storeIds, bucket.from, bucket.to, commissionPercent)
      : { ...EMPTY_VALUES };
    const inBucket = liveOrders.filter((order) => order.createdAt >= bucket.from && order.createdAt < bucket.to);
    const live = inBucket.reduce(
      (sum, order) => {
        if (order.status === "cancelled") sum.cancelled += 1;
        if (order.status === "delivered") {
          const row = getFinancials(order);
          sum.delivered += 1;
          sum.gmv += row.productSubtotal;
          sum.commission += row.platformCommissionPi;
        }
        return sum;
      },
      { ...EMPTY_VALUES },
    );
    const gmv = Math.round((base.gmv + live.gmv) * 100) / 100;
    const commission = Math.round((base.commission + live.commission) * 100) / 100;
    return {
      label: bucket.label,
      entregados: Math.round(base.delivered) + live.delivered,
      cancelados: Math.round(base.cancelled) + live.cancelled,
      ventas: gmv,
      comision: commission,
      neto: Math.round((gmv - commission) * 100) / 100,
    };
  });
  const totals = rows.reduce(
    (sum, row) => ({
      delivered: sum.delivered + row.entregados,
      cancelled: sum.cancelled + row.cancelados,
      gmv: sum.gmv + row.ventas,
      commission: sum.commission + row.comision,
    }),
    { ...EMPTY_VALUES },
  );
  return { rows, totals };
}

/**
 * KPIs + bar chart (delivered vs cancelled) + line chart (sales and the
 * platform commission, or the merchant's net) for the chosen period.
 */
export function PeriodAnalyticsPanel({
  title,
  storeIds,
  orders,
  getFinancials,
  commissionPercent,
  audience,
  showMoney,
  language,
  defaultPeriod = "7d",
}: {
  title: string;
  storeIds: readonly string[];
  orders: readonly Order[];
  getFinancials: (order: Order) => { productSubtotal: number; platformCommissionPi: number };
  commissionPercent: number;
  /** "admin" shows the OmniDrop commission; "merchant" shows the store's net income. */
  audience: "admin" | "merchant";
  showMoney: boolean;
  language: string;
  defaultPeriod?: AnalyticsPeriod;
}) {
  const { t } = useTranslation();
  const [period, setPeriod] = useState<AnalyticsPeriod>(defaultPeriod);
  const demo = useDemoMode();
  const es = language === "es";
  const locale = es ? "es-AR" : "en-US";
  const { rows, totals } = buildPeriodAnalytics({
    storeIds,
    orders,
    period,
    commissionPercent,
    getFinancials,
    locale,
    includeBase: demo,
  });
  const secondLine = audience === "admin" ? "comision" : "neto";
  const secondLabel = audience === "admin" ? (t("ui.controlTowerView.omnidropCommission")) : t("ui.controlTowerView.netIncome");
  const secondTotal = audience === "admin" ? totals.commission : totals.gmv - totals.commission;

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-3">
      <div className="flex flex-col gap-2">
        <p className="flex flex-wrap items-center gap-2 text-sm font-bold">
          {title}
          {demo && (
            <span className="rounded-full bg-pi-gold-100 px-2 py-0.5 text-[10px] font-semibold text-pi-gold-700">
              {simulatedBaseLabel(language)}
            </span>
          )}
        </p>
        <div
          role="group"
          aria-label={t("ui.controlTowerView.analyticsPeriod")}
          className="grid grid-cols-6 gap-0.5 rounded-xl border border-border bg-pi-violet-50 p-0.5"
        >
          {ANALYTICS_PERIODS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={period === item.id}
              onClick={() => setPeriod(item.id)}
              className={`rounded-lg px-1 py-1 text-xs font-semibold transition-colors ${
                period === item.id ? "bg-pi-violet-700 text-white shadow-xs" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {es ? item.es : item.en}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {showMoney && <StatTile label={t("ui.controlTowerView.grossSales")} value={`π ${formatPi(totals.gmv)}`} />}
        <StatTile label={t("ui.controlTowerView.deliveredOrders")} value={totals.delivered.toLocaleString(locale)} />
        <StatTile label={t("ui.controlTowerView.cancelled")} value={totals.cancelled.toLocaleString(locale)} />
        {showMoney && <StatTile label={secondLabel} value={`π ${formatPi(secondTotal)}`} />}
      </div>

      <div>
        <p className="pb-1 text-xs font-semibold text-muted-foreground">{t("ui.controlTowerView.activity")}</p>
        <div className="h-44 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E1E8E5" />
              <XAxis dataKey="label" tick={{ fontSize: 9 }} interval="preserveStartEnd" minTickGap={8} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="entregados" name={t("ui.controlTowerView.delivered")} fill="#154036" radius={[3, 3, 0, 0]} />
              <Bar dataKey="cancelados" name={t("ui.controlTowerView.cancelled")} fill="#D69E4E" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div>
        <p className="pb-1 text-xs font-semibold text-muted-foreground">
          {showMoney ? (t("ui.controlTowerView.trend")) : t("ui.controlTowerView.deliveriesTrend")}
        </p>
        <div className="h-44 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={{ top: 4, right: 0, bottom: 0, left: -12 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E1E8E5" />
              <XAxis dataKey="label" tick={{ fontSize: 9 }} interval="preserveStartEnd" minTickGap={8} />
              {/* Own axis per line and a domain around the data, so no curve looks flat. */}
              <YAxis yAxisId="main" tick={{ fontSize: 10 }} width={44} domain={TIGHT_DOMAIN} />
              {showMoney && (
                <YAxis yAxisId="second" orientation="right" tick={{ fontSize: 10 }} width={36} domain={TIGHT_DOMAIN} />
              )}
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {showMoney ? (
                <>
                  <Line yAxisId="main" type="monotone" dataKey="ventas" name={t("ui.controlTowerView.sales")} stroke="#1E5649" strokeWidth={2.5} dot={false} />
                  <Line yAxisId="second" type="monotone" dataKey={secondLine} name={secondLabel} stroke="#8F5B1A" strokeWidth={2.5} dot={false} />
                </>
              ) : (
                <Line yAxisId="main" type="monotone" dataKey="entregados" name={t("ui.controlTowerView.delivered")} stroke="#1E5649" strokeWidth={2.5} dot={false} />
              )}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <p className="text-[11px] text-muted-foreground">
        {es
          ? demo
            ? "Incluye histórico base de demostración (simulado) más los pedidos reales de esta demo. Cálculo local, no es una liquidación."
            : "Solo pedidos reales. Cálculo local, no es una liquidación."
          : demo
            ? "Includes simulated demo base history plus the real orders of this demo. Local calculation, not a settlement."
            : "Real orders only. Local calculation, not a settlement."}
      </p>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Internal team messaging (demo, this browser): Soporte ↔ Moderador Principal
// and Moderador Principal ↔ Propietario. Support never writes to the Owner.
// ---------------------------------------------------------------------------

type InternalChannelId = "support-moderator" | "moderator-owner";

interface InternalMessage {
  id: string;
  from: AdminPreviewMode;
  text: string;
  at: number;
}

const INTERNAL_MESSAGES_STORAGE_KEY = "omnidrop_internal_messages";
const INTERNAL_MESSAGES_EVENT = "omnidrop-internal-messages";
const INTERNAL_MESSAGE_MAX_LENGTH = 500;

const INTERNAL_CHANNELS: Record<
  InternalChannelId,
  { title: string; members: AdminPreviewMode[] }
> = {
  "support-moderator": { title: "Soporte ↔ Moderador Principal", members: ["support", "moderator"] },
  "moderator-owner": { title: "Moderador Principal ↔ Propietario", members: ["moderator", "owner"] },
};

function readInternalMessages(): Record<InternalChannelId, InternalMessage[]> {
  const empty: Record<InternalChannelId, InternalMessage[]> = {
    "support-moderator": [],
    "moderator-owner": [],
  };
  try {
    const raw = window.localStorage.getItem(INTERNAL_MESSAGES_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (typeof parsed !== "object" || parsed === null) return empty;
    for (const channel of Object.keys(empty) as InternalChannelId[]) {
      const list = (parsed as Record<string, unknown>)[channel];
      if (!Array.isArray(list)) continue;
      empty[channel] = list.filter(
        (item): item is InternalMessage =>
          typeof item === "object" &&
          item !== null &&
          typeof (item as InternalMessage).id === "string" &&
          ["owner", "moderator", "support"].includes((item as InternalMessage).from) &&
          typeof (item as InternalMessage).text === "string" &&
          typeof (item as InternalMessage).at === "number",
      );
    }
    return empty;
  } catch {
    return empty;
  }
}

/** Adds a message if the sender belongs to the channel. Returns false otherwise. */
function postInternalMessage(channel: InternalChannelId, from: AdminPreviewMode, rawText: string): boolean {
  const text = rawText.trim().slice(0, INTERNAL_MESSAGE_MAX_LENGTH);
  if (!text || !INTERNAL_CHANNELS[channel].members.includes(from)) return false;
  try {
    const current = readInternalMessages();
    current[channel] = [
      ...current[channel],
      { id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, from, text, at: Date.now() },
    ].slice(-200);
    window.localStorage.setItem(INTERNAL_MESSAGES_STORAGE_KEY, JSON.stringify(current));
    window.dispatchEvent(new Event(INTERNAL_MESSAGES_EVENT));
    return true;
  } catch {
    return false;
  }
}

/** Live copy of the internal messages (same tab and other tabs). */
function useInternalMessages() {
  const [messages, setMessages] = useState<Record<InternalChannelId, InternalMessage[]>>({
    "support-moderator": [],
    "moderator-owner": [],
  });
  useEffect(() => {
    const load = () => setMessages(readInternalMessages());
    load();
    const onStorage = (event: StorageEvent) => {
      if (event.key === INTERNAL_MESSAGES_STORAGE_KEY || event.key === null) load();
    };
    window.addEventListener(INTERNAL_MESSAGES_EVENT, load);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(INTERNAL_MESSAGES_EVENT, load);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  return messages;
}

function InternalChannel({
  channel,
  role,
  language,
  readOnly = false,
}: {
  channel: InternalChannelId;
  role: AdminPreviewMode;
  language: string;
  readOnly?: boolean;
}) {
  const { t } = useTranslation();
  const messages = useInternalMessages()[channel];
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const info = INTERNAL_CHANNELS[channel];

  function send(event: FormEvent) {
    event.preventDefault();
    if (postInternalMessage(channel, role, draft)) {
      setDraft("");
      setError(null);
    } else {
      setError("No se pudo enviar el mensaje.");
    }
  }

  return (
    <section className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-3">
      <h3 className="flex items-center gap-2 text-base font-bold">
        <MessageSquare className="size-4 text-primary" aria-hidden="true" />
        {info.title}
      </h3>
      {readOnly && (
        <p className="text-xs text-muted-foreground">{t("ui.controlTowerView.monitoringReadOnlySupportReportsToThe")}</p>
      )}
      {messages.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("ui.controlTowerView.thereAreNoMessagesOnThisChannel")}</p>
      ) : (
        <ul className="flex max-h-80 flex-col gap-2 overflow-y-auto text-sm">
          {messages.map((message) => {
            const mine = message.from === role;
            return (
              <li
                key={message.id}
                className={`rounded-xl p-2.5 ${mine ? "ml-8 bg-pi-violet-700 text-white" : "mr-8 bg-secondary"}`}
              >
                <p className={`text-[11px] font-semibold ${mine ? "text-white/75" : "text-muted-foreground"}`}>
                  {ADMIN_ROLE_LABELS[message.from]} · {formatDateTime(message.at, language)}
                </p>
                <p className="whitespace-pre-wrap break-words">{message.text}</p>
              </li>
            );
          })}
        </ul>
      )}
      {!readOnly && (
        <form onSubmit={send} className="flex flex-col gap-2">
          <label className="sr-only" htmlFor={`internal-${channel}`}>
            {t("ui.controlTowerView.messageIn")}{" "}{info.title}
          </label>
          <textarea
            id={`internal-${channel}`}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            maxLength={INTERNAL_MESSAGE_MAX_LENGTH}
            rows={2}
            placeholder={t("ui.controlTowerView.writeAnInternalMessage")}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
          <Button type="submit" size="sm" disabled={!draft.trim()}>
            {t("ui.controlTowerView.sendAs")}{" "}{ADMIN_ROLE_LABELS[role]}
          </Button>
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
        </form>
      )}
    </section>
  );
}

/**
 * Team messaging by role: Support ↔ Moderator; Moderator ↔ Owner (and
 * Support); the Owner talks with the Moderator and only reads the support
 * channel as supervision.
 */
function InternalMessagesPanel({ role, language }: { role: AdminPreviewMode; language: string }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-muted-foreground">
        {t("ui.controlTowerView.internalChainSupportMainModeratorOwnerDemo")}
      </p>
      {role === "support" && <InternalChannel channel="support-moderator" role={role} language={language} />}
      {role === "moderator" && (
        <>
          <InternalChannel channel="moderator-owner" role={role} language={language} />
          <InternalChannel channel="support-moderator" role={role} language={language} />
        </>
      )}
      {role === "owner" && (
        <>
          <InternalChannel channel="moderator-owner" role={role} language={language} />
          <InternalChannel channel="support-moderator" role={role} language={language} readOnly />
        </>
      )}
    </div>
  );
}

/** Actors removed from the operation ("baja"), kept in this browser (demo). */
const ACTOR_OFFBOARDING_STORAGE_KEY = "omnidrop_actor_offboarding";
type ActorOffboarding = Record<string, { at: number; by: string }>;

function readActorOffboarding(): ActorOffboarding {
  try {
    const raw = window.localStorage.getItem(ACTOR_OFFBOARDING_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (typeof parsed !== "object" || parsed === null) return {};
    const result: ActorOffboarding = {};
    for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
      const item = value as { at?: unknown; by?: unknown } | null;
      if (item && typeof item.at === "number" && typeof item.by === "string") {
        result[id] = { at: item.at, by: item.by };
      }
    }
    return result;
  } catch {
    return {};
  }
}

// ---------------------------------------------------------------------------
// Full-screen operational chat with one store or rider.
// Thread = demo history (simulated, labelled) + the actor's support tickets
// with their answers + Admin notes sent without an open ticket.
// ---------------------------------------------------------------------------

interface ActorChatTarget {
  type: "merchant" | "rider";
  id: string;
  name: string;
}

interface ActorDirectMessage {
  id: string;
  at: number;
  author: string;
  text: string;
}

const ACTOR_DIRECT_MESSAGES_STORAGE_KEY = "omnidrop_actor_direct_messages";
const ACTOR_CHAT_MAX_LENGTH = 500;

function readActorDirectMessages(): Record<string, ActorDirectMessage[]> {
  try {
    const raw = window.localStorage.getItem(ACTOR_DIRECT_MESSAGES_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (typeof parsed !== "object" || parsed === null) return {};
    const result: Record<string, ActorDirectMessage[]> = {};
    for (const [key, list] of Object.entries(parsed as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue;
      result[key] = list.filter(
        (item): item is ActorDirectMessage =>
          typeof item === "object" &&
          item !== null &&
          typeof (item as ActorDirectMessage).id === "string" &&
          typeof (item as ActorDirectMessage).at === "number" &&
          typeof (item as ActorDirectMessage).author === "string" &&
          typeof (item as ActorDirectMessage).text === "string",
      );
    }
    return result;
  } catch {
    return {};
  }
}

/** Short simulated past conversation, stable per actor (shown as demo history). */
function demoChatHistory(target: ActorChatTarget) {
  const now = Date.now();
  const daysAgo = 2 + Math.floor(seededUnit(`${target.id}:chat`) * 5);
  const start = localDayStart(now) - daysAgo * ANALYTICS_DAY_MS + 10 * 60 * 60 * 1000;
  const lines =
    target.type === "merchant"
      ? [
          { side: "actor" as const, text: "Hola, ¿pueden confirmar si el horario de cierre del sábado quedó actualizado en la app?" },
          { side: "admin" as const, text: "Hola. Sí, quedó actualizado: el sábado cierran 23:30. Cualquier cambio lo podés hacer desde Tu local." },
          { side: "actor" as const, text: "Perfecto, gracias. También queríamos saber cuándo se revisa la promo de la semana." },
          { side: "admin" as const, text: "Se revisa dentro de las 24 h hábiles. Te avisamos por este canal." },
        ]
      : [
          { side: "actor" as const, text: "Hola, ayer tuve una demora en el retiro por un local con mucha demanda." },
          { side: "admin" as const, text: "Gracias por avisar. Quedó registrado y no afecta tu grupo semanal." },
          { side: "actor" as const, text: "Genial. ¿Puedo tomar un turno extra el viernes a la noche?" },
          { side: "admin" as const, text: "Sí, hay cupos disponibles en la franja nocturna. Reservalo desde Turnos." },
        ];
  return lines.map((line, index) => ({
    id: `demo-${target.id}-${index}`,
    at: start + index * 7 * 60 * 1000,
    side: line.side,
    author: line.side === "admin" ? "Soporte" : target.name,
    text: line.text,
    source: "demo" as const,
  }));
}

function ActorChatScreen({
  target,
  supportTickets,
  orders,
  role,
  language,
  active,
  onBack,
}: {
  target: ActorChatTarget;
  supportTickets: SupportTicket[];
  orders: Order[];
  role: AdminPreviewMode;
  language: string;
  active: boolean;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const { replySupportTicket } = useOmnidrop();
  const demo = useDemoMode();
  const [directMessages, setDirectMessages] = useState<Record<string, ActorDirectMessage[]>>({});
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const listRef = React.useRef<HTMLDivElement | null>(null);
  const actorKey = `${target.type}:${target.id}`;
  const author = ADMIN_ROLE_LABELS[role];

  useEffect(() => {
    setDirectMessages(readActorDirectMessages());
  }, []);

  const actorOrderIds = new Set(
    orders
      .filter((order) => (target.type === "merchant" ? order.storeId === target.id : order.riderId === target.id))
      .map((order) => order.id),
  );
  const tickets = supportTickets
    .filter((ticket) =>
      target.type === "merchant"
        ? ticket.storeId === target.id || (ticket.orderId !== undefined && actorOrderIds.has(ticket.orderId))
        : ticket.riderId === target.id || (ticket.orderId !== undefined && actorOrderIds.has(ticket.orderId)),
    )
    .sort((a, b) => b.createdAt - a.createdAt);
  const openTicket = tickets.find((ticket) => ticket.resolvedAt === undefined) ?? null;

  const lines = [
    ...(demo ? demoChatHistory(target) : []),
    ...tickets.flatMap((ticket) => [
      {
        id: ticket.id,
        at: ticket.createdAt,
        side: "actor" as const,
        author: target.name,
        text: `${ticket.issue}${ticket.details ? ` — ${ticket.details}` : ""}`,
        source: "ticket" as const,
      },
      ...(ticket.replies ?? []).map((reply) => ({
        id: reply.id,
        at: reply.at,
        side: "admin" as const,
        author: reply.author,
        text: reply.text,
        source: "ticket" as const,
      })),
    ]),
    ...(directMessages[actorKey] ?? []).map((message) => ({
      id: message.id,
      at: message.at,
      side: "admin" as const,
      author: message.author,
      text: message.text,
      source: "direct" as const,
    })),
  ].sort((a, b) => a.at - b.at);
  const lastDemoIndex = lines.reduce((last, line, index) => (line.source === "demo" ? index : last), -1);

  // Keep the newest message in view inside the conversation area.
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [lines.length]);

  function send(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim().slice(0, ACTOR_CHAT_MAX_LENGTH);
    if (!text) return;
    if (openTicket) {
      const result = replySupportTicket(openTicket.id, author, text);
      if (!result.ok) {
        setStatus(result.message ?? "No se pudo enviar el mensaje.");
        return;
      }
    } else {
      const next = {
        ...directMessages,
        [actorKey]: [
          ...(directMessages[actorKey] ?? []),
          { id: `direct-${Date.now()}`, at: Date.now(), author, text },
        ].slice(-200),
      };
      setDirectMessages(next);
      try {
        window.localStorage.setItem(ACTOR_DIRECT_MESSAGES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // It stays visible during this session.
      }
    }
    setDraft("");
    setStatus(null);
  }

  function escalate() {
    const ok = postInternalMessage(
      "support-moderator",
      "support",
      `Escalamiento: conversación con ${target.name} (${target.type === "merchant" ? "comercio" : "rider"} ${target.id})${
        openTicket ? `, ticket "${openTicket.issue}"` : ""
      }. ${draft.trim()}`,
    );
    setStatus(ok ? "Escalado al Moderador Principal (Mensajería interna)." : "No se pudo escalar.");
  }

  return (
    <div className="flex flex-col gap-3">
      <header className="flex items-start gap-3 rounded-2xl border border-border bg-card p-3">
        <Button type="button" variant="outline" size="sm" onClick={onBack} className="shrink-0">
          <ArrowLeft className="size-4" aria-hidden="true" />
          {t("ui.controlTowerView.back")}
        </Button>
        <div className="min-w-0 flex-1">
          <h2 className="break-words text-lg font-bold leading-tight">{target.name}</h2>
          <p className="text-xs text-muted-foreground">
            {target.type === "merchant" ? "Comercio" : "Rider"} · ID {target.id}
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${
            active ? "bg-pi-violet-100 text-pi-violet-700" : "bg-pi-gold-100 text-pi-gold-700"
          }`}
        >
          {active ? "Activo" : "Suspendido"}
        </span>
      </header>

      <div
        ref={listRef}
        role="log"
        aria-label={`Conversación con ${target.name}`}
        className="flex max-h-[58dvh] min-h-64 flex-col gap-2 overflow-y-auto rounded-2xl border border-border bg-secondary/40 p-3"
      >
        {lines.map((line, index) => {
          const admin = line.side === "admin";
          return (
            <React.Fragment key={line.id}>
              <div className={`flex ${admin ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm shadow-xs ${
                    admin ? "rounded-br-md bg-pi-violet-700 text-white" : "rounded-bl-md border border-border bg-card"
                  }`}
                >
                  <p className={`text-[11px] font-semibold ${admin ? "text-white/75" : "text-muted-foreground"}`}>
                    {line.author} · {formatDateTime(line.at, language)}
                    {line.source === "ticket" && !admin ? " · Ticket" : ""}
                  </p>
                  <p className="whitespace-pre-wrap break-words">{line.text}</p>
                </div>
              </div>
              {index === lastDemoIndex && (
                <p className="py-1 text-center text-[11px] text-muted-foreground">
                  {t("ui.controlTowerView.upToHereDemoHistorySimulated")}
                </p>
              )}
            </React.Fragment>
          );
        })}
      </div>

      <form onSubmit={send} className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-3">
        <label className="sr-only" htmlFor="actor-chat-input">
          {t("ui.controlTowerView.messageTo")}{" "}{target.name}
        </label>
        <div className="flex items-end gap-2">
          <textarea
            id="actor-chat-input"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            maxLength={ACTOR_CHAT_MAX_LENGTH}
            rows={2}
            placeholder={`Escribí un mensaje para ${target.name}`}
            className="min-w-0 flex-1 resize-none rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
          <Button type="submit" disabled={!draft.trim()} className="shrink-0">
            {t("ui.controlTowerView.send")}
          </Button>
        </div>
        <p className="text-[11px] text-muted-foreground">
          {openTicket
            ? `Se envía como respuesta al ticket "${openTicket.issue}": ${target.name} lo ve en su lista de tickets.`
            : `Sin ticket abierto: el mensaje queda registrado en /admin (${target.type === "merchant" ? "el comercio" : "el rider"} todavía no tiene bandeja de mensajes en su vista).`}
        </p>
        {role === "support" && (
          <Button type="button" variant="outline" size="sm" onClick={escalate}>
            {t("ui.controlTowerView.escalateToLeadModerator")}
          </Button>
        )}
        {status && (
          <p role="status" className="text-xs font-semibold text-primary">
            {status}
          </p>
        )}
      </form>
    </div>
  );
}

/** Approval stage shown in the store and rider files. */
type ApprovalStage = "pending" | "approved" | "paused" | "rejected" | "offboarded";

/**
 * Compact approval status + only the actions that make sense now:
 * pending → Approve / Reject; approved → ✓ badge + Pause;
 * paused or rejected → Reactivate (+ "Dar de baja"); offboarded → Reinstate.
 * Only the Owner and the Main Moderator act; Support sees the status.
 */
function ApprovalStatusActions({
  stage,
  approveLabel,
  approvedLabel,
  approvedMeta,
  canDecide,
  onApprove,
  onReject,
  onPause,
  onReactivate,
  onOffboard,
}: {
  stage: ApprovalStage;
  approveLabel: string;
  approvedLabel: string;
  approvedMeta?: string;
  canDecide: boolean;
  onApprove: () => void;
  onReject: () => void;
  onPause: () => void;
  onReactivate: () => void;
  onOffboard: (offboarded: boolean) => void;
}) {
  const { t } = useTranslation();
  const [confirmOffboard, setConfirmOffboard] = useState(false);
  const badge = {
    pending: { text: "Pendiente de aprobación", className: "border-pi-gold-400/60 bg-pi-gold-100 text-pi-gold-700" },
    approved: { text: `✓ ${approvedLabel}`, className: "border-emerald-200 bg-emerald-50 text-emerald-800" },
    paused: { text: "Pausado / suspendido", className: "border-pi-gold-400/60 bg-pi-gold-100 text-pi-gold-700" },
    rejected: { text: "Rechazado", className: "border-destructive/30 bg-destructive/10 text-destructive" },
    offboarded: { text: "Dado de baja", className: "border-destructive/30 bg-destructive/10 text-destructive" },
  }[stage];

  return (
    <div className="flex flex-col gap-2">
      <p className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${badge.className}`}>
        {badge.text}
        {stage === "approved" && approvedMeta && (
          <span className="block text-[11px] font-medium opacity-80">{approvedMeta}</span>
        )}
      </p>
      {!canDecide ? (
        <p className="text-xs text-muted-foreground">
          {t("ui.controlTowerView.approvePauseOrUnsubscribeIsDoneBy")}
        </p>
      ) : stage === "pending" ? (
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" onClick={onApprove} className="h-auto px-4 py-2.5">
            {approveLabel}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-auto border-destructive px-4 py-2.5 text-destructive hover:bg-destructive/10"
            onClick={onReject}
          >
            {t("ui.controlTowerView.reject")}
          </Button>
        </div>
      ) : stage === "approved" ? (
        <Button type="button" size="sm" variant="outline" className="w-fit" onClick={onPause}>
          <Pause className="size-4" aria-hidden="true" />
          {t("ui.controlTowerView.pause")}
        </Button>
      ) : stage === "offboarded" ? (
        <Button type="button" size="sm" variant="outline" className="w-fit" onClick={() => onOffboard(false)}>
          {t("ui.controlTowerView.reinstate")}
        </Button>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" onClick={onReactivate}>
            <Play className="size-4" aria-hidden="true" />
            {t("ui.controlTowerView.reactivate")}
          </Button>
          {confirmOffboard ? (
            <Button
              type="button"
              size="sm"
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => {
                setConfirmOffboard(false);
                onOffboard(true);
              }}
            >
              {t("ui.controlTowerView.confirmCancellation")}
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="border-destructive text-destructive hover:bg-destructive/10"
              onClick={() => setConfirmOffboard(true)}
            >
              {t("ui.controlTowerView.unsubscribe")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/** Admin decision on a store's legal/hygiene file, kept in this browser (demo). */
type MerchantComplianceStatus = "approved" | "paused" | "rejected";
interface MerchantComplianceRecord {
  status: MerchantComplianceStatus;
  at: number;
  by: string;
}
const MERCHANT_COMPLIANCE_STORAGE_KEY = "omnidrop_merchant_compliance";
const COMPLIANCE_LABELS: Record<MerchantComplianceStatus, string> = {
  approved: "Habilitación aprobada",
  paused: "Pausado por Admin",
  rejected: "Habilitación rechazada",
};

function readMerchantCompliance(): Record<string, MerchantComplianceRecord> {
  try {
    const raw = window.localStorage.getItem(MERCHANT_COMPLIANCE_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (typeof parsed !== "object" || parsed === null) return {};
    const result: Record<string, MerchantComplianceRecord> = {};
    for (const [storeId, value] of Object.entries(parsed as Record<string, unknown>)) {
      const item = value as Partial<MerchantComplianceRecord> | null;
      if (
        item &&
        (item.status === "approved" || item.status === "paused" || item.status === "rejected") &&
        typeof item.at === "number" &&
        typeof item.by === "string"
      ) {
        result[storeId] = { status: item.status, at: item.at, by: item.by };
      }
    }
    return result;
  } catch {
    return {};
  }
}

/**
 * Full-screen store file inside /admin: KPIs and charts from local orders,
 * legal/hygiene/KYC review and the conversation with the store (its support
 * tickets: the store sees the answers in its own ticket list).
 */
function MerchantFullPage({
  storeId,
  orders,
  supportTickets,
  promotions,
  getStoreDetails,
  getFinancials,
  active,
  role,
  language,
  commissionPercent,
  statusNote,
  onBack,
  onSetActive,
  onOpenChat,
  offboarded,
  onOffboard,
}: {
  storeId: string;
  orders: Order[];
  supportTickets: SupportTicket[];
  promotions: ReturnType<typeof useMerchantOperations>["promotions"];
  getStoreDetails: ReturnType<typeof useMerchantOperations>["getStoreDetails"];
  getFinancials: (order: Order) => OrderFinancials;
  active: boolean;
  role: AdminPreviewMode;
  language: string;
  /** Platform commission (%) used for the simulated base history. */
  commissionPercent: number;
  /** Closed or paused by the store itself, if so. */
  statusNote: string | null;
  onBack: () => void;
  onSetActive: (active: boolean) => void;
  /** Opens the full-screen chat with this store. */
  onOpenChat: () => void;
  /** Removed from the operation ("baja"). */
  offboarded: boolean;
  onOffboard: (offboarded: boolean) => void;
}) {
  const { t } = useTranslation();
  const [compliance, setCompliance] = useState<Record<string, MerchantComplianceRecord>>({});
  const [complianceMessage, setComplianceMessage] = useState<string | null>(null);
  useEffect(() => {
    setCompliance(readMerchantCompliance());
  }, []);

  const store = getStoreDetails(storeId);
  const showMoney = role === "owner";
  const canDecide = role !== "support";
  const reviewer = ADMIN_ROLE_LABELS[role];
  const storeOrders = orders.filter((order) => order.storeId === storeId);

  if (!store) {
    return (
      <div className="flex flex-col gap-3">
        <Button type="button" variant="outline" className="w-fit" onClick={onBack}>
          <ArrowLeft className="size-4" aria-hidden="true" />
          {t("ui.controlTowerView.returnToShops")}
        </Button>
        <p className="text-sm text-muted-foreground">{t("ui.controlTowerView.tradeNotFound")}</p>
      </div>
    );
  }

  const decision = compliance[storeId];
  function decide(status: MerchantComplianceStatus) {
    const next = { ...compliance, [storeId]: { status, at: Date.now(), by: reviewer } };
    setCompliance(next);
    try {
      window.localStorage.setItem(MERCHANT_COMPLIANCE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // The decision still applies to the store state below.
    }
    onSetActive(status === "approved");
    setComplianceMessage(
      status === "approved"
        ? "Habilitación aprobada: el comercio puede recibir pedidos."
        : status === "paused"
          ? "Comercio pausado: no recibe pedidos nuevos."
          : "Habilitación rechazada: el comercio queda pausado.",
    );
  }


  const documents = [
    { label: "Habilitación comercial municipal", value: "Sin archivo cargado (demo)" },
    { label: "Certificado de higiene / bromatología", value: "Sin archivo cargado (demo)" },
    { label: "Registro fiscal", value: "Sin archivo cargado (demo)" },
    { label: "KYC del titular", value: store.kycVerified ? "Verificado" : "Pendiente" },
  ];

  return (
    <div className="flex flex-col gap-4">
      <Button type="button" variant="outline" className="w-fit" onClick={onBack}>
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t("ui.controlTowerView.returnToShops")}
      </Button>

      <header className="flex flex-col gap-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-primary">{t("ui.controlTowerView.tradeCard")}</p>
        <h2 className="break-words text-2xl font-bold">{store.name}</h2>
        <p className="text-sm text-muted-foreground">{store.address}</p>
        <p className="flex flex-wrap items-center gap-1.5 text-xs">
          <span
            className={`rounded-full px-2 py-0.5 font-semibold ${
              active ? "bg-pi-violet-100 text-pi-violet-700" : "bg-pi-gold-100 text-pi-gold-700"
            }`}
          >
            {active ? "Activo" : "Pausado"}
          </span>
          {statusNote && (
            <span className="rounded-full bg-pi-gold-100 px-2 py-0.5 font-semibold text-pi-gold-700">
              {statusNote}
            </span>
          )}
          {decision && (
            <span className="rounded-full bg-secondary px-2 py-0.5 font-medium">
              {COMPLIANCE_LABELS[decision.status]} · {decision.by} · {formatDateTime(decision.at, language)}
            </span>
          )}
          {!showMoney && <span className="text-muted-foreground">{t("ui.controlTowerView.viewWithoutMoneyFigures")}</span>}
        </p>
        <Button
          type="button"
          onClick={onOpenChat}
          className="mt-2 w-full bg-pi-violet-700 text-white hover:bg-pi-violet-600"
        >
          <MessageSquare className="size-4" aria-hidden="true" />
          {t("ui.controlTowerView.openChatWithTheMerchant")}
        </Button>
      </header>

      {role !== "support" && (
      <PeriodAnalyticsPanel
        title={t("ui.controlTowerView.tradeAnalytics")}
        storeIds={[storeId]}
        orders={orders}
        getFinancials={getFinancials}
        commissionPercent={commissionPercent}
        audience="admin"
        showMoney={showMoney}
        language={language}
      />
      )}

      <section aria-labelledby="merchant-compliance" className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-3">
        <h3 id="merchant-compliance" className="text-base font-bold">{t("ui.controlTowerView.legalAuthorizationHygieneAndKYC")}</h3>
        <dl className="divide-y divide-border">
          {documents.map((item) => (
            <DetailRow key={item.label} label={item.label} value={item.value} />
          ))}
        </dl>
        <p className="rounded-lg bg-pi-gold-100 px-2 py-1.5 text-[11px] font-medium text-pi-violet-900">
          {t("ui.controlTowerView.demoUploadingTradeDocumentsDoesNotExist")}
        </p>
        <ApprovalStatusActions
          stage={
            offboarded
              ? "offboarded"
              : decision?.status === "rejected"
                ? "rejected"
                : decision?.status === "approved" && active
                  ? "approved"
                  : decision
                    ? "paused"
                    : "pending"
          }
          approveLabel="Aprobar habilitación"
          approvedLabel="Habilitación aprobada y vigente"
          approvedMeta={
            decision ? `Registrado en auditoría · ${decision.by} · ${formatDateTime(decision.at, language)}` : undefined
          }
          canDecide={canDecide}
          onApprove={() => decide("approved")}
          onReject={() => decide("rejected")}
          onPause={() => decide("paused")}
          onReactivate={() => decide("approved")}
          onOffboard={(next) => {
            onOffboard(next);
            setComplianceMessage(next ? "Comercio dado de baja: queda suspendido." : "Comercio reincorporado.");
          }}
        />
        {complianceMessage && (
          <p role="status" className="text-xs font-semibold text-primary">
            {complianceMessage}
          </p>
        )}
      </section>


      <section aria-labelledby="merchant-operations" className="flex flex-col gap-2">
        <h3 id="merchant-operations" className="text-base font-bold">{t("ui.controlTowerView.operationalDetail")}</h3>
        <MerchantDetail
          storeId={storeId}
          orders={orders}
          supportTickets={supportTickets}
          promotions={promotions}
          getStoreDetails={getStoreDetails}
          getFinancials={getFinancials}
          active={active}
          isSupport={!showMoney}
          hideStats={role === "support"}
          language={language}
        />
      </section>
    </div>
  );
}

/** Merit awards granted from /admin, kept in this browser (demo record). */
interface RiderAwardRecord {
  id: string;
  milestoneId: string;
  label: string;
  prize: string;
  at: number;
  by: string;
}
const RIDER_AWARDS_STORAGE_KEY = "omnidrop_rider_awards";
const WEEK_DAY_LABELS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const HOUR_MS = 60 * 60 * 1000;
const WEEKLY_HOURS_GOAL = 40;
const DELIVERY_MILESTONES = [
  { id: "deliveries-100", target: 100, prize: "Bono +50 $OMNI" },
  { id: "deliveries-500", target: 500, prize: "Insignia Rider Élite + prioridad de despacho" },
  { id: "deliveries-1000", target: 1000, prize: "Bono operativo 25 π (fondo de plataforma)" },
] as const;
const TIME_BANDS = [
  { label: "Mañana (6-12 h)", from: 6, to: 12 },
  { label: "Mediodía (12-16 h)", from: 12, to: 16 },
  { label: "Tarde (16-20 h)", from: 16, to: 20 },
  { label: "Noche (20-6 h)", from: 20, to: 30 },
] as const;

function readRiderAwards(): Record<string, RiderAwardRecord[]> {
  try {
    const raw = window.localStorage.getItem(RIDER_AWARDS_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (typeof parsed !== "object" || parsed === null) return {};
    const result: Record<string, RiderAwardRecord[]> = {};
    for (const [riderId, list] of Object.entries(parsed as Record<string, unknown>)) {
      if (!Array.isArray(list)) continue;
      result[riderId] = list.filter(
        (item): item is RiderAwardRecord =>
          typeof item === "object" &&
          item !== null &&
          typeof (item as RiderAwardRecord).id === "string" &&
          typeof (item as RiderAwardRecord).milestoneId === "string" &&
          typeof (item as RiderAwardRecord).label === "string" &&
          typeof (item as RiderAwardRecord).prize === "string" &&
          typeof (item as RiderAwardRecord).at === "number" &&
          typeof (item as RiderAwardRecord).by === "string",
      );
    }
    return result;
  } catch {
    return {};
  }
}

/** Monday 00:00 (local) of the week that contains `time`. */
function startOfWeek(time: number): number {
  const date = new Date(time);
  date.setHours(0, 0, 0, 0);
  const mondayOffset = (date.getDay() + 6) % 7;
  return date.getTime() - mondayOffset * 24 * HOUR_MS;
}

/** Hours of a session that fall inside [from, to). */
function overlapHours(startedAt: number, endedAt: number, from: number, to: number): number {
  return Math.max(0, Math.min(endedAt, to) - Math.max(startedAt, from)) / HOUR_MS;
}

// ---------------------------------------------------------------------------
// Simulated rider fleet and rider base history (deterministic per rider id).
// Fleet riders are for /admin visualisation only: they never take orders
// (checkout and claims accept only DEMO_RIDERS).
// ---------------------------------------------------------------------------

type RiderShiftProfileId = "fulltime" | "weekend" | "night" | "midday" | "partial";

/** Weekdays 0 = Monday … 6 = Sunday; hours from–to (local, same day). */
const RIDER_SHIFT_PROFILES: Record<
  RiderShiftProfileId,
  { label: string; days: number[]; from: number; to: number }
> = {
  fulltime: { label: "Turno completo L-V", days: [0, 1, 2, 3, 4], from: 9, to: 17 },
  weekend: { label: "Refuerzo fin de semana V-D", days: [4, 5, 6], from: 12, to: 22 },
  night: { label: "Turno nocturno L-S", days: [0, 1, 2, 3, 4, 5], from: 19, to: 24 },
  midday: { label: "Pico de mediodía L-V", days: [0, 1, 2, 3, 4], from: 11, to: 15 },
  partial: { label: "Turnos parciales Ma-Ju-Sá", days: [1, 3, 5], from: 16, to: 21 },
};

const DEMO_RIDER_FLEET: { id: string; name: string; vehicle: RiderVehicle; profile: RiderShiftProfileId }[] = [
  { id: "fleet-01", name: "Lucía Benítez", vehicle: "motorcycle", profile: "fulltime" },
  { id: "fleet-02", name: "Tomás Ferreyra", vehicle: "bike", profile: "midday" },
  { id: "fleet-03", name: "Valentina Sosa", vehicle: "motorcycle", profile: "night" },
  { id: "fleet-04", name: "Martín Acosta", vehicle: "car", profile: "weekend" },
  { id: "fleet-05", name: "Camila Duarte", vehicle: "bike", profile: "partial" },
  { id: "fleet-06", name: "Federico Ríos", vehicle: "motorcycle", profile: "fulltime" },
  { id: "fleet-07", name: "Agustina Peralta", vehicle: "bike", profile: "weekend" },
  { id: "fleet-08", name: "Nicolás Gómez", vehicle: "motorcycle", profile: "night" },
  { id: "fleet-09", name: "Sofía Medina", vehicle: "car", profile: "midday" },
  { id: "fleet-10", name: "Joaquín Herrera", vehicle: "bike", profile: "partial" },
];

/** Base shift profile of a rider with simulated history (demo riders and the fleet). */
function getRiderBaseProfile(riderId: string): RiderShiftProfileId | null {
  if (riderId === "rider-demo-001") return "fulltime";
  if (riderId === "rider-demo-002") return "weekend";
  return DEMO_RIDER_FLEET.find((rider) => rider.id === riderId)?.profile ?? null;
}

function isFleetRider(riderId: string): boolean {
  return DEMO_RIDER_FLEET.some((rider) => rider.id === riderId);
}

/** True when the profile has this rider on shift right now. */
function isOnProfileShift(profile: RiderShiftProfileId, now: number): boolean {
  const shape = RIDER_SHIFT_PROFILES[profile];
  const date = new Date(now);
  const weekday = (date.getDay() + 6) % 7;
  const hour = date.getHours();
  return shape.days.includes(weekday) && hour >= shape.from && hour < shape.to;
}

interface RiderBaseTotals {
  hours: number;
  deliveries: number;
  earnings: number;
}

/**
 * Simulated activity of a rider between two moments: worked hours follow the
 * profile (with a little day-to-day attendance), deliveries follow the pace.
 */
function riderBaseBetween(riderId: string, profile: RiderShiftProfileId, from: number, to: number): RiderBaseTotals {
  const shape = RIDER_SHIFT_PROFILES[profile];
  const now = Date.now();
  const end = Math.min(to, now);
  const hiredAt = localDayStart(now - (90 + 450 * seededUnit(`${riderId}:hired`)) * ANALYTICS_DAY_MS);
  const pace = 1.4 + 0.8 * seededUnit(`${riderId}:pace`);
  const feePerDelivery = 1.1 + 0.5 * seededUnit(`${riderId}:fee`);
  const totals: RiderBaseTotals = { hours: 0, deliveries: 0, earnings: 0 };
  for (let day = localDayStart(Math.max(from, hiredAt)); day < end; day += ANALYTICS_DAY_MS) {
    const dayStart = localDayStart(day + 2 * 60 * 60 * 1000);
    if (!shape.days.includes((new Date(dayStart).getDay() + 6) % 7)) continue;
    const attendance = 0.82 + 0.18 * seededUnit(`${riderId}:${dayKey(dayStart)}`);
    const shiftStart = dayStart + shape.from * 60 * 60 * 1000;
    const shiftEnd = dayStart + shape.to * 60 * 60 * 1000;
    const hours =
      (Math.max(0, Math.min(end, shiftEnd) - Math.max(from, shiftStart)) / (60 * 60 * 1000)) * attendance;
    totals.hours += hours;
    totals.deliveries += hours * pace;
    totals.earnings += hours * pace * feePerDelivery;
  }
  return {
    hours: totals.hours,
    deliveries: Math.round(totals.deliveries),
    earnings: Math.round(totals.earnings * 100) / 100,
  };
}

/** Average weekly hours per weekday (Mon…Sun) and per time band, from the profile. */
function riderBaseWeeklyShape(riderId: string, profile: RiderShiftProfileId) {
  const shape = RIDER_SHIFT_PROFILES[profile];
  const attendance = 0.91;
  const perDay = WEEK_DAY_LABELS.map((_, weekday) =>
    shape.days.includes(weekday) ? (shape.to - shape.from) * attendance : 0,
  );
  const perBand = TIME_BANDS.map((band) => {
    let hours = 0;
    for (let hour = shape.from; hour < shape.to; hour += 1) {
      if ((hour >= band.from && hour < band.to) || (band.to > 24 && hour < band.to - 24)) hours += 1;
    }
    return hours * shape.days.length * attendance;
  });
  const acceptance = 0.9 + 0.08 * seededUnit(`${riderId}:accept`);
  return { perDay, perBand, acceptance };
}

/** Simulated live pipeline for the funnel: a few orders moving right now. */
function demoLivePipeline(now: number) {
  const block = Math.floor(now / (30 * 60 * 1000));
  const hour = new Date(now).getHours();
  const busy = HOUR_BLOCK_WEIGHTS[Math.floor(hour / 2)] / Math.max(...HOUR_BLOCK_WEIGHTS);
  const pick = (key: string, min: number, max: number) =>
    min + Math.round((max - min) * busy * seededUnit(`pipeline:${block}:${key}`));
  return {
    created: pick("new", 0, 3),
    preparing: pick("preparing", 1, 4),
    readyWithoutRider: pick("ready", 0, 1),
    onTheWay: pick("road", 1, 4),
  };
}

/**
 * Full-screen rider file inside /admin: weekly and yearly KPIs, the weekly
 * connection pattern, merit milestones with awards, documents and chat.
 * The demo keeps one shift history on this device, shared by test riders.
 */
function RiderFullPage({
  riderId,
  name,
  orders,
  supportTickets,
  omni,
  getOmniBalance,
  getFinancials,
  active,
  role,
  language,
  reviewer,
  application,
  hasApplication,
  baseProfile,
  onBack,
  onOpenChat,
  onSetActive,
  offboarded,
  onOffboard,
}: {
  riderId: string;
  name: string;
  orders: Order[];
  supportTickets: SupportTicket[];
  omni: ReturnType<typeof useOmnidrop>["omni"];
  getOmniBalance: (roleKey: string) => number;
  getFinancials: (order: Order) => OrderFinancials;
  active: boolean;
  role: AdminPreviewMode;
  language: string;
  reviewer: string;
  application: RiderApplication | undefined;
  hasApplication: boolean;
  /** Simulated base history profile (demo riders and fleet), or null. */
  baseProfile: RiderShiftProfileId | null;
  onBack: () => void;
  /** Opens the full-screen chat with this rider. */
  onOpenChat: () => void;
  onSetActive: (active: boolean) => void;
  /** Removed from the operation ("baja"). */
  offboarded: boolean;
  onOffboard: (offboarded: boolean) => void;
}) {
  const { t } = useTranslation();
  const { reviewApplication } = useOnboardingApplications();
  const riderStage: ApprovalStage = offboarded
    ? "offboarded"
    : application?.status === "pending"
      ? "pending"
      : application?.status === "rejected"
        ? "rejected"
        : active
          ? "approved"
          : "paused";
  function reviewRider(status: "approved" | "rejected") {
    if (application) reviewApplication("rider", application.id, status, reviewer);
    onSetActive(status === "approved");
  }
  const { shiftSessions, connectedSince, isOnline, riderMetrics, getRiderGroupSummary } =
    useRiderOperations();
  const [awards, setAwards] = useState<Record<string, RiderAwardRecord[]>>({});
  const [awardMessage, setAwardMessage] = useState<string | null>(null);

  useEffect(() => {
    setAwards(readRiderAwards());
  }, []);

  const now = Date.now();
  const showMoney = role === "owner";
  const isOwner = role === "owner";
  const weekStart = startOfWeek(now);
  const yearStart = new Date(new Date(now).getFullYear(), 0, 1).getTime();

  // Deliveries and earnings of this rider (orders on this device).
  const riderOrders = orders.filter((order) => order.riderId === riderId);
  const delivered = riderOrders.filter((order) => order.status === "delivered");
  const deliveredAt = (order: Order) => order.deliveredAt ?? order.createdAt;
  const weekDelivered = delivered.filter((order) => deliveredAt(order) >= weekStart);
  const yearDelivered = delivered.filter((order) => deliveredAt(order) >= yearStart);
  const earnings = (list: Order[]) =>
    list.reduce(
      (sum, order) => sum + getFinancials(order).splitRiderPi + (order.riderPerformanceBonusPi ?? 0),
      0,
    );

  // Simulated base history (deterministic per rider), added to the live data.
  const base = baseProfile
    ? {
        today: riderBaseBetween(riderId, baseProfile, localDayStart(now), now),
        week: riderBaseBetween(riderId, baseProfile, weekStart, now),
        year: riderBaseBetween(riderId, baseProfile, yearStart, now),
        all: riderBaseBetween(riderId, baseProfile, 0, now),
        shape: riderBaseWeeklyShape(riderId, baseProfile),
      }
    : null;
  const todayDelivered = delivered.filter((order) => deliveredAt(order) >= localDayStart(now));
  const baseAccepted = base ? base.all.deliveries : 0;
  const baseRejected = base
    ? Math.round((base.all.deliveries * (1 - base.shape.acceptance)) / base.shape.acceptance)
    : 0;
  const deliveriesPerHour = base && base.all.hours > 0 ? base.all.deliveries / base.all.hours : 0;

  // Acceptance from the rider metrics (plus the base history).
  const metric = riderMetrics[riderId];
  const accepted = (metric?.accepted ?? 0) + baseAccepted;
  const rejected = (metric?.rejected ?? 0) + baseRejected;
  const acceptanceRate =
    accepted + rejected > 0 ? Math.round((accepted / (accepted + rejected)) * 100) : null;
  const groupSummary = getRiderGroupSummary(riderId, now);

  // Connection hours (shared demo shift history, plus the open session).
  const sessions = [
    ...shiftSessions,
    ...(isOnline && connectedSince !== null ? [{ startedAt: connectedSince, endedAt: now }] : []),
  ];
  const hoursIn = (from: number, to: number) =>
    sessions.reduce((sum, session) => sum + overlapHours(session.startedAt, session.endedAt, from, to), 0);
  const weekHours = hoursIn(weekStart, now) + (base?.week.hours ?? 0);
  const yearHours = hoursIn(yearStart, now) + (base?.year.hours ?? 0);

  // Weekly pattern: average hours per weekday over the weeks with history.
  const firstSession = sessions.reduce((min, session) => Math.min(min, session.startedAt), now);
  const weeksObserved = Math.max(1, Math.ceil((now - startOfWeek(firstSession)) / (7 * 24 * HOUR_MS)));
  const dayHours = WEEK_DAY_LABELS.map(() => 0);
  const bandHours: number[] = TIME_BANDS.map(() => 0);
  for (const session of sessions) {
    let cursor = session.startedAt;
    while (cursor < session.endedAt) {
      const hourEnd = Math.min(session.endedAt, Math.floor(cursor / HOUR_MS) * HOUR_MS + HOUR_MS);
      const hours = (hourEnd - cursor) / HOUR_MS;
      const date = new Date(cursor);
      dayHours[(date.getDay() + 6) % 7] += hours;
      const hour = date.getHours();
      const bandIndex = TIME_BANDS.findIndex(
        (band) => (hour >= band.from && hour < band.to) || (band.to > 24 && hour < band.to - 24),
      );
      if (bandIndex >= 0) bandHours[bandIndex] += hours;
      cursor = hourEnd;
    }
  }
  const deliveriesByDay = WEEK_DAY_LABELS.map(() => 0);
  for (const order of delivered) deliveriesByDay[(new Date(deliveredAt(order)).getDay() + 6) % 7] += 1;
  // Weekly averages: live sessions over the observed weeks + the base profile.
  const avgDayHours = dayHours.map((hours, index) => hours / weeksObserved + (base?.shape.perDay[index] ?? 0));
  const avgBandHours = bandHours.map((hours, index) => hours / weeksObserved + (base?.shape.perBand[index] ?? 0));
  const patternData = WEEK_DAY_LABELS.map((day, index) => ({
    day,
    horas: Math.round(avgDayHours[index] * 10) / 10,
    entregas:
      Math.round((deliveriesByDay[index] / weeksObserved + (base?.shape.perDay[index] ?? 0) * deliveriesPerHour) * 10) / 10,
  }));
  const avgWeeklyHours = avgDayHours.reduce((sum, hours) => sum + hours, 0);
  const totalPatternHours = avgWeeklyHours;
  const weekdayShare = avgWeeklyHours > 0 ? avgDayHours.slice(0, 5).reduce((a, b) => a + b, 0) / avgWeeklyHours : 0;
  const weekendShare = avgWeeklyHours > 0 ? (avgDayHours[4] + avgDayHours[5] + avgDayHours[6]) / avgWeeklyHours : 0;
  const topBand = avgBandHours.some((hours) => hours > 0)
    ? TIME_BANDS[avgBandHours.indexOf(Math.max(...avgBandHours))].label
    : null;
  const profileBadge =
    totalPatternHours === 0
      ? "Sin historial de conexión"
      : weekdayShare >= 0.7 && avgWeeklyHours >= 30
        ? `Turno completo L-V · ~${Math.round(avgWeeklyHours)} h/sem`
        : avgBandHours[3] >= avgWeeklyHours * 0.6
          ? `Turno nocturno · ~${Math.round(avgWeeklyHours)} h/sem`
        : weekendShare >= 0.6
          ? `Refuerzo fin de semana V-D · ~${Math.round(avgWeeklyHours)} h/sem`
          : `Turnos parciales · ~${Math.round(avgWeeklyHours * 10) / 10} h/sem`;

  // Milestones: deliveries (all time) and this week's hours.
  const riderAwards = awards[riderId] ?? [];
  const weekMilestoneId = `weekly-hours-${new Date(weekStart).toISOString().slice(0, 10)}`;
  const milestones = [
    ...DELIVERY_MILESTONES.map((item) => ({
      id: item.id,
      label: `${item.target.toLocaleString("es-AR")} entregas acumuladas`,
      current: delivered.length + (base?.all.deliveries ?? 0),
      target: item.target,
      unit: "entregas",
      prize: item.prize,
    })),
    {
      id: weekMilestoneId,
      label: `Meta semanal: ${WEEKLY_HOURS_GOAL} h conectado`,
      current: Math.round(weekHours * 10) / 10,
      target: WEEKLY_HOURS_GOAL,
      unit: "h",
      prize: "Bono +20 $OMNI de la semana",
    },
  ];

  function grantAward(milestone: (typeof milestones)[number]) {
    const record: RiderAwardRecord = {
      id: `${milestone.id}-${Date.now()}`,
      milestoneId: milestone.id,
      label: milestone.label,
      prize: milestone.prize,
      at: Date.now(),
      by: reviewer,
    };
    const next = { ...awards, [riderId]: [record, ...riderAwards] };
    setAwards(next);
    try {
      window.localStorage.setItem(RIDER_AWARDS_STORAGE_KEY, JSON.stringify(next));
      setAwardMessage(`Premio registrado: ${milestone.prize}.`);
    } catch {
      setAwardMessage("No se pudo guardar el premio en este navegador.");
    }
  }


  return (
    <div className="flex flex-col gap-4">
      <Button type="button" variant="outline" className="w-fit" onClick={onBack}>
        <ArrowLeft className="size-4" aria-hidden="true" />
        {t("ui.controlTowerView.returnToRiders")}
      </Button>

      <header className="flex flex-col gap-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-primary">{t("ui.controlTowerView.deliveryManSFile")}</p>
        <h2 className="break-words text-2xl font-bold">{name}</h2>
        <p className="flex flex-wrap items-center gap-1.5 text-xs">
          <span
            className={`rounded-full px-2 py-0.5 font-semibold ${
              active ? "bg-pi-violet-100 text-pi-violet-700" : "bg-pi-gold-100 text-pi-gold-700"
            }`}
          >
            {active ? "Activo" : "Pausado"}
          </span>
          <span className="rounded-full bg-pi-violet-900 px-2 py-0.5 font-semibold text-pi-gold-400">
            {profileBadge}
          </span>
          <span className="rounded-full bg-secondary px-2 py-0.5 font-medium">
            {t("ui.controlTowerView.group")}{" "}{groupSummary.group}
            {groupSummary.simulated ? " (forzado en demo)" : ""}
          </span>
          {!showMoney && <span className="text-muted-foreground">{t("ui.controlTowerView.viewWithoutMoneyFigures")}</span>}
        </p>
        <Button type="button" onClick={onOpenChat} className="mt-2 w-full bg-pi-violet-700 text-white hover:bg-pi-violet-600">
          <MessageSquare className="size-4" aria-hidden="true" />
          {t("ui.controlTowerView.openChatWithTheRider")}
        </Button>
      </header>

      {role !== "support" && (
      <>
      <section aria-labelledby="rider-kpis" className="flex flex-col gap-2">
        <h3 id="rider-kpis" className="text-base font-bold">{t("ui.controlTowerView.activityWeekAndYear")}</h3>
        <div className="grid grid-cols-2 gap-2">
          <StatTile label="Entregas hoy" value={String(todayDelivered.length + (base?.today.deliveries ?? 0))} />
          <StatTile label="Entregas esta semana" value={String(weekDelivered.length + (base?.week.deliveries ?? 0))} />
          <StatTile
            label={`Entregas ${new Date(now).getFullYear()}`}
            value={String(yearDelivered.length + (base?.year.deliveries ?? 0))}
          />
          <StatTile
            label="Aceptación"
            value={acceptanceRate === null ? "—" : `${acceptanceRate}%`}
            hint={`${accepted} aceptados · ${rejected} rechazos`}
          />
          <StatTile label="Horas esta semana" value={`${weekHours.toFixed(1)} h`} hint={`Año: ${yearHours.toFixed(1)} h`} />
          {showMoney && (
            <>
              <StatTile
                label="Ganancias esta semana"
                value={`π ${formatPi(earnings(weekDelivered) + (base?.week.earnings ?? 0))}`}
              />
              <StatTile
                label="Ganancias del año"
                value={`π ${formatPi(earnings(yearDelivered) + (base?.year.earnings ?? 0))}`}
                hint="Cálculo local, sin liquidar"
              />
            </>
          )}
        </div>
      </section>

      <section aria-labelledby="rider-pattern" className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-3">
        <h3 id="rider-pattern" className="text-base font-bold">{t("ui.controlTowerView.weeklyConnectionPattern")}</h3>
        <p className="text-xs text-muted-foreground">
          {t("ui.controlTowerView.averageHoursPerDayMonToSun")}{" "}{weeksObserved}{" "}{t("ui.controlTowerView.week")}{weeksObserved === 1 ? "" : "s"}{t("ui.controlTowerView.withHistoryAndDeliveriesPerDay")}{topBand ? ` Franja más frecuente: ${topBand}.` : ""}
        </p>
        <div className="h-48 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={patternData} margin={{ top: 4, right: 4, bottom: 0, left: -24 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E1E8E5" />
              <XAxis dataKey="day" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 10 }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="horas" name="Horas promedio" fill="#154036" radius={[4, 4, 0, 0]} />
              <Bar dataKey="entregas" name="Entregas" fill="#D69E4E" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
          {TIME_BANDS.map((band, index) => (
            <div key={band.label} className="flex justify-between gap-2">
              <dt className="text-muted-foreground">{band.label}</dt>
              <dd className="font-semibold tabular-nums">{avgBandHours[index].toFixed(1)}{" "}{t("ui.controlTowerView.hWeek")}</dd>
            </div>
          ))}
        </dl>
        <p className="text-[11px] text-muted-foreground">
          {base
            ? `Incluye historial base simulado (perfil "${RIDER_SHIFT_PROFILES[baseProfile ?? "partial"].label}") más la actividad real de esta demo.`
            : "Demo: el historial de turnos es uno solo en este dispositivo y lo comparten los riders de prueba; las entregas sí son de este rider."}
          {isFleetRider(riderId) ? " Flota simulada: este rider no toma pedidos en la demo." : ""}
        </p>
      </section>

      <section aria-labelledby="rider-milestones" className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-3">
        <h3 id="rider-milestones" className="text-base font-bold">{t("ui.controlTowerView.milestonesAndMeritAwards")}</h3>
        <ul className="flex flex-col gap-3">
          {milestones.map((milestone) => {
            const percent = Math.min(100, Math.round((milestone.current / milestone.target) * 100));
            const reached = milestone.current >= milestone.target;
            const granted = riderAwards.find((award) => award.milestoneId === milestone.id);
            return (
              <li key={milestone.id} className="flex flex-col gap-1">
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="font-semibold">{milestone.label}</span>
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    {milestone.current}/{milestone.target} {milestone.unit}
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label={milestone.label}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={percent}
                  className="h-2 overflow-hidden rounded-full bg-pi-violet-100"
                >
                  <div
                    className={`h-full rounded-full ${reached ? "bg-pi-gold-400" : "bg-pi-violet-700"}`}
                    style={{ width: `${percent}%` }}
                  />
                </div>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-muted-foreground">{t("ui.controlTowerView.award")}{" "}{milestone.prize}</span>
                  {granted ? (
                    <span className="shrink-0 font-semibold text-primary">
                      {t("ui.controlTowerView.awarded")}{" "}{formatDateTime(granted.at, language)}
                    </span>
                  ) : isOwner ? (
                    <Button
                      type="button"
                      size="sm"
                      variant={reached ? "default" : "outline"}
                      disabled={!reached}
                      onClick={() => grantAward(milestone)}
                      className="h-7 shrink-0 px-2 text-xs"
                    >
                      {t("ui.controlTowerView.awardPrize")}
                    </Button>
                  ) : (
                    <span className="shrink-0 text-muted-foreground">
                      {reached ? "Lo otorga el Propietario" : "En progreso"}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <p className="rounded-lg bg-pi-gold-100 px-2 py-1.5 text-[11px] font-medium text-pi-violet-900">
          {t("ui.controlTowerView.demoThePrizeIsRegisteredInThis")}
        </p>
        {awardMessage && (
          <p role="status" className="text-xs font-semibold text-primary">
            {awardMessage}
          </p>
        )}
        {riderAwards.length > 0 && (
          <div>
            <p className="pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t("ui.controlTowerView.awardsHistory")}
            </p>
            <ul className="flex flex-col gap-1 text-xs">
              {riderAwards.map((award) => (
                <li key={award.id}>
                  {award.prize} · {award.label} · {award.by} · {formatDateTime(award.at, language)}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      </>
      )}

      <section aria-labelledby="rider-approval" className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-3">
        <h3 id="rider-approval" className="text-base font-bold">{t("ui.controlTowerView.registrationAndAuthorization")}</h3>
        <ApprovalStatusActions
          stage={riderStage}
          approveLabel="Aprobar alta"
          approvedLabel="Alta aprobada y vigente"
          approvedMeta={
            application?.reviewedAt && application.reviewedBy
              ? `Registrado en auditoría · ${application.reviewedBy} · ${formatDateTime(application.reviewedAt, language)}`
              : application
                ? undefined
                : isFleetRider(riderId)
                  ? "Flota simulada de la demo"
                  : "Rider de la operación demo"
          }
          canDecide={role !== "support"}
          onApprove={() => reviewRider("approved")}
          onReject={() => reviewRider("rejected")}
          onPause={() => onSetActive(false)}
          onReactivate={() => (application?.status === "rejected" ? reviewRider("approved") : onSetActive(true))}
          onOffboard={onOffboard}
        />
      </section>

      <section aria-labelledby="rider-documents" className="flex flex-col gap-2">
        <h3 id="rider-documents" className="text-base font-bold">{t("ui.controlTowerView.documentationAndSecurity")}</h3>
        {application && <RiderOnboardingFile application={application} language={language} />}
        <RiderDocumentReview
          riderId={riderId}
          role={role}
          reviewer={reviewer}
          language={language}
          hasApplication={hasApplication}
        />
      </section>


      <section aria-labelledby="rider-operations" className="flex flex-col gap-2">
        <h3 id="rider-operations" className="text-base font-bold">{t("ui.controlTowerView.operationalDetail")}</h3>
        <RiderDetail
          riderId={riderId}
          orders={orders}
          omni={omni}
          getOmniBalance={getOmniBalance}
          getFinancials={getFinancials}
          active={active}
          isSupport={!showMoney}
          language={language}
          registeredName={application?.fullName ?? (isFleetRider(riderId) ? name : undefined)}
          hideStats={role === "support"}
        />
      </section>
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
  hideStats = false,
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
  /** Support role: no group score or performance numbers. */
  hideStats?: boolean;
}) {
  const { t } = useTranslation();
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
  if (!rider) return <p className="text-sm text-muted-foreground">{t("ui.controlTowerView.deliveryManNotFound")}</p>;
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
      <DetailBlock title={t("ui.controlTowerView.profile")}>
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

      <DetailBlock title={t("ui.controlTowerView.shiftAndZoneSharedDemo")}>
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
          {t("ui.controlTowerView.theDemoSavesASingleTurnIn")}
        </p>
        {paused && pauseReason && (
          <p className="text-[11px] font-semibold text-pi-gold-700">{t("ui.controlTowerView.reasonForPause")}{" "}{pauseReason}</p>
        )}
      </DetailBlock>

      {!hideStats && (
      <DetailBlock title={t("ui.controlTowerView.weeklyGroupAndCompliance")}>
        <div className="flex items-center justify-between gap-3 py-1">
          <span className="text-sm text-muted-foreground">{t("ui.controlTowerView.currentGroup")}</span>
          <span className="rounded-full bg-pi-violet-700 px-3 py-1 text-sm font-bold text-white">
            {t("ui.controlTowerView.group")}{" "}{groupSummary.group}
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
            {t("ui.controlTowerView.calculatedGroup")}{" "}{groupSummary.computedGroup}{t("ui.controlTowerView.theGroupShownIsADemoSimulation")}
          </p>
        )}
        <p className="text-[11px] text-muted-foreground">
          {t("ui.controlTowerView.localCalculationAcceptance60Compliance40Up")}
        </p>
        {demoMode && (
          <label className="mt-2 flex items-center justify-between gap-3 rounded-xl border border-dashed border-border px-3 py-2 text-xs">
            <span>{t("ui.controlTowerView.simulateGroupDemo")}</span>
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
              <option value="">{t("ui.controlTowerView.calculated")}</option>
              {[1, 2, 3, 4, 5, 6].map((group) => (
                <option key={group} value={group}>
                  {t("ui.controlTowerView.group")}{" "}{group}
                </option>
              ))}
            </select>
          </label>
        )}
      </DetailBlock>
      )}

      <DetailBlock title={`Revisiones de cuenta (${accountReviews.length})`}>
        {accountReviews.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t("ui.controlTowerView.noAlertsOrReviews")}</p>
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

      {!hideStats && (
      <div className="grid grid-cols-3 gap-2">
        <StatTile label="Entregas" value={String(delivered.length)} />
        <StatTile label="En curso" value={String(current.length)} />
        <StatTile label="Liberados" value={String(releases.length)} />
      </div>
      )}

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
          <p className="text-xs text-muted-foreground">{t("ui.controlTowerView.didNotReleaseOrders")}</p>
        ) : (
          <ul className="flex flex-col gap-2 text-sm">
            {releases.map((item) => (
              <li key={`${item.orderId}-${item.releasedAt}`} className="flex flex-col">
                <span className="font-medium">{t("ui.controlTowerView.order")}{" "}{item.orderId}</span>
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
          <p className="text-xs text-muted-foreground">{t("ui.controlTowerView.withoutIncidentsInYourOrders")}</p>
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
                  {t("ui.controlTowerView.order")}{" "}{incident.orderId} · {formatDateTime(incident.createdAt, language)}
                </span>
              </li>
            ))}
          </ul>
        )}
        {unattributed > 0 && (
          <p className="text-[11px] text-muted-foreground">
            {unattributed}{" "}{t("ui.controlTowerView.unorderedIncidentSCannotBeAttributedTo")}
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
  canReview,
}: {
  promotions: ReturnType<typeof useMerchantOperations>["promotions"];
  getStoreDetails: ReturnType<typeof useMerchantOperations>["getStoreDetails"];
  setPromotionApproval: ReturnType<typeof useMerchantOperations>["setPromotionApproval"];
  ready: boolean;
  t: (key: string) => string;
  /** Owner and Main Moderator; Support only sees the status. */
  canReview: boolean;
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
              {promotion.approval === "pending" && !canReview && (
                <p className="text-xs text-muted-foreground">
                  {t("ui.controlTowerView.approvalIsMadeByTheMainModerator")}
                </p>
              )}
              {promotion.approval === "pending" && canReview && (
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

/** Delivered orders and money of the Comisiones tab (real, or real + demo base). */
interface FinanceTotals {
  delivered: number;
  gmv: number;
  commission: number;
  merchants: number;
  riders: number;
  riderBonuses: number;
}

/**
 * Owner only: OmniDrop treasury. The whole commission goes to OmniDrop; the
 * three items are an orientative internal budget the Owner sets freely
 * (support and moderation are hired at a fixed rate or per ticket, never as
 * an automatic share). Local calculation over delivered orders.
 */
function TreasuryCard({
  totals,
  simulated,
  config,
  ready,
  updateConfig,
}: {
  totals: FinanceTotals;
  /** Demo mode: the figures include a labelled simulated base. */
  simulated: boolean;
  config: PlatformConfig;
  ready: boolean;
  updateConfig: (patch: Partial<PlatformConfig>) => void;
}) {
  const { t } = useTranslation();
  const budget = treasuryBudget(config);
  const perOrder = totals.delivered > 0 ? totals.commission / totals.delivered : 0;
  const isStandard =
    config.treasuryOperationsPercent === DEFAULT_TREASURY_BUDGET.treasuryOperationsPercent &&
    config.treasuryReservePercent === DEFAULT_TREASURY_BUDGET.treasuryReservePercent;
  const items = [
    {
      key: "treasuryOperationsPercent" as const,
      label: "Operación, Infraestructura y Soporte",
      percent: budget.operations,
      hint: "Servidores, mapas, herramientas y contratación fija o por ticket de soporte y moderación.",
    },
    {
      key: "treasuryReservePercent" as const,
      label: "Reserva, Equipamiento y Crecimiento",
      percent: budget.reserve,
      hint: "Mochilas, promociones y apertura de nuevas ciudades.",
    },
    {
      key: null,
      label: "Margen Operativo / Fundador",
      percent: budget.margin,
      hint: "Utilidad neta de la plataforma: lo que no asignan las otras dos partidas.",
    },
  ];
  function setPercent(key: "treasuryOperationsPercent" | "treasuryReservePercent", raw: string) {
    if (raw.trim() === "") return;
    const value = Number(raw);
    if (!Number.isFinite(value)) return;
    const other = key === "treasuryOperationsPercent" ? budget.reserve : budget.operations;
    // The Owner/founder margin absorbs the rest, so the two items never pass 100%.
    updateConfig({ [key]: Math.min(100 - other, Math.max(0, Math.round(value * 10) / 10)) });
  }
  return (
    <section
      aria-labelledby="admin-treasury"
      className="flex flex-col gap-3 rounded-2xl border border-pi-violet-700/30 bg-pi-violet-700/5 p-4"
    >
      <div>
        <h3 id="admin-treasury" className="flex flex-wrap items-center gap-2 text-base font-bold text-pi-violet-700">
          {t("ui.controlTowerView.treasuryOmniDropBudgetAllocation")}
          {simulated && (
            <span className="rounded-full bg-pi-gold-100 px-2 py-0.5 text-[10px] font-semibold text-pi-gold-700">
              {t("ui.controlTowerView.simulatedBaseDemo")}
            </span>
          )}
        </h3>
        <p className="text-xs text-muted-foreground">
          {t("ui.controlTowerView.100OfTheCommissionEntersTheTreasury")}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <StatTile
          label="Ingreso íntegro OmniDrop"
          value={`π ${formatPi(totals.commission)}`}
          hint={`${totals.delivered} pedidos entregados`}
        />
        <StatTile
          label="Margen Operativo / Fundador"
          value={`π ${formatPi((totals.commission * budget.margin) / 100)}`}
          hint={`${budget.margin}% orientativo`}
        />
        <StatTile label="Comisión promedio" value={`π ${formatPi(perOrder)}`} hint="por pedido entregado" />
        <StatTile label="Comisión vigente" value={`${config.platformCommissionPercent}%`} hint="sobre productos (sin envío)" />
      </div>
      <ul className="flex flex-col gap-2">
        {items.map((item) => (
          <li key={item.label} className="rounded-xl border border-border bg-card p-3">
            <div className="flex items-center justify-between gap-3">
              <span className="min-w-0 text-sm font-semibold">{item.label}</span>
              <span className="shrink-0 text-sm font-bold tabular-nums">
                π {formatPi((totals.commission * item.percent) / 100)}
              </span>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
                <div className="h-full rounded-full bg-pi-violet-700" style={{ width: `${item.percent}%` }} />
              </div>
              {item.key ? (
                <label className="flex shrink-0 items-center gap-1 text-xs font-semibold">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="1"
                    value={item.percent}
                    disabled={!ready}
                    onChange={(event) => setPercent(item.key, event.target.value)}
                    aria-label={`Porcentaje orientativo: ${item.label}`}
                    className="w-16 rounded-lg border border-border bg-background px-2 py-1 text-right tabular-nums"
                  />
                  %
                </label>
              ) : (
                <span className="w-[4.75rem] shrink-0 text-right text-xs font-semibold tabular-nums">
                  {item.percent}%
                </span>
              )}
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">{item.hint}</p>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] text-muted-foreground">
          {t("ui.controlTowerView.indicativeBudgetAndLocalCalculationOfThe")}
        </p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!ready || isStandard}
          onClick={() => updateConfig({ ...DEFAULT_TREASURY_BUDGET })}
        >
          {t("ui.controlTowerView.reset403030")}
        </Button>
      </div>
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
    in_review: t("ui.controlTowerView.inReview"),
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
          {t("admin.supportTicketsDescription")}{" "}{t("ui.controlTowerView.youAttendAs")}{" "}{ADMIN_ROLE_LABELS[role]}.
          {role === "support" &&
            " Urgentes y apelaciones: podés responder, las cierra el Moderador Principal."}
        </p>
      </div>
      <div
        role="group"
        aria-label={t("ui.controlTowerView.filterTickets")}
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
                          {t("ui.controlTowerView.appeal")}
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
                      {t("ui.controlTowerView.responseToThePersonWhoOpenedThe")}
                    </label>
                    <textarea
                      id={`reply-${ticket.id}`}
                      value={draft}
                      maxLength={SUPPORT_REPLY_MAX_LENGTH}
                      onChange={(event) =>
                        setDrafts((current) => ({ ...current, [ticket.id]: event.target.value }))
                      }
                      placeholder={t("ui.controlTowerView.writeAResponseSeenByWhoeverOpened")}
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
                        {t("ui.controlTowerView.underReview")}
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
                        {t("ui.controlTowerView.reply")}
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
                        {t("ui.controlTowerView.solved")}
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

/** Readable labels for order event statuses in the audit log. */
const AUDIT_EVENT_LABELS: Record<string, string> = {
  new: "Pedido creado",
  preparing: "Comercio aceptó y prepara",
  ready: "Pedido listo para retirar",
  claimed: "Rider asignado",
  picked_up: "Retiro validado con PIN/QR",
  delivered: "Entrega validada con PIN",
  cancelled: "Pedido cancelado",
  reassigned: "Pedido reasignado",
};

/**
 * Shift integrity: custody PIN checks, status changes and approvals of the
 * last 24 h (real events of this demo + a simulated base for the shift), and
 * a chronological log so the audit is never empty.
 */
function ShiftIntegrityAudit({
  orders,
  promotions,
  last24h,
  language,
}: {
  orders: Order[];
  promotions: ReturnType<typeof useMerchantOperations>["promotions"];
  last24h: { delivered: number; cancelled: number };
  language: string;
}) {
  const { t } = useTranslation();
  const { placementRequests, getStoreDetails } = useMerchantOperations();
  const now = Date.now();
  const since = now - 24 * 60 * 60 * 1000;
  const block = Math.floor(now / (30 * 60 * 1000));

  // Real events of this demo in the last 24 h.
  const liveEvents = orders.flatMap((order) =>
    (order.events ?? [])
      .map((event) => ({ order, event, at: Date.parse(event.timestamp) }))
      .filter(({ at }) => Number.isFinite(at) && at >= since),
  );
  const livePickups = liveEvents.filter(({ event }) => event.status === "picked_up").length;
  const liveDeliveries = liveEvents.filter(({ event }) => event.status === "delivered").length;
  const liveReviews =
    promotions.filter((promotion) => promotion.approval !== "pending").length +
    placementRequests.filter((request) => request.reviewedAt !== null && request.reviewedAt >= since).length;

  // Demo: simulated base of the shift (same volume as "Hoy"). Real: live events only.
  const demo = useDemoMode();
  const pipeline = demoLivePipeline(now);
  const pickupChecks = demo ? last24h.delivered + pipeline.onTheWay + livePickups : livePickups;
  const deliveryChecks = demo ? last24h.delivered : liveDeliveries;
  const failedAttempts = demo ? Math.round(3 * seededUnit(`audit:failed:${block}`)) : 0;
  const statusChanges = demo ? last24h.delivered * 5 + last24h.cancelled * 2 + liveEvents.length : liveEvents.length;
  const approvals = demo
    ? 2 + Math.round(4 * seededUnit(`audit:approvals:${Math.floor(now / (24 * 60 * 60 * 1000))}`)) + liveReviews
    : liveReviews;
  const healthy = failedAttempts <= 2;

  // Chronological log: real events + simulated shift entries, newest first.
  const storeNames = STORES.map((store) => getStoreDetails(store.id)?.name ?? store.name);
  const riderNames = DEMO_RIDER_FLEET.map((rider) => rider.name);
  const templates = [
    "Retiro validado con PIN/QR",
    "Entrega validada con PIN",
    "Comercio aceptó y prepara",
    "Rider asignado",
    "Pedido listo para retirar",
    "Promoción revisada por Moderación",
  ];
  const simulated = (demo ? Array.from({ length: 12 }) : []).map((_, index) => {
    const slot = block - index;
    const pick = (key: string, length: number) => Math.floor(seededUnit(`audit:${slot}:${key}`) * length);
    return {
      id: `sim-${slot}`,
      at: slot * 30 * 60 * 1000 + pick("min", 25) * 60 * 1000,
      label: templates[pick("kind", templates.length)],
      detail: `${storeNames[pick("store", storeNames.length)]} · ${riderNames[pick("rider", riderNames.length)]}`,
      simulated: true,
    };
  }).filter((entry) => entry.at <= now);
  const real = liveEvents.map(({ order, event, at }) => ({
    id: `${order.id}-${event.status}-${at}`,
    at,
    label: AUDIT_EVENT_LABELS[event.status] ?? event.status,
    detail: `Pedido ${order.id} · ${getStoreDetails(order.storeId)?.name ?? order.storeId} · ${event.actor}`,
    simulated: false,
  }));
  const log = [...real, ...simulated].sort((a, b) => b.at - a.at).slice(0, 15);

  return (
    <section aria-labelledby="admin-shift-integrity" className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 id="admin-shift-integrity" className="flex items-center gap-2 text-base font-bold">
            <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
            {t("ui.controlTowerView.shiftOperationalIntegrity")}
          </h3>
          <p className="text-xs text-muted-foreground">{t("ui.controlTowerView.last24HoursCustodyStatusesAndApprovals")}</p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${
            healthy ? "bg-emerald-50 text-emerald-800" : "bg-pi-gold-100 text-pi-gold-700"
          }`}
        >
          {healthy ? "✓ Sin incidencias de custodia" : "Revisar intentos de PIN"}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <StatTile label="PIN de retiro validados" value={String(pickupChecks)} />
        <StatTile label="PIN de entrega validados" value={String(deliveryChecks)} />
        <StatTile label="Intentos de PIN fallidos" value={String(failedAttempts)} />
        <StatTile label="Cambios de estado" value={String(statusChanges)} />
        <StatTile label="Aprobaciones registradas" value={String(approvals)} />
        <StatTile label="Cancelaciones" value={String(last24h.cancelled)} />
      </div>
      <div>
        <p className="pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("ui.controlTowerView.chronologicalRecord")}</p>
        <ol className="flex flex-col divide-y divide-border rounded-xl border border-border">
          {log.map((entry) => (
            <li key={entry.id} className="flex items-start justify-between gap-2 px-3 py-2 text-sm">
              <span className="min-w-0">
                <span className="block font-medium">{entry.label}</span>
                <span className="block truncate text-xs text-muted-foreground">{entry.detail}</span>
              </span>
              <span className="shrink-0 text-right text-[11px] text-muted-foreground">
                {new Date(entry.at).toLocaleTimeString(language === "es" ? "es-AR" : "en-US", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
                {entry.simulated && <span className="block">{t("ui.controlTowerView.simulated")}</span>}
              </span>
            </li>
          ))}
        </ol>
      </div>
      <p className="text-[11px] text-muted-foreground">
        {demo
          ? "Base simulada · Demo: incluye actividad simulada del turno más los eventos reales."
          : "Solo eventos reales."}
      </p>
    </section>
  );
}

/**
 * Accordion block: title, status badge and a chevron. Keeps long admin and
 * merchant pages as a short index; each block opens with one tap.
 */
export function CollapsibleSection({
  title,
  badge,
  badgeTone = "neutral",
  defaultOpen = false,
  children,
}: {
  title: string;
  badge?: string | number;
  /** "alert" for items waiting for review. */
  badgeTone?: "neutral" | "alert" | "ok";
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const tone =
    badgeTone === "alert"
      ? "bg-pi-gold-400 text-pi-violet-900"
      : badgeTone === "ok"
        ? "bg-emerald-50 text-emerald-800"
        : "bg-secondary text-secondary-foreground";
  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-xs">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-secondary/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        <span className="min-w-0 truncate text-sm font-bold">{title}</span>
        <span className="flex shrink-0 items-center gap-2">
          {badge !== undefined && (
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${tone}`}>{badge}</span>
          )}
          <ChevronDown
            className={`size-4 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
            aria-hidden="true"
          />
        </span>
      </button>
      {open && <div className="border-t border-border p-3">{children}</div>}
    </section>
  );
}

/**
 * Simulated orders of the morning shift (deterministic per day) so the
 * chronological history is never empty: PIN pickups, deliveries, one
 * reassignment and one cancellation. Shown with the "simulado" tag.
 */
function demoMorningOrders(): Order[] {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  // Before 8 am the latest morning shift is yesterday's.
  const day = Date.now() < today.getTime() + 8 * 3_600_000 ? today.getTime() - 86_400_000 : today.getTime();
  const at = (hour: number, minute: number) => new Date(day + hour * 3_600_000 + minute * 60_000).toISOString();
  const stores = STORES.slice(0, 6);
  const riders = DEMO_RIDER_FLEET;
  const customers = ["Lucía", "Martín", "Sofía", "Diego", "Valeria", "Tomás"];
  return stores.map((store, index) => {
    const pick = (key: string, length: number) =>
      Math.floor(seededUnit(`morning:${dayKey(day)}:${index}:${key}`) * length);
    const hour = 8 + Math.floor(index * 0.6);
    const minute = pick("min", 40);
    const rider = riders[pick("rider", riders.length)];
    const otherRider = riders[(pick("rider", riders.length) + 3) % riders.length];
    const status: Order["status"] = index === 4 ? "cancelled" : "delivered";
    const events: Order["events"] = [
      { status: "new", actor: `cliente_${customers[index]}`, timestamp: at(hour, minute) },
      { status: "preparing", actor: `comercio_${store.id}`, timestamp: at(hour, minute + 2) },
    ];
    if (status === "cancelled") {
      events.push({
        status: "cancelled",
        actor: "Moderador Principal",
        timestamp: at(hour, minute + 9),
        note: "Sin stock del producto principal · reembolso al cliente",
      });
    } else {
      events.push({ status: "ready", actor: `comercio_${store.id}`, timestamp: at(hour, minute + 14) });
      if (index === 2) {
        events.push({ status: "claimed", actor: `rider_${otherRider.name}`, timestamp: at(hour, minute + 15) });
        events.push({
          status: "reassigned",
          actor: "Soporte",
          timestamp: at(hour, minute + 19),
          note: "Rider con demora en el retiro · liberado antes del PIN",
        });
      }
      events.push({ status: "claimed", actor: `rider_${rider.name}`, timestamp: at(hour, minute + 20) });
      events.push({
        status: "picked_up",
        actor: `rider_${rider.name}`,
        timestamp: at(hour, minute + 27),
        note: "PIN de retiro verificado",
      });
      events.push({
        status: "delivered",
        actor: `rider_${rider.name}`,
        timestamp: at(hour, minute + 41),
        note: "PIN de entrega verificado",
      });
    }
    return {
      id: `DEMO-${String(hour).padStart(2, "0")}${String(minute).padStart(2, "0")}-${index + 1}`,
      storeId: store.id,
      customer: customers[index],
      address: "Simulado",
      items: "",
      total: 0,
      status,
      claimed: status === "delivered",
      mine: false,
      createdAt: Date.parse(at(hour, minute)),
      events,
    };
  });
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
  // Real orders first; the simulated morning shift fills the history.
  const simulatedIds = new Set<string>();
  const demo = useDemoMode();
  const simulated = demo && orders.length < 6 ? demoMorningOrders() : [];
  simulated.forEach((order) => simulatedIds.add(order.id));
  const sortedOrders = [...orders, ...simulated].sort((a, b) => b.createdAt - a.createdAt);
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
                        <span className="block font-semibold">
                          {order.id}
                          {simulatedIds.has(order.id) && (
                            <span className="ml-1.5 rounded-full bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                              {t("ui.controlTowerView.simulated")}
                            </span>
                          )}
                        </span>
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

const ADMIN_VIEW_BUTTONS: { mode: AdminPreviewMode; Icon: typeof ShieldCheck }[] = [
  { mode: "owner", Icon: ShieldCheck },
  { mode: "moderator", Icon: Scale },
  { mode: "support", Icon: LifeBuoy },
];

function AdminViewSwitcher({
  mode,
  supportUsername,
  onChange,
  t,
  allowed,
}: {
  mode: AdminPreviewMode;
  supportUsername: string | null;
  onChange: (mode: AdminPreviewMode) => void;
  t: (key: string) => string;
  /** Bloque 6C: views allowed by the role verified on the server (all three when absent). */
  allowed?: readonly AdminPreviewMode[];
}) {
  const buttons = ADMIN_VIEW_BUTTONS.filter((item) => !allowed || allowed.includes(item.mode));
  const columns = buttons.length === 3 ? "grid-cols-3" : buttons.length === 2 ? "grid-cols-2" : "grid-cols-1";
  return (
    <div
      role="group"
      aria-label={t("admin.previewView")}
      className="flex flex-col gap-2"
    >
      <div className={`grid ${columns} gap-2`}>
        {buttons.map(({ mode: item, Icon }) => (
          <Button
            key={item}
            type="button"
            size="sm"
            variant={mode === item ? "default" : "outline"}
            onClick={() => onChange(item)}
            className="h-auto flex-col gap-1 py-2 text-[11px]"
          >
            <Icon className="size-4" aria-hidden="true" />
            {item === "support" && supportUsername
              ? `${ADMIN_ROLE_LABELS.support} (${supportUsername})`
              : ADMIN_ROLE_LABELS[item]}
          </Button>
        ))}
      </div>
      <p className="text-[11px] text-muted-foreground">
        {mode === "owner"
          ? "Propietario: acceso total y finanzas globales."
          : mode === "moderator"
            ? "Moderador Principal: incidentes críticos, apelaciones de grupos y pausas, y supervisión de tickets. Sin finanzas globales."
            : "Soporte: atiende y responde tickets operativos. Sin finanzas globales."}
        {" "}
        {allowed
          ? "Vistas según tu rol verificado en el servidor; cada acción la vuelve a autorizar el servidor."
          : "Roles de la demo: no son autorización real de servidor."}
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
  const { placementRequests } = useMerchantOperations();
  const pendingPlacementCount = placementRequests.filter((request) => request.approval === "pending").length;
  const demo = useDemoMode();
  const demoBadgeCount = (count: number) => (demo ? Math.max(count, 6) : count);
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

      <div className="flex flex-col gap-2">
      {role !== "support" && (
        <CollapsibleSection
          title={t("ui.controlTowerView.featuredPositioningAdvertisingPi")}
          badge={pendingPlacementCount > 0 ? `Pendientes: ${pendingPlacementCount}` : undefined}
          badgeTone="alert"
          defaultOpen={pendingPlacementCount > 0}
        >
      <PlacementRequests role={role} language={language} />
        </CollapsibleSection>
      )}
      <CollapsibleSection
        title={t("ui.controlTowerView.promotions")}
        badge={promotions.filter((promotion) => promotion.approval === "pending").length > 0 ? `Pendientes: ${promotions.filter((promotion) => promotion.approval === "pending").length}` : promotions.length}
        badgeTone={promotions.filter((promotion) => promotion.approval === "pending").length > 0 ? "alert" : "neutral"}
        defaultOpen={role !== "support" && promotions.filter((promotion) => promotion.approval === "pending").length > 0}
      >
      <PromotionReview
        promotions={promotions}
        getStoreDetails={getStoreDetails}
        setPromotionApproval={setPromotionApproval}
        ready={promotionsReady}
        t={t}
        canReview={role !== "support"}
      />
      </CollapsibleSection>
      <CollapsibleSection
        title={t("ui.controlTowerView.supportTickets")}
        badge={supportTickets.filter((ticket) => ticket.resolvedAt === undefined).length > 0 ? `Abiertos: ${supportTickets.filter((ticket) => ticket.resolvedAt === undefined).length}` : supportTickets.length}
        badgeTone={supportTickets.filter((ticket) => ticket.resolvedAt === undefined).length > 0 ? "alert" : "neutral"}
        defaultOpen={role === "support" && supportTickets.filter((ticket) => ticket.resolvedAt === undefined).length > 0}
      >
      <SupportTicketAudit
        tickets={supportTickets}
        resolveSupportTicket={resolveSupportTicket}
        getStoreDetails={getStoreDetails}
        language={language}
        t={t}
        ready={supportTicketsReady}
        role={role}
      />
      </CollapsibleSection>
      <CollapsibleSection title={t("ui.controlTowerView.chronologicalOrderHistory")} badge={demoBadgeCount(orders.length)}>
      <OrderEventAudit
        orders={orders}
        getStoreDetails={getStoreDetails}
        language={language}
        t={t}
      />
      </CollapsibleSection>
      <CollapsibleSection title={t("ui.controlTowerView.disputesAndIncidents")} badge={incidents.length}>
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
      </CollapsibleSection>
      <CollapsibleSection title={t("ui.controlTowerView.shiftOrders")} badge={orders.length}>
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
      </CollapsibleSection>
      </div>
    </div>
  );
}

function MetricCard({
  label,
  value,
  referenceValue,
  Icon,
  simulatedTag,
}: {
  label: string;
  value: number;
  referenceValue: number;
  Icon: typeof Activity;
  /** Shown when the figure includes a simulated base (demo). */
  simulatedTag?: string;
}) {
  const { t } = useTranslation();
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
        {t("ui.controlTowerView.ref")}{" "}{formatPi(referenceValue)}
      </p>
      {simulatedTag && (
        <p className="mt-1 w-fit rounded-full bg-pi-gold-100 px-2 py-0.5 text-[10px] font-semibold text-pi-gold-700">
          {simulatedTag}
        </p>
      )}
    </article>
  );
}

function OnboardingStatusBadge({ status }: { status: OperatorRequest["status"] }) {
  const { t } = useTranslation();
  const tone =
    status === "approved"
      ? "bg-pi-violet-100 text-pi-violet-700"
      : status === "pending"
        ? "bg-pi-gold-100 text-pi-gold-700"
        : "bg-destructive/10 text-destructive";
  return (
    <span className={`inline-flex shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${tone}`}>
      {t(status === "revoked" ? "operators.revoked" : `admin.promoStatus.${status}`)}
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
          {t("ui.controlTowerView.registrationRequests")}
          {pendingCount > 0 && (
            <span className="rounded-full bg-pi-gold-100 px-2 py-0.5 text-xs font-bold text-pi-gold-700">
              {pendingCount}{" "}{t("ui.controlTowerView.earring")}{pendingCount === 1 ? "" : "s"}
            </span>
          )}
        </h3>
        <p className="text-xs text-muted-foreground">
          {t("ui.controlTowerView.registrationsFromRegisterInCommerceAndRider")}
          {canReview ? "" : " Solo Propietario o Moderador Principal pueden aprobar."}
        </p>
      </div>
      {storageError && (
        <p role="alert" className="text-sm text-destructive">
          {t("ui.controlTowerView.requestsCouldNotBeReadOrSaved")}
        </p>
      )}
      {merchantApplications.length === 0 && riderApplications.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-3 text-sm text-muted-foreground">
          {t("ui.controlTowerView.thereAreNoRegistrationRequestsYet")}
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
                    {t("ui.controlTowerView.commerce")}{" "}{t(`customer.categories.${application.category}`)}
                  </p>
                </div>
                <OnboardingStatusBadge status={application.status} />
              </div>
              <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                <dt className="text-muted-foreground">{t("ui.controlTowerView.owner")}</dt>
                <dd>{application.ownerName} ({application.piUsername})</dd>
                <dt className="text-muted-foreground">{t("ui.controlTowerView.address")}</dt>
                <dd>{application.address}, {application.city}</dd>
                <dt className="text-muted-foreground">{t("ui.controlTowerView.contact")}</dt>
                <dd className="break-all">{application.contact}</dd>
                <dt className="text-muted-foreground">{t("ui.controlTowerView.commission")}</dt>
                <dd>
                  {application.commissionPercent}{t("ui.controlTowerView.acceptedOn")}{" "}{formatDateTime(application.termsAcceptedAt, language)}
                </dd>
                <dt className="text-muted-foreground">{t("ui.controlTowerView.contract")}</dt>
                <dd>
                  {application.contractVersion && application.signedAt !== undefined
                    ? `Acuerdo Marco v. ${application.contractVersion} · firmado por ${application.signatureName ?? "—"} el ${formatDateTime(application.signedAt, language)}`
                    : "Solicitud anterior a los contratos (sin firma)"}
                </dd>
                {application.reviewedAt !== null && (
                  <>
                    <dt className="text-muted-foreground">{t("ui.controlTowerView.review")}</dt>
                    <dd>
                      {application.reviewedBy} · {formatDateTime(application.reviewedAt, language)}
                    </dd>
                  </>
                )}
              </dl>
              {application.status === "approved" && (
                <p className="mt-2 text-xs text-muted-foreground">
                  {t("ui.controlTowerView.approvedInTheDemoOperationalRegistrationWith")}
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
                    {t("ui.controlTowerView.approveLocal")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={!ready}
                    onClick={() => reviewApplication("merchant", application.id, "rejected", reviewer)}
                  >
                    <X className="size-4" aria-hidden="true" />
                    {t("ui.controlTowerView.reject")}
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
                    {t("ui.controlTowerView.deliveryMan")}{" "}{t(`rider.vehicles.${application.vehicle}`)} · {application.piUsername}
                  </p>
                </div>
                <OnboardingStatusBadge status={application.status} />
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                {t("ui.controlTowerView.contractV")}{" "}{application.contractVersion}{" "}{t("ui.controlTowerView.signedOn")}{" "}{formatDateTime(application.signedAt, language)}
              </p>
              <div className={`mt-3 grid gap-2 ${canReview && application.status === "pending" ? "grid-cols-3" : "grid-cols-1"}`}>
                <Button type="button" size="sm" variant="outline" onClick={() => onOpenRider(application)}>
                  {t("ui.controlTowerView.seeFile")}
                </Button>
                {canReview && application.status === "pending" && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      disabled={!ready}
                      onClick={() => reviewApplication("rider", application.id, "approved", reviewer)}
                    >
                      {t("ui.controlTowerView.approveRegistration")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!ready}
                      onClick={() => reviewApplication("rider", application.id, "rejected", reviewer)}
                    >
                      {t("ui.controlTowerView.reject")}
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

const OPERATOR_REQUESTS_URL = "/api/admin/operator-requests";
type OperatorModule = "merchant" | "rider";

/** A sign-up sent with a real Pi account from /merchant or /rider (no key, no hash). */
interface OperatorRequest {
  module: OperatorModule;
  uid: string;
  username: string;
  level: "owner" | "employee";
  name: string;
  detail: string;
  status: OnboardingStatus | "revoked";
  submittedAt: string | null;
  actorId: string | null;
  reviewedAt: string | null;
  reviewedBy: string | null;
}

/** An account that operates a store or a rider today. */
interface OperatorLink {
  module: OperatorModule;
  actorId: string;
  uid: string;
  username: string;
}

/** Why the server refused a review (keys of operators.errors). */
const OPERATOR_REVIEW_PROBLEMS: Record<string, string> = {
  unauthorized: "session",
  session_revoked: "session",
  role_forbidden: "forbidden",
  request_not_found: "changed",
  already_reviewed: "changed",
  conflict: "changed",
  user_not_found: "account",
  user_suspended: "account",
  role_conflict: "otherRole",
  already_linked: "linked",
  rider_taken: "riderTaken",
  rate_limited: "tooMany",
};

/** The Testnet sign-ups as the server has them; read again on entering the board or the list. */
function useOperatorRequests(enabled: boolean, section: AdminSection) {
  const [data, setData] = useState<{ requests: OperatorRequest[]; links: OperatorLink[] } | null>(null);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(async () => {
    try {
      const response = await fetch(OPERATOR_REQUESTS_URL, {
        headers: sessionAuthHeaders(),
        credentials: "same-origin",
        cache: "no-store",
      });
      const answer = await response.json();
      if (!response.ok || !Array.isArray(answer.requests) || !Array.isArray(answer.links)) throw new Error();
      setData({ requests: answer.requests, links: answer.links });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  const wanted = enabled && (section === "dashboard" || section === "actors");
  useEffect(() => {
    if (wanted) void reload();
  }, [wanted, section, reload]);
  return { data, failed, reload };
}

/**
 * Merchant and Rider accounts of the Testnet pilot: the Propietario links each
 * sign-up to a store or rider of the app and approves it, rejects it, or takes
 * the access away later. The server checks the role and every rule again; the
 * lists always show what it has, also after a failure or a lost answer.
 */
function OperatorRequests({
  data,
  failed,
  reload,
}: ReturnType<typeof useOperatorRequests>) {
  const { t, locale } = useTranslation();
  const { orders } = useOmnidrop();
  const { getStoreDetails } = useMerchantOperations();
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [revoking, setRevoking] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const requests = data?.requests ?? [];
  const links = data?.links ?? [];
  const time = (value: string | null) => (value ? Date.parse(value) || 0 : 0);
  const linkOf = ({ module, uid }: Pick<OperatorRequest, "module" | "uid">) =>
    links.find((link) => link.uid === uid && link.module === module);
  // Who has waited longest goes first; the last one reviewed, too.
  const pending = requests
    .filter((request) => request.status === "pending")
    .sort((a, b) => time(a.submittedAt) - time(b.submittedAt));
  const reviewed = requests
    .filter((request) => request.status !== "pending" && !linkOf(request))
    .sort((a, b) => time(b.reviewedAt) - time(a.reviewedAt));
  // The accounts that can operate today, also one linked by hand without a sign-up.
  const operating = [...links]
    .sort((a, b) => a.module.localeCompare(b.module) || a.actorId.localeCompare(b.actorId))
    .map((link): OperatorRequest => ({
      level: "owner",
      name: `@${link.username}`,
      detail: "",
      submittedAt: null,
      reviewedAt: null,
      reviewedBy: null,
      ...requests.find((item) => item.uid === link.uid && item.module === link.module),
      ...link,
      status: "approved",
    }));

  const targetName = (module: OperatorModule, id: string) =>
    module === "merchant"
      ? getStoreDetails(id)?.name ?? id
      : DEMO_RIDERS.find((rider) => rider.id === id)?.name ?? id;
  const usersOf = (module: OperatorModule, id: string, exceptUid: string) => {
    // A rider keeps its slot after a revocation, with its history: the server gives it to nobody else.
    const holders = module === "rider" ? [...links, ...requests] : links;
    const names = holders
      .filter((item) => item.module === module && item.actorId === id && item.uid !== exceptUid)
      .map((item) => `@${item.username}`);
    return [...new Set(names)].join(", ");
  };

  async function review(request: OperatorRequest, decision: "approve" | "reject" | "revoke", actorId = "") {
    setBusy(`${request.module}:${request.uid}`);
    setNotice(null);
    let ok = false;
    // Until the server says otherwise: a lost answer. The lists below are the truth.
    let text = t("operators.errors.noAnswer");
    try {
      const response = await fetch(OPERATOR_REQUESTS_URL, {
        method: "POST",
        headers: { "content-type": "application/json", ...sessionAuthHeaders() },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({ module: request.module, uid: request.uid, decision, actorId }),
      });
      const answer = await response.json();
      ok = response.ok && answer.ok === true;
      const done = { approve: "doneApproved", reject: "doneRejected", revoke: "doneRevoked" }[decision];
      text = ok
        ? t(`operators.${done}`, { user: `@${request.username}`, name: targetName(request.module, actorId) })
        : t(`operators.errors.${OPERATOR_REVIEW_PROBLEMS[answer.reason] ?? "notSaved"}`);
    } catch {
      // The text above.
    }
    await reload();
    setNotice({ ok, text });
    setRevoking(null);
    setBusy(null);
  }

  /** Two steps: what it does, and only then the button that does it. */
  function renderRevoke(request: OperatorRequest, key: string) {
    const { module, actorId } = request;
    if (!actorId) return null;
    if (revoking !== key) {
      return (
        <Button
          type="button"
          variant="outline"
          disabled={busy !== null}
          className="min-h-11 border-destructive/40 text-destructive hover:bg-destructive/10"
          onClick={() => setRevoking(key)}
        >
          {t("operators.revoke")}
        </Button>
      );
    }
    const name = targetName(module, actorId);
    const carrying = module === "rider"
      ? orders.filter((order) => order.status === "ready" && order.pickedUp && order.riderId === actorId)
      : [];
    return (
      <div className="flex flex-col gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-xs">
        <p className="font-semibold">{t("operators.revokeAsk", { user: `@${request.username}`, name })}</p>
        <p>{t(module === "rider" ? "operators.revokeRider" : "operators.revokeStore", { name })}</p>
        {carrying.length > 0 && (
          <p role="alert" className="font-semibold text-destructive">
            {t("operators.revokeCarrying", { orders: carrying.map((order) => order.id).join(", ") })}
          </p>
        )}
        {/* Side by side, or one under the other in the languages whose words do not fit. */}
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="destructive"
            disabled={busy !== null}
            className="min-h-11 flex-auto"
            onClick={() => void review(request, "revoke", actorId)}
          >
            {t(busy === key ? "common.saving" : "ui.appHeader.yesConfirm")}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy !== null}
            className="min-h-11 flex-auto"
            onClick={() => setRevoking(null)}
          >
            {t("ui.appHeader.cancel")}
          </Button>
        </div>
      </div>
    );
  }

  function renderApprove(request: OperatorRequest, key: string) {
    const merchant = request.module === "merchant";
    const { status } = request;
    // It already has its place: an approval left halfway, or a rider that gets its own slot back.
    const own = status === "approved" || (status === "revoked" && !merchant) ? request.actorId : null;
    const options = own
      ? []
      : (merchant ? STORES : DEMO_RIDERS).map(({ id }) => ({
          id,
          name: targetName(request.module, id),
          users: usersOf(request.module, id, request.uid),
        }));
    // Suggested: the next free rider. The first one is also the Propietario's own test access, so it goes last.
    const free = options.filter((option) => !option.users);
    const suggested = merchant
      ? request.actorId
      : (free.find((option) => option.id !== DEMO_RIDERS[0].id) ?? free[0])?.id;
    const target = own ?? chosen[key] ?? suggested ?? "";
    return (
      <div className="flex flex-col gap-2">
        {status === "approved" && (
          <p className="rounded-lg bg-pi-gold-100 p-2 text-xs text-pi-violet-900">{t("operators.noAccessNow")}</p>
        )}
        {!own && (
          <label className="flex flex-col gap-1 text-xs font-medium">
            {t(merchant ? "operators.store" : "operators.rider")}
            <select
              value={target}
              disabled={busy !== null}
              onChange={(event) => setChosen((current) => ({ ...current, [key]: event.target.value }))}
              className="min-h-11 w-full rounded-lg border border-border bg-background px-2 text-sm"
            >
              <option value="">{t("operators.choose")}</option>
              {options.map((option) => (
                // Two accounts on one rider would share orders and GPS; a store may have several.
                <option key={option.id} value={option.id} disabled={!merchant && option.users !== ""}>
                  {option.name}
                  {option.users ? ` · ${t("operators.usedBy", { users: option.users })}` : ""}
                </option>
              ))}
            </select>
          </label>
        )}
        {!own && !merchant && free.length === 0 && (
          <p className="text-xs text-pi-gold-700">{t("operators.noRiderLeft", { count: DEMO_RIDERS.length })}</p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            disabled={busy !== null || !target}
            className="min-h-11 flex-auto"
            onClick={() => void review(request, "approve", target)}
          >
            <CheckCircle2 className="size-4" aria-hidden="true" />
            {t(
              busy === key
                ? "common.saving"
                : status === "approved" || status === "revoked"
                  ? "operators.linkAgain"
                  : "admin.approvePromo",
            )}
          </Button>
          {status === "pending" && (
            <Button
              type="button"
              variant="outline"
              disabled={busy !== null}
              className="min-h-11 flex-auto"
              onClick={() => void review(request, "reject")}
            >
              <X className="size-4" aria-hidden="true" />
              {t("admin.rejectPromo")}
            </Button>
          )}
        </div>
      </div>
    );
  }

  function renderRequest(request: OperatorRequest, linked: boolean) {
    const key = `${request.module}:${request.uid}`;
    const merchant = request.module === "merchant";
    const Icon = merchant ? Building2 : Bike;
    return (
      <li key={key} className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-sm font-semibold">
              <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="min-w-0 break-words">{request.name}</span>
            </p>
            <p className="break-all text-xs text-muted-foreground">@{request.username}</p>
          </div>
          <OnboardingStatusBadge status={request.status} />
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs [&>dt]:text-muted-foreground">
          {request.actorId && (
            <>
              <dt>{t("operators.linkedTo")}</dt>
              <dd className="font-semibold">{targetName(request.module, request.actorId)}</dd>
            </>
          )}
          <dt>{t("operators.requestedRole")}</dt>
          <dd>
            {merchant
              ? `${t("nav.merchant")} · ${t(request.level === "employee" ? "previewAccess.employeeAccount" : "previewAccess.ownerAccount")}`
              : t("nav.rider")}
          </dd>
          {request.detail && (
            <>
              <dt>{t(merchant ? "operators.storeAndAddress" : "operators.cityAndVehicle")}</dt>
              <dd className="break-words">{request.detail}</dd>
            </>
          )}
          {request.submittedAt && (
            <>
              <dt>{t("operators.date")}</dt>
              <dd>{formatDateTime(time(request.submittedAt), locale)}</dd>
            </>
          )}
          {request.reviewedAt && (
            <>
              <dt>{t("operators.reviewedBy")}</dt>
              <dd>
                @{request.reviewedBy} · {formatDateTime(time(request.reviewedAt), locale)}
              </dd>
            </>
          )}
        </dl>
        {!linked && renderApprove(request, key)}
        {(linked || request.status === "approved") && renderRevoke(request, key)}
      </li>
    );
  }

  const group = (title: string, list: OperatorRequest[], linked: boolean) =>
    list.length > 0 && (
      <details>
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-primary">
          {t(title)} ({list.length})
        </summary>
        <ul className="flex flex-col gap-2">{list.map((request) => renderRequest(request, linked))}</ul>
      </details>
    );

  return (
    <section aria-labelledby="admin-operator-requests" className="flex flex-col gap-3">
      <div>
        <h3 id="admin-operator-requests" className="text-base font-bold">{t("operators.title")}</h3>
        <p className="text-xs text-muted-foreground">{t("operators.intro")}</p>
      </div>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy !== null}
        className="min-h-11 self-start"
        onClick={() => void reload()}
      >
        <RotateCcw className="size-4" aria-hidden="true" />
        {t("operators.refresh")}
      </Button>
      {notice && (
        <p
          role={notice.ok ? "status" : "alert"}
          className={`rounded-xl p-3 text-sm ${
            notice.ok ? "bg-pi-violet-100 text-pi-violet-900" : "bg-destructive/10 text-destructive"
          }`}
        >
          {notice.text}
        </p>
      )}
      {failed && (
        <p role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">
          {t("common.loadFailed")}
        </p>
      )}
      {!data ? (
        !failed && <p role="status" className="text-sm text-muted-foreground">{t("common.wait")}</p>
      ) : pending.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-3 text-sm text-muted-foreground">
          {t("operators.nonePending")}
        </p>
      ) : (
        <ul className="flex flex-col gap-2">{pending.map((request) => renderRequest(request, false))}</ul>
      )}
      {group("operators.withAccess", operating, true)}
      {group("operators.withoutAccess", reviewed, false)}
    </section>
  );
}

/**
 * Featured Placement requests from Merchant (optional advertising). Owner and
 * Lead Moderator approve or reject; the featured window starts on approval.
 * DEMO: nothing is charged; the payment method is only a preference.
 */
/**
 * Advertising price list (Owner only): Pi and $OMNI per 7 days and weekly
 * spots per placement. Changes apply at once; stores see the new prices.
 */
function AdPricingEditor() {
  const { t } = useTranslation();
  const { adPricing, updateAdPricing, ready } = useMerchantOperations();
  const field = (slot: AdSlotId, key: "pricePi7d" | "priceOmni7d" | "weeklyCap", label: string, step: string) => (
    <label className="flex flex-col gap-0.5 text-[11px] font-medium text-muted-foreground">
      {label}
      <input
        type="number"
        inputMode="decimal"
        min={key === "pricePi7d" ? 0.5 : 1}
        step={step}
        disabled={!ready}
        defaultValue={adPricing[slot][key]}
        key={`${slot}-${key}-${adPricing[slot][key]}`}
        onBlur={(event) => {
          const value = Number(event.target.value);
          if (Number.isFinite(value) && value > 0 && value !== adPricing[slot][key]) {
            updateAdPricing(slot, { [key]: value });
          }
        }}
        className="w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm font-semibold text-foreground tabular-nums"
      />
    </label>
  );
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-pi-gold-400/60 bg-pi-gold-100/50 p-3">
      <p className="text-sm font-bold">{t("ui.controlTowerView.advertisingFeeFor7Days")}</p>
      <ul className="flex flex-col gap-2">
        {AD_SLOTS.map((slot) => (
          <li key={slot} className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-pi-violet-900">{adPricing[slot].label}</span>
            <div className="grid grid-cols-3 gap-2">
              {field(slot, "pricePi7d", "Precio π", "0.5")}
              {field(slot, "priceOmni7d", "Precio $OMNI", "1")}
              {field(slot, "weeklyCap", "Cupos/semana", "1")}
            </div>
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-muted-foreground">
        {t("ui.controlTowerView.itIsSavedWhenLeavingEachField")}
      </p>
    </div>
  );
}

function PlacementRequests({ role, language }: { role: AdminPreviewMode; language: string }) {
  const { t } = useTranslation();
  const { placementRequests, setPlacementApproval, getStoreDetails, ready, adPricing, getPlacementWeekUsage } =
    useMerchantOperations();
  const { adjustMerchantOmni, createSupportTicket, replySupportTicket } = useOmnidrop();
  // Per pending request: offer text as edited by /admin, and the rejection reason.
  const [editedTexts, setEditedTexts] = useState<Record<string, string>>({});
  const [rejectNotes, setRejectNotes] = useState<Record<string, string>>({});
  const REJECT_REASONS = [
    "Texto muy largo, acortarlo",
    "Oferta poco clara",
    "Precios a revisar antes del descuento",
    "Cupo no disponible esa semana",
  ];
  /** Rejecting frees the spot and gives back the $OMNI debited at request time. */
  function rejectPlacement(request: (typeof placementRequests)[number]) {
    const note = (rejectNotes[request.id] ?? "").trim();
    if (note) {
      // The reason reaches the store's ticket list as an answer from /admin.
      const ticket = createSupportTicket({
        source: "merchant",
        storeId: request.storeId,
        category: "Publicidad (aviso de /admin)",
        issue: "Solicitud de Posicionamiento Destacado rechazada",
        details: `${request.slot ? adPricing[request.slot].label : "Destacado"} · ${request.days} días`,
      });
      if (ticket.ok && ticket.ticketId) replySupportTicket(ticket.ticketId, ADMIN_ROLE_LABELS[role], note);
    }
    if (
      request.paymentPreference === "omni" &&
      request.omniCharged &&
      !request.omniRefunded &&
      request.totalAmount !== undefined
    ) {
      adjustMerchantOmni(request.storeId, Math.round(request.totalAmount), "Reintegro: publicidad rechazada por /admin");
    }
    setPlacementApproval(request.id, "rejected", { rejectionNote: note });
  }
  const canReview = role === "owner" || role === "moderator";
  const formatWeek = (weekStart: number) =>
    new Date(weekStart).toLocaleDateString(language === "es" ? "es-AR" : "en-US", { day: "numeric", month: "short" });
  if (!canReview) {
    return (
      <section aria-labelledby="admin-placements" className="flex flex-col gap-1">
        <h3 id="admin-placements" className="text-base font-bold">{t("ui.controlTowerView.featuredPositioning")}</h3>
        <p className="text-xs text-muted-foreground">
          {t("ui.controlTowerView.advertisingRequestsAreReviewedByTheOwner")}
        </p>
      </section>
    );
  }
  const now = Date.now();
  const pendingCount = placementRequests.filter((request) => request.approval === "pending").length;
  return (
    <section aria-labelledby="admin-placements" className="flex flex-col gap-3">
      <div>
        <h3 id="admin-placements" className="flex items-center gap-2 text-base font-bold">
          {t("ui.controlTowerView.featuredPositioning")}
          {pendingCount > 0 && (
            <span className="rounded-full bg-pi-gold-100 px-2 py-0.5 text-xs font-bold text-pi-gold-700">
              {pendingCount}{" "}{t("ui.controlTowerView.earring")}{pendingCount === 1 ? "" : "s"}
            </span>
          )}
        </h3>
        <p className="text-xs text-muted-foreground">
          {t("ui.controlTowerView.automaticCatalogTheBusinessChoosesLocationWeek")}
        </p>
      </div>
      {role === "owner" && (
        <CollapsibleSection title={t("ui.controlTowerView.weeklyAdvertisingRate")} badge="Propietario">
          <AdPricingEditor />
        </CollapsibleSection>
      )}
      {placementRequests.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-3 text-sm text-muted-foreground">
          {t("ui.controlTowerView.thereAreNoFeaturedRequestsYet")}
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
                    {request.slot ? (
                      <p className="text-xs font-semibold text-pi-violet-900">{adPricing[request.slot].label}</p>
                    ) : (
                      <p className="text-xs text-muted-foreground">{t("ui.controlTowerView.previousCatalogRequestNoLocation")}</p>
                    )}
                    <p className="text-xs text-muted-foreground">
                      {request.weekStart !== undefined ? `Semana del ${formatWeek(request.weekStart)} · ` : ""}
                      {request.days}{" "}{t("ui.controlTowerView.daysOrderedOn")}{" "}{formatDateTime(request.createdAt, language)}
                    </p>
                    {request.slot && request.weekStart !== undefined && (() => {
                      const usage = getPlacementWeekUsage(request.slot, request.weekStart);
                      return (
                        <p className="text-xs text-muted-foreground">
                          {t("ui.controlTowerView.quotasThatWeek")}{" "}{usage.booked}/{usage.cap}{" "}{t("ui.controlTowerView.busy")}{" "}{Math.max(0, usage.cap - usage.booked)}{" "}{t("ui.controlTowerView.free")}
                        </p>
                      );
                    })()}
                    <p className="text-xs">
                      {t("ui.controlTowerView.offer")}{" "}
                      {request.offer ? (
                        <span className="font-semibold text-pi-gold-700">
                          {request.offer.kind === "discount" ? `${request.offer.discountPercent}% OFF` : "Envío gratis"}
                          {" · "}
                          {request.offer.text}
                          {request.offer.promotionId && !request.offer.promotionId.startsWith("placement-offer-")
                            ? " (promo vinculada)"
                            : ""}
                          {" · "}
                          {request.offer.targetProductName
                            ? `Producto: ${request.offer.targetProductName}`
                            : "Todo el local"}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">{t("ui.controlTowerView.noOfferPreviousRequest")}</span>
                      )}
                    </p>
                    {request.offer && getOfferAdDiscount(request.offer.kind, request.offer.discountPercent) > 0 && (
                      <p className="text-xs text-pi-gold-700">
                        {t("ui.controlTowerView.bonusApplied")}{Math.round(getOfferAdDiscount(request.offer.kind, request.offer.discountPercent) * 100)}{t("ui.controlTowerView.toOffer")}{" "}{request.offer.discountPercent}{t("ui.controlTowerView.off")}
                      </p>
                    )}
                    <p className="text-xs font-semibold">
                      {t("ui.controlTowerView.total")}{" "}
                      {request.totalAmount !== undefined
                        ? request.paymentPreference === "pi"
                          ? `${request.totalAmount} π`
                          : `${request.totalAmount} $OMNI${request.omniRefunded ? " · reintegrado" : request.omniCharged ? " · ya debitado" : ""}`
                        : `a definir · pago ${request.paymentPreference === "pi" ? "Pi" : "$OMNI"}`}
                    </p>
                    {request.featuredUntil !== null && (
                      <p className="text-xs text-muted-foreground">
                        {t("ui.controlTowerView.featuredUpTo")}{" "}{formatDateTime(request.featuredUntil, language)}
                      </p>
                    )}
                  </div>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${tone}`}>{label}</span>
                </div>
                {canReview && request.approval === "pending" && (
                  <div className="mt-3 flex flex-col gap-2 rounded-xl bg-secondary/60 p-2.5">
                    <label className="text-xs font-medium">
                      {t("ui.controlTowerView.offerTextEditableBeforeApprovalCanBe")}
                      <input
                        value={editedTexts[request.id] ?? request.offer?.text ?? ""}
                        onChange={(event) =>
                          setEditedTexts((current) => ({ ...current, [request.id]: event.target.value }))
                        }
                        maxLength={80}
                        placeholder={t("ui.controlTowerView.withoutTextOnlyTheLocationAndThe")}
                        className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm font-normal"
                      />
                    </label>
                    <label className="text-xs font-medium">
                      {t("ui.controlTowerView.reasonIfRejectedReturnsToStoreReceipts")}
                      <input
                        value={rejectNotes[request.id] ?? ""}
                        onChange={(event) =>
                          setRejectNotes((current) => ({ ...current, [request.id]: event.target.value }))
                        }
                        maxLength={160}
                        placeholder={t("ui.controlTowerView.optional")}
                        className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm font-normal"
                      />
                    </label>
                    <div className="flex flex-wrap gap-1">
                      {REJECT_REASONS.map((reason) => (
                        <button
                          key={reason}
                          type="button"
                          onClick={() => setRejectNotes((current) => ({ ...current, [request.id]: reason }))}
                          className="rounded-full border border-border bg-card px-2 py-0.5 text-[11px] hover:bg-secondary"
                        >
                          {reason}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {canReview && request.approval === "pending" && (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={!ready}
                      onClick={() =>
                        setPlacementApproval(request.id, "approved", {
                          offerText: editedTexts[request.id] ?? request.offer?.text ?? "",
                        })
                      }
                    >
                      <CheckCircle2 className="size-4" aria-hidden="true" />
                      {t("ui.controlTowerView.approveAndPublish")}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!ready}
                      onClick={() => rejectPlacement(request)}
                    >
                      <X className="size-4" aria-hidden="true" />
                      {t("ui.controlTowerView.reject")}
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
  const { t } = useTranslation();
  const { riderDocuments, verifyRiderDocuments } = useRiderOperations();
  const [viewerMessage, setViewerMessage] = useState<string | null>(null);
  // R11: the file is shown inside the page (Pi Browser blocks new tabs).
  const [preview, setPreview] = useState<{ url: string; name: string; image: boolean } | null>(null);
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview.url);
  }, [preview]);
  const record = riderDocuments[riderId];
  const canReview = role === "owner" || role === "moderator";

  /**
   * R11: shows a saved file inside the page: images right here, other files
   * (PDF) with a "Descargar" link. Pi Browser does not open new tabs.
   */
  async function openDocument(fileId: string, name: string) {
    setViewerMessage(null);
    setPreview(null);
    try {
      const blob = await loadRiderDocumentFile(fileId);
      if (!blob) {
        setViewerMessage("Este archivo no está guardado en este navegador (se adjuntó en otro dispositivo o se borraron los datos).");
        return;
      }
      setPreview({ url: URL.createObjectURL(blob), name, image: blob.type.startsWith("image/") });
    } catch (error) {
      console.error("Could not open the document:", error);
      setViewerMessage("No se pudo abrir el archivo en este navegador.");
    }
  }

  if (!record) {
    return hasApplication ? (
      <DetailBlock title={t("ui.controlTowerView.vehicleDocumentation")}>
        <p className="text-xs text-muted-foreground">
          {t("ui.controlTowerView.thisDischargeWasRecordedBeforeTheDocuments")}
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
    <DetailBlock title={t("ui.controlTowerView.vehicleDocumentation")}>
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
                    onClick={() => void openDocument(document.fileId as string, document.fileName)}
                  >
                    <Eye className="size-4" aria-hidden="true" />
                    {t("ui.controlTowerView.viewDocument")}
                  </Button>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    {t("ui.controlTowerView.fileNotAvailableOnlyItsNameType")}
                  </p>
                ))}
            </li>
          ))}
        </ul>
      )}
      {preview && (
        <div className="mt-2 flex flex-col gap-2 rounded-xl border border-border p-3" aria-live="polite">
          <p className="break-all text-xs font-semibold">{preview.name}</p>
          {preview.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview.url} alt={`Documento: ${preview.name}`} className="max-h-[60vh] w-full rounded-lg object-contain" />
          ) : (
            <>
              <a
                href={preview.url}
                download={preview.name}
                className="inline-flex min-h-11 items-center justify-center rounded-md border border-border bg-background px-3 text-sm font-semibold"
              >
                {t("ui.controlTowerView.download")}
              </a>
              <p className="text-xs text-muted-foreground">
                {t("ui.controlTowerView.thisFileForExampleAPDFCannot")}
              </p>
            </>
          )}
          <Button type="button" size="sm" variant="outline" className="min-h-11" onClick={() => setPreview(null)}>
            {t("ui.controlTowerView.close")}
          </Button>
        </div>
      )}
      {viewerMessage && (
        <p role="alert" className="mt-1 text-xs text-destructive">
          {viewerMessage}
        </p>
      )}
      {record.status === "verified" && record.verifiedAt !== null && (
        <p className="mt-1 text-xs text-muted-foreground">
          {t("ui.controlTowerView.verifiedBy")}{" "}{record.verifiedBy ?? "—"} el {formatDateTime(record.verifiedAt, language)}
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
          {t("ui.controlTowerView.verifyDocumentation")}
        </Button>
      )}
      {record.status === "pending_review" && !canReview && (
        <p className="mt-1 text-xs text-muted-foreground">
          {t("ui.controlTowerView.onlyTheOwnerOrMainModeratorCan")}
        </p>
      )}
      <p className="mt-2 text-xs text-muted-foreground">
        {t("ui.controlTowerView.demoFilesAreSavedOnlyInThis")}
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
    <DetailBlock title={t("ui.controlTowerView.registrationAndOperatingContract")}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">{t("ui.controlTowerView.registrationByRegisterDemo")}</span>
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
        {t("ui.controlTowerView.demoDeclaredDocumentsNotVerifiedTheSignature")}
      </p>
    </DetailBlock>
  );
}

/**
 * allowedAdminModes (Bloque 6C): views allowed by the role verified on the
 * server in /admin (Pi Testnet). Without it (demo) the three views are open.
 */
export function ControlTowerView({
  allowedAdminModes,
}: {
  allowedAdminModes?: readonly AdminPreviewMode[];
} = {}) {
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
    placementRequests,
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
    adminPreviewMode: selectedAdminMode,
    setAdminPreviewMode,
    previewAccess,
    setPreviewAccess,
  } = useSubAccounts();
  // Bloque 6C: never a view above the role verified on the server.
  const adminPreviewMode =
    allowedAdminModes && !allowedAdminModes.includes(selectedAdminMode)
      ? allowedAdminModes[0]
      : selectedAdminMode;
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
  // Store opened as a full-screen file (Comercios); riders keep the bottom sheet.
  const [merchantPageId, setMerchantPageId] = useState<string | null>(null);
  // Full-screen chat with a store or rider, opened from its file ("← Volver" returns to it).
  const [activeActorChat, setActiveActorChat] = useState<ActorChatTarget | null>(null);
  const [actorTab, setActorTab] = useState<"stores" | "riders">("stores");
  // Actors removed from the operation ("baja"), demo record in this browser.
  const [offboarding, setOffboarding] = useState<ActorOffboarding>({});
  const [offboardingConfirm, setOffboardingConfirm] = useState<string | null>(null);
  useEffect(() => {
    setOffboarding(readActorOffboarding());
  }, []);
  function setActorOffboarded(actorId: string, offboarded: boolean) {
    const next = { ...offboarding };
    if (offboarded) next[actorId] = { at: Date.now(), by: ADMIN_ROLE_LABELS[adminPreviewMode] };
    else delete next[actorId];
    setOffboarding(next);
    setOffboardingConfirm(null);
    try {
      window.localStorage.setItem(ACTOR_OFFBOARDING_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // The suspension below still applies.
    }
    setActorActive(actorId, !offboarded);
  }
  // Testnet sign-ups: only for the Propietario verified on the server, in that view.
  const reviewsOperators = allowedAdminModes !== undefined && adminPreviewMode === "owner";
  const operatorRequests = useOperatorRequests(reviewsOperators, activeSection);
  const pendingOperators = operatorRequests.data?.requests.filter((request) => request.status === "pending").length ?? 0;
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
  // Demo mode only: simulated bases (analytics, fleet, audit logs) add to real data.
  const demo = useDemoMode();
  const demoBadgeCount = (count: number) => (demo ? Math.max(count, 6) : count);
  const todayTotals = buildPeriodAnalytics({
    storeIds: STORES.map((store) => store.id),
    orders,
    period: "today",
    commissionPercent: config.platformCommissionPercent,
    getFinancials,
    locale: "es-AR",
    includeBase: demo,
  }).totals;
  // Comisiones tab: real delivered orders, plus (demo mode only) the same
  // simulated base history of the last 30 days as the analytics panels.
  const financeTotals = useMemo<FinanceTotals>(() => {
    const delivered = orders.filter((order) => order.status === "delivered").length;
    const real = { ...totals, delivered };
    if (!demo) return real;
    const base = buildPeriodAnalytics({
      storeIds: STORES.map((store) => store.id),
      orders: [],
      period: "30d",
      commissionPercent: config.platformCommissionPercent,
      getFinancials: (order) => calculateOrderFinancials(order, config, products),
      locale: "es-AR",
      includeBase: true,
    }).totals;
    // Simulated trip mix: 60% up to 2 km, 30% from 2 to 4 km, 10% around 5.5 km.
    const averageFee =
      0.6 * calculateRiderFee(1.2, config) +
      0.3 * calculateRiderFee(3, config) +
      0.1 * calculateRiderFee(5.5, config);
    const baseBonuses = base.delivered * 0.25 * 0.05;
    return {
      delivered: real.delivered + base.delivered,
      gmv: real.gmv + base.gmv,
      commission: real.commission + base.commission,
      merchants: real.merchants + (base.gmv - base.commission),
      riders: real.riders + base.delivered * averageFee + baseBonuses,
      riderBonuses: real.riderBonuses + baseBonuses,
    };
  }, [demo, orders, totals, config, products]);
  // Role matrix: the Owner sees everything; the Main Moderator runs operations
  // (promotions, approvals, suspensions, no global finances); Support answers
  // messages and escalates, with no analytics and no approve/suspend actions.
  const isSupport = adminPreviewMode !== "owner";
  const isSupportRole = adminPreviewMode === "support";
  const canManageActors = adminPreviewMode === "owner" || adminPreviewMode === "moderator";
  // Audit accordion badges.
  const pendingPlacements = placementRequests.filter((request) => request.approval === "pending").length;
  const pendingPromotions = promotions.filter((promotion) => promotion.approval === "pending").length;
  const openTickets = supportTickets.filter((ticket) => ticket.resolvedAt === undefined).length;
  /** Commissions, Team (support account setup) and rider slots are for the Owner only. */
  const isOwnerOnlySection = (id: AdminSection) =>
    id === "finance" || id === "team" || id === "shifts";
  const canSeeSection = (id: AdminSection) =>
    (!isSupport || !isOwnerOnlySection(id)) && !(isSupportRole && id === "audience");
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
      id: "messages",
      title: "Mensajería interna",
      description:
        adminPreviewMode === "support"
          ? "Canal con el Moderador Principal para escalar."
          : adminPreviewMode === "moderator"
            ? "Canales con Soporte y con el Propietario."
            : "Canal ejecutivo con el Moderador Principal.",
      Icon: MessageSquare,
    },
    {
      id: "audience",
      title: t("ui.controlTowerView.audienceAndDemand"),
      description:
        t("ui.controlTowerView.customersAndDemandAsTotalsNoPersonal"),
      Icon: Users,
    },
    {
      id: "shifts",
      title: t("ui.controlTowerView.shiftsAndSlots"),
      description:
        t("ui.controlTowerView.riderSlotsByDayBandAndZone"),
      Icon: CalendarDays,
    },
  ];
  const sectionTitle =
    sectionCards.find(({ id }) => id === activeSection)?.title ??
    t("admin.dashboardTitle");

  const matchesQuery = (order: Order) => {
    const storeName = getStoreDetails(order.storeId)?.name ?? "";
    const haystack = `${order.id} ${order.customer} ${storeName} ${order.status} ${t(`status.${order.status}`)}`;
    return haystack.toLowerCase().includes(query.trim().toLowerCase());
  };
  // With a search written, "older" goes on until it finds one that matches.
  const history = useOrderHistory(matchesQuery, true);
  const filteredOrders = history.orders.filter(matchesQuery);

  function updateNumber(
    field:
      | "platformCommissionPercent"
      | "riderBaseFeePi"
      | "riderTier2FeePi"
      | "riderTier3FeePi"
      | "riderExtraPerKmPi"
      | "piExchangeRate",
    rawValue: string,
  ) {
    if (rawValue.trim() === "") return;
    const value = Number(rawValue);
    if (Number.isFinite(value)) updateConfig({ [field]: value });
  }

  // Of the pilot's rider slots, the list shows the demo ones and those somebody uses or used.
  const usedRiderIds = new Set<string | undefined>([
    ...DEMO_RIDERS.slice(0, DEMO_RIDER_PROFILES).map((rider) => rider.id),
    ...Object.keys(riderProfiles),
    ...orders.map((order) => order.riderId),
    ...(operatorRequests.data?.links ?? []).map((link) => link.actorId),
  ]);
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
    ...DEMO_RIDERS.filter((rider) => usedRiderIds.has(rider.id)).map((rider) => ({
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
  const storeActors = actors.filter((actor) => actor.type === "Comercio");
  const riderActors: SupportActor[] = [
    ...actors.filter((actor) => actor.type === "Repartidor"),
    // Simulated fleet: demo mode only.
    ...(demo ? DEMO_RIDER_FLEET : []).map((rider) => ({
      id: rider.id,
      name: rider.name,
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
    // Bottom padding (6rem + --omni-bottom-safe) keeps the fixed bottom navigation from covering the last content.
    <div className="mx-auto flex w-full max-w-md flex-col gap-5 pb-[calc(6rem+var(--omni-bottom-safe))]">
      {activeActorChat ? (
        <ActorChatScreen
          target={activeActorChat}
          supportTickets={supportTickets}
          orders={orders}
          role={adminPreviewMode}
          language={language}
          active={isActorActive(activeActorChat.id)}
          onBack={() => setActiveActorChat(null)}
        />
      ) : merchantPageId ? (
        <MerchantFullPage
          storeId={merchantPageId}
          orders={orders}
          supportTickets={supportTickets}
          promotions={promotions}
          getStoreDetails={getStoreDetails}
          getFinancials={getFinancials}
          active={isActorActive(merchantPageId)}
          role={adminPreviewMode}
          language={language}
          commissionPercent={config.platformCommissionPercent}
          statusNote={
            isStoreClosed(merchantPageId)
              ? "Cerrado por el comercio"
              : getStorePause(merchantPageId)
                ? "Pausado por demanda"
                : null
          }
          onBack={() => setMerchantPageId(null)}
          onSetActive={(next) => setActorActive(merchantPageId, next)}
          offboarded={Boolean(offboarding[merchantPageId])}
          onOffboard={(next) => setActorOffboarded(merchantPageId, next)}
          onOpenChat={() =>
            setActiveActorChat({
              type: "merchant",
              id: merchantPageId,
              name: getStoreDetails(merchantPageId)?.name ?? merchantPageId,
            })
          }
        />
      ) : selectedActor && selectedActor.type === "Repartidor" ? (
        <RiderFullPage
          riderId={selectedActor.id}
          name={selectedActor.name}
          orders={orders}
          supportTickets={supportTickets}
          omni={omni}
          getOmniBalance={getOmniBalance}
          getFinancials={getFinancials}
          active={isActorActive(selectedActor.id)}
          role={adminPreviewMode}
          language={language}
          reviewer={onboardingReviewer}
          // Latest sign-up of this rider (newest first), rejected included.
          application={riderApplications.find((item) => item.riderId === selectedActor.id)}
          hasApplication={riderApplications.some((item) => item.riderId === selectedActor.id)}
          baseProfile={demo ? getRiderBaseProfile(selectedActor.id) : null}
          onBack={() => setSelectedActor(null)}
          onSetActive={(next) => setActorActive(selectedActor.id, next)}
          offboarded={Boolean(offboarding[selectedActor.id])}
          onOffboard={(next) => setActorOffboarded(selectedActor.id, next)}
          onOpenChat={() =>
            setActiveActorChat({ type: "rider", id: selectedActor.id, name: selectedActor.name })
          }
        />
      ) : activeSection === "dashboard" ? (
        <>
          {/* The badge goes below when the title is one long word that leaves it no room. */}
          <header className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex-1 basis-48">
              <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-primary">
                <ShieldCheck className="size-4" aria-hidden="true" />
                {t("ui.controlTowerView.controlTower")}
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
              {allowedAdminModes ? "Rol verificado" : "Vista previa"}
            </span>
          </header>

          {canSwitchAdminView && (
            <AdminViewSwitcher
              mode={adminPreviewMode}
              supportUsername={adminSupportUsername}
              onChange={setAdminPreviewMode}
              t={t}
              allowed={allowedAdminModes}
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
                simulatedTag={demo ? simulatedBaseLabel(language) : undefined}
              />
              <MetricCard
                label={t("admin.netCommissionToday")}
                value={todayTotals.commission}
                referenceValue={todayTotals.commission * config.piExchangeRate}
                Icon={BadgePercent}
                simulatedTag={demo ? simulatedBaseLabel(language) : undefined}
              />
            </div>
          )}

          {!isSupportRole && (
          <PeriodAnalyticsPanel
            title={t("ui.controlTowerView.platformAnalytics")}
            storeIds={STORES.map((store) => store.id)}
            orders={orders}
            getFinancials={getFinancials}
            commissionPercent={config.platformCommissionPercent}
            audience="admin"
            showMoney={!isSupport}
            language={language}
          />
          )}

          <OperationalFunnel orders={orders} last24h={todayTotals} />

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
                <span className="block text-xs">{t("ui.controlTowerView.emergenciesCustodyReleasesAndPauseOrGroup")}</span>
              </span>
              <ArrowLeft className="size-5 shrink-0 rotate-180" aria-hidden="true" />
            </button>
          )}

          {reviewsOperators && pendingOperators > 0 && (
            <button
              type="button"
              onClick={() => setActiveSection("actors")}
              className="flex items-center justify-between gap-3 rounded-2xl border-2 border-pi-gold-400 bg-pi-gold-100 p-4 text-left text-pi-violet-900 focus-visible:outline-2 focus-visible:outline-ring"
            >
              <span>
                <span className="block text-base font-bold">{t("operators.waiting", { count: pendingOperators })}</span>
                <span className="block text-xs">{t("operators.title")}</span>
              </span>
              <ArrowLeft className="size-5 shrink-0 rotate-180" aria-hidden="true" />
            </button>
          )}

          {/* Shortcuts to the separated Comercios / Riders lists. */}
          <div className="grid grid-cols-2 gap-3">
            {(
              [
                { tab: "stores", label: "Comercios", count: storeActors.length, Icon: Building2 },
                { tab: "riders", label: "Riders", count: riderActors.length, Icon: Bike },
              ] as const
            ).map(({ tab, label, count, Icon }) => (
              <button
                key={tab}
                type="button"
                onClick={() => {
                  setActorTab(tab);
                  setActiveSection("actors");
                }}
                className="flex items-center gap-3 rounded-2xl border border-border bg-card p-3 text-left shadow-sm hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring"
              >
                <Icon className="size-5 text-primary" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block font-bold">{label}</span>
                  <span className="text-xs text-muted-foreground">{count}{" "}{t("ui.controlTowerView.inTheDemo")}</span>
                </span>
              </button>
            ))}
          </div>

          <nav aria-label={t("admin.dashboardTitle")} className="grid grid-cols-2 gap-3">
            {sectionCards
              // "actors" is reached through the separate Comercios / Riders shortcuts above.
              .filter(({ id }) => canSeeSection(id) && id !== "actors")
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
            className="h-auto min-h-9 w-fit max-w-full whitespace-normal py-1.5 text-start"
            onClick={() => setActiveSection("dashboard")}
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            {t("admin.backToDashboard")}
          </Button>
          <header>
            <p className="text-xs font-semibold uppercase tracking-wide text-primary">
              {t("ui.controlTowerView.controlTower")}
            </p>
            <h2 className="mt-1 text-xl font-bold">{sectionTitle}</h2>
          </header>

      {activeSection === "messages" && (
        <InternalMessagesPanel role={adminPreviewMode} language={language} />
      )}

      {activeSection === "shifts" && !isSupport && <ShiftCapacityPanel />}

      {activeSection === "audience" && !isSupportRole && (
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
      <TreasuryCard
        totals={financeTotals}
        simulated={demo}
        config={config}
        ready={ready}
        updateConfig={updateConfig}
      />

      {storageError && (
        <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {storageError}
        </p>
      )}

      <section aria-labelledby="admin-income" className="flex flex-col gap-3">
        <div>
          <h3 id="admin-income" className="flex flex-wrap items-center gap-2 text-base font-bold">
            {t("ui.controlTowerView.realTimeRevenue")}
            {demo && (
              <span className="rounded-full bg-pi-gold-100 px-2 py-0.5 text-[10px] font-semibold text-pi-gold-700">
                {simulatedBaseLabel(language)}
              </span>
            )}
          </h3>
          <p className="text-xs text-muted-foreground">
            {demo
              ? "Base simulada · Demo: incluye 30 días de actividad simulada más los pedidos reales entregados."
              : "Solo pedidos reales entregados. Actualizado al cambiar pedidos o parámetros de plataforma."}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <MetricCard
            label="GMV (productos)"
            value={financeTotals.gmv}
            referenceValue={financeTotals.gmv * config.piExchangeRate}
            Icon={CircleDollarSign}
            simulatedTag={demo ? simulatedBaseLabel(language) : undefined}
          />
          <MetricCard
            label="Comisiones netas OmniDrop"
            value={financeTotals.commission}
            referenceValue={financeTotals.commission * config.piExchangeRate}
            Icon={BadgePercent}
            simulatedTag={demo ? simulatedBaseLabel(language) : undefined}
          />
          <MetricCard
            label="Total a comercios"
            value={financeTotals.merchants}
            referenceValue={financeTotals.merchants * config.piExchangeRate}
            Icon={Building2}
            simulatedTag={demo ? simulatedBaseLabel(language) : undefined}
          />
          <MetricCard
            label="Total a repartidores (incluye bonos)"
            value={financeTotals.riders}
            referenceValue={financeTotals.riders * config.piExchangeRate}
            Icon={Bike}
            simulatedTag={demo ? simulatedBaseLabel(language) : undefined}
          />
          <MetricCard
            label={t("admin.riderPerformanceBonuses")}
            value={financeTotals.riderBonuses}
            referenceValue={financeTotals.riderBonuses * config.piExchangeRate}
            Icon={Activity}
            simulatedTag={demo ? simulatedBaseLabel(language) : undefined}
          />
        </div>
        <p className="text-right text-xs text-muted-foreground">
          {t("ui.controlTowerView.ratePi1Pi")}{" "}{formatPi(config.piExchangeRate)}{" "}{t("ui.controlTowerView.referenceUnits")}
        </p>
      </section>

      <section aria-labelledby="admin-config" className="rounded-2xl border border-border bg-card p-4 shadow-sm">
        <div className="mb-4">
          <h3 id="admin-config" className="text-base font-bold">
            {t("ui.controlTowerView.dynamicCommissionEngine")}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t("ui.controlTowerView.changesAreSavedInThisBrowserAnd")}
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

          <fieldset className="flex flex-col gap-3 rounded-xl border border-border p-3">
            <legend className="px-1 text-sm font-semibold">{t("ui.controlTowerView.deliveryRateByDistance")}</legend>
            <p className="text-xs text-muted-foreground">
              {t("ui.controlTowerView.asInDeliveryAppsFixedSectionsBy")}
            </p>
            {(
              [
                {
                  field: "riderBaseFeePi",
                  label: `Tramo 1 · hasta ${RIDER_TIER_1_MAX_KM} km (~20 cuadras)`,
                  value: config.riderBaseFeePi,
                },
                {
                  field: "riderTier2FeePi",
                  label: `Tramo 2 · ${RIDER_TIER_1_MAX_KM} a ${RIDER_TIER_2_MAX_KM} km (~20 a 40 cuadras)`,
                  value: config.riderTier2FeePi,
                },
                {
                  field: "riderTier3FeePi",
                  label: `Tramo 3 · más de ${RIDER_TIER_2_MAX_KM} km`,
                  value: config.riderTier3FeePi,
                },
                {
                  field: "riderExtraPerKmPi",
                  label: `Adicional por km después de ${RIDER_TIER_2_MAX_KM} km`,
                  value: config.riderExtraPerKmPi,
                },
              ] as const
            ).map((tier) => (
              <label key={tier.field} className="flex items-center justify-between gap-3 text-sm font-medium">
                <span className="min-w-0">{tier.label} (Pi)</span>
                <input
                  type="number"
                  min="0"
                  step="0.05"
                  value={tier.value}
                  disabled={!ready}
                  onChange={(event) => updateNumber(tier.field, event.target.value)}
                  className="w-24 shrink-0 rounded-lg border border-border bg-background px-2 py-1.5 text-right tabular-nums"
                />
              </label>
            ))}
            {(config.riderTier2FeePi < config.riderBaseFeePi ||
              config.riderTier3FeePi < config.riderTier2FeePi) && (
              <p role="status" className="text-xs font-medium text-pi-gold-700">
                {t("ui.controlTowerView.attentionALongerSectionChargesLessThan")}
              </p>
            )}
            <p className="rounded-lg bg-secondary px-3 py-2 text-xs tabular-nums">
              {t("ui.controlTowerView.examples15Km")}{" "}{formatPi(calculateRiderFee(1.5, config))} · 3 km → π{" "}
              {formatPi(calculateRiderFee(3, config))} · 6 km → π{" "}
              {formatPi(calculateRiderFee(6, config))}
            </p>
          </fieldset>

          <label className="flex items-center justify-between gap-3 text-sm font-medium">
            <span>{t("ui.controlTowerView.exchangeRatePiReferenceUnits")}</span>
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
      {reviewsOperators && <OperatorRequests {...operatorRequests} />}
      {/* Demo sign-ups live in this browser: approving one there opens nothing on the server. */}
      {!allowedAdminModes && (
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
      )}
      {/* Separate Comercios / Riders lists with their counts. */}
      <div role="tablist" aria-label={t("ui.controlTowerView.actorType")} className="grid grid-cols-2 gap-1 rounded-xl bg-secondary p-1">
        {(
          [
            { tab: "stores", label: "Comercios", count: storeActors.length },
            { tab: "riders", label: "Riders", count: riderActors.length },
          ] as const
        ).map(({ tab, label, count }) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={actorTab === tab}
            onClick={() => setActorTab(tab)}
            className={`rounded-lg px-3 py-2 text-sm font-semibold ${
              actorTab === tab ? "bg-card text-pi-violet-700 shadow-sm" : "text-muted-foreground"
            }`}
          >
            {label} ({count})
          </button>
        ))}
      </div>
      {actorTab === "stores" && <PlacementRequests role={adminPreviewMode} language={language} />}
      {actorTab === "riders" && (() => {
        // Fleet summary: demo riders + simulated fleet + registered riders.
        const onShiftNow = riderActors.filter((rider) => {
          const profile = getRiderBaseProfile(rider.id);
          return profile !== null && isOnProfileShift(profile, Date.now()) && isActorActive(rider.id);
        }).length;
        return (
          <div className="grid grid-cols-3 gap-2">
            <StatTile label={`Flota ${ACTIVE_CITY.name}`} value={String(riderActors.length)} />
            <StatTile label="En turno ahora" value={String(onShiftNow)} />
            <StatTile
              label="Activos (no pausados)"
              value={String(riderActors.filter((rider) => isActorActive(rider.id)).length)}
            />
          </div>
        );
      })()}
      <section aria-labelledby="admin-actors" className="flex flex-col gap-3">
        <div>
          <h3 id="admin-actors" className="text-base font-bold">
            {t("ui.controlTowerView.businessAndDeliveryManagement")}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t("ui.controlTowerView.pausingATradePreventsNewOrdersPausing")}
          </p>
        </div>
        <ul className="flex flex-col gap-2">
          {(actorTab === "stores" ? storeActors : riderActors).map(({ id, name, type, Icon }) => {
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
                  onClick={() =>
                    type === "Comercio"
                      ? setMerchantPageId(id)
                      : setSelectedActor({ id, name, type, Icon })
                  }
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
                  {isFleetRider(id) && (() => {
                    const fleetRider = DEMO_RIDER_FLEET.find((rider) => rider.id === id);
                    return fleetRider ? (
                      <span className="mt-1 block text-xs text-muted-foreground">
                        {t(`rider.vehicles.${fleetRider.vehicle}`)} · {RIDER_SHIFT_PROFILES[fleetRider.profile].label}
                        {isOnProfileShift(fleetRider.profile, Date.now()) ? " · En turno ahora" : ""}
                        <span className="ml-1 rounded-full bg-secondary px-1.5 py-0.5 text-[10px] font-semibold">
                          {t("ui.controlTowerView.simulatedFleet")}
                        </span>
                      </span>
                    ) : null;
                  })()}
                  {type === "Repartidor" && !isFleetRider(id) && (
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
                      {t("ui.controlTowerView.registrationByRegistration")}
                      <OnboardingStatusBadge status={riderApplication.status} />
                    </span>
                  )}
                  <span className="mt-1 block text-[11px] font-semibold text-primary">
                    {t("ui.controlTowerView.seeFile")}
                  </span>
                </span>
                </button>
                <span className="flex flex-col items-end gap-1">
                  <span className={active ? "text-xs text-primary" : "text-xs text-muted-foreground"}>
                    {offboarding[id] ? "De baja" : active ? "Activo" : "Suspendido"}
                  </span>
                  {canManageActors && (
                    <span className="flex gap-1">
                      {!offboarding[id] && (
                        <Button
                          type="button"
                          variant={active ? "outline" : "default"}
                          size="sm"
                          disabled={!ready}
                          onClick={() => setActorActive(id, !active)}
                          aria-label={`${active ? "Suspender" : "Reactivar"} ${name}`}
                        >
                          {active ? (
                            <Pause className="size-4" aria-hidden="true" />
                          ) : (
                            <Play className="size-4" aria-hidden="true" />
                          )}
                          <span className="sr-only">{active ? "Suspender" : "Reactivar"}</span>
                        </Button>
                      )}
                      {offboardingConfirm === id ? (
                        <Button
                          type="button"
                          size="sm"
                          className="bg-destructive text-white hover:bg-destructive/90"
                          onClick={() => setActorOffboarded(id, true)}
                        >
                          {t("ui.controlTowerView.confirmCancellation")}
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className={offboarding[id] ? "" : "border-destructive text-destructive hover:bg-destructive/10"}
                          onClick={() =>
                            offboarding[id] ? setActorOffboarded(id, false) : setOffboardingConfirm(id)
                          }
                        >
                          {offboarding[id] ? "Reincorporar" : "Dar de baja"}
                        </Button>
                      )}
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      </section>
        </>
      )}

      {activeSection === "audit" && (
        <CollapsibleSection title={t("ui.controlTowerView.shiftOperationalIntegrity")} badge="24 h" badgeTone="ok">
          <ShiftIntegrityAudit
            orders={orders}
            promotions={promotions}
            last24h={todayTotals}
            language={language}
          />
        </CollapsibleSection>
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


          <div className="flex flex-col gap-2">
          <CollapsibleSection
            title={t("ui.controlTowerView.featuredPositioningAdvertisingPi")}
            badge={pendingPlacements > 0 ? `Pendientes: ${pendingPlacements}` : placementRequests.length}
            badgeTone={pendingPlacements > 0 ? "alert" : "neutral"}
            defaultOpen={pendingPlacements > 0}
          >
            <PlacementRequests role={adminPreviewMode} language={language} />
          </CollapsibleSection>
          <CollapsibleSection
            title={t("ui.controlTowerView.promotions")}
            badge={pendingPromotions > 0 ? `Pendientes: ${pendingPromotions}` : promotions.length}
            badgeTone={pendingPromotions > 0 ? "alert" : "neutral"}
            defaultOpen={pendingPromotions > 0}
          >
            <PromotionReview
              promotions={promotions}
              getStoreDetails={getStoreDetails}
              setPromotionApproval={setPromotionApproval}
              ready={merchantOperationsReady}
              t={t}
              canReview={canManageActors}
            />
          </CollapsibleSection>
          <CollapsibleSection title={t("ui.controlTowerView.chronologicalOrderHistory")} badge={demoBadgeCount(orders.length)}>
            <OrderEventAudit orders={orders} getStoreDetails={getStoreDetails} language={language} t={t} />
          </CollapsibleSection>
          <CollapsibleSection
            title={t("ui.controlTowerView.supportTickets")}
            badge={openTickets > 0 ? `Abiertos: ${openTickets}` : supportTickets.length}
            badgeTone={openTickets > 0 ? "alert" : "neutral"}
          >
            <SupportTicketAudit
              tickets={supportTickets}
              resolveSupportTicket={resolveSupportTicket}
              getStoreDetails={getStoreDetails}
              language={language}
              t={t}
              ready={omnidropReady}
              role={adminPreviewMode}
            />
          </CollapsibleSection>
          <CollapsibleSection title={t("ui.controlTowerView.riderIncidents")} badge={incidents.length}>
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
          </CollapsibleSection>
          <CollapsibleSection title={t("ui.controlTowerView.orderAuditBreakdown")} badge={filteredOrders.length}>
      <section aria-labelledby="admin-audit" className="flex flex-col gap-3">
        <div>
          <h3 id="admin-audit" className="text-base font-bold">
            {t("ui.controlTowerView.orderAudit")}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t("ui.controlTowerView.breakdownOfProductCommissionPaymentToMerchant")}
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
            placeholder={t("ui.controlTowerView.searchIDCustomerBusinessOrState")}
            className="w-full rounded-xl border border-border bg-card py-2.5 pl-9 pr-3 text-sm"
          />
        </label>
        {filteredOrders.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-4 text-center text-sm text-muted-foreground">
            {t("ui.controlTowerView.noOrdersFound")}
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {filteredOrders.map((order) => (
              <li key={order.id}>
                <OrderCard
                  order={order}
                  footer={<OrderSettlement order={order} role="admin" orders={history.orders} />}
                />
              </li>
            ))}
          </ul>
        )}
        <OlderOrders history={history} />
      </section>
          </CollapsibleSection>
          </div>
          </>
        )
      )}
        </>
      )}


      {/* Nueva barra de navegación inferior */}
      <nav
        aria-label={t("ui.controlTowerView.adminNavigation")}
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card pb-[var(--omni-bottom-safe)]"
      >
        <ul
          className={`mx-auto grid gap-1 px-2 py-1.5 max-w-md ${
            isSupport ? "grid-cols-4" : "grid-cols-6"
          }`}
        >
          {(
            [
              { id: "dashboard", label: "Tablero", Icon: Activity },
              { id: "finance", label: "Comisiones", Icon: CircleDollarSign },
              { id: "actors", label: "Actores", Icon: Building2 },
              { id: "audit", label: "Auditoría", Icon: Search },
              { id: "messages", label: "Mensajes", Icon: MessageSquare },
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
                onClick={() => {
                  setActiveActorChat(null);
                  setMerchantPageId(null);
                  setSelectedActor(null);
                  setActiveSection(id);
                }}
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

