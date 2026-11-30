"use client";

import { useEffect, useState } from "react";
import {
  BellRing,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Navigation,
  Share2,
  ShieldCheck,
  Sparkles,
  Trophy,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Price } from "@/components/omnidrop/price";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import { useRiderOperations } from "@/contexts/rider-operations-context";
import { formatPi, type Coordinates, type Order } from "@/lib/omnidrop/data";
import { calculateOrderFinancials } from "@/lib/omnidrop/financials";
import { LANGUAGE_OPTIONS, useTranslation } from "@/lib/i18n";

export type RiderHubView = "earnings" | "opportunities" | "settings";

/* ---------- Navigation preference (per browser, demo) ---------- */

export type RiderNavigationPreference = "in_app" | "google" | "osm";
const NAVIGATION_KEY = "rider_navigation_preference";
const NAVIGATION_EVENT = "rider-navigation-preference";

function readNavigationPreference(): RiderNavigationPreference {
  try {
    const value = window.localStorage.getItem(NAVIGATION_KEY);
    return value === "google" || value === "osm" ? value : "in_app";
  } catch {
    return "in_app";
  }
}

/** Preferred navigation, shared by Settings and the active order card. */
export function useRiderNavigationPreference() {
  const [preference, setPreferenceState] = useState<RiderNavigationPreference>("in_app");
  useEffect(() => {
    setPreferenceState(readNavigationPreference());
    const sync = () => setPreferenceState(readNavigationPreference());
    window.addEventListener("storage", sync);
    window.addEventListener(NAVIGATION_EVENT, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(NAVIGATION_EVENT, sync);
    };
  }, []);
  const setPreference = (next: RiderNavigationPreference) => {
    setPreferenceState(next);
    try {
      window.localStorage.setItem(NAVIGATION_KEY, next);
    } catch {
      // Kept in memory only for this session.
    }
    window.dispatchEvent(new Event(NAVIGATION_EVENT));
  };
  return [preference, setPreference] as const;
}

/** External route link (Google Maps or OpenStreetMap) to `to`. */
export function getExternalRouteUrl(
  preference: Exclude<RiderNavigationPreference, "in_app">,
  to: Coordinates,
  from?: Coordinates,
): string {
  const dest = `${to.latitude},${to.longitude}`;
  if (preference === "google") {
    return `https://www.google.com/maps/dir/?api=1&destination=${dest}${
      from ? `&origin=${from.latitude},${from.longitude}` : ""
    }`;
  }
  const origin = from ? `${from.latitude},${from.longitude}` : "";
  return `https://www.openstreetmap.org/directions?route=${encodeURIComponent(`${origin};${dest}`)}`;
}

/* ---------- Weekly helpers ---------- */

const WEEK_MS = 7 * 24 * 60 * 60_000;

function startOfWeek(timestamp: number): number {
  const date = new Date(timestamp);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return date.getTime();
}

/** Staged weekly challenge; small numbers so it can be tried in the demo. */
export const RIDER_CHALLENGE_STAGES = [
  { deliveries: 3, omni: 20 },
  { deliveries: 8, omni: 60 },
  { deliveries: 15, omni: 90 },
] as const;

export const DEMAND_EXTRA_OMNI = 15;

/**
 * Rider hub: Earnings (Activity / Summary), Opportunities (achievements and
 * bonuses / referrals) and Settings. Centered in the mobile column.
 * Earnings are local calculations from delivered orders, not real payouts.
 */
export function RiderHubSheet({
  open,
  onOpenChange,
  view,
  deliveredOrders,
  username,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  view: RiderHubView;
  /** Orders this rider delivered. */
  deliveredOrders: Order[];
  username: string;
}) {
  const { config } = usePlatformConfig();
  const {
    shiftSessions,
    isOnline,
    connectedSince,
    highDemand,
    preferences,
    updatePreferences,
  } = useRiderOperations();
  const { language, locale, setLanguage } = useTranslation();
  const es = language === "es";
  const tx = (spanish: string, english: string) => (es ? spanish : english);
  const [now, setNow] = useState(() => Date.now());
  const [earningsTab, setEarningsTab] = useState<"activity" | "summary">("activity");
  const [opportunityTab, setOpportunityTab] = useState<"bonuses" | "referrals">("bonuses");
  const [navigation, setNavigation] = useRiderNavigationPreference();
  const [testNotice, setTestNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    setNow(Date.now());
    const intervalId = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(intervalId);
  }, [open]);

  const weekStart = startOfWeek(now);
  const payout = (order: Order) =>
    calculateOrderFinancials(order, config).riderFeePi + (order.riderPerformanceBonusPi ?? 0);
  const deliveredAt = (order: Order) => order.deliveredAt ?? order.createdAt;
  const weekOrders = deliveredOrders
    .filter((order) => deliveredAt(order) >= weekStart)
    .sort((a, b) => deliveredAt(b) - deliveredAt(a));
  const weekEarnings = weekOrders.reduce((sum, order) => sum + payout(order), 0);

  // Connected time this week (the demo's shared shift).
  const sessions =
    isOnline && connectedSince !== null
      ? [...shiftSessions, { startedAt: connectedSince, endedAt: now }]
      : shiftSessions;
  const weekConnectedMs = sessions.reduce(
    (sum, session) =>
      sum + Math.max(0, session.endedAt - Math.max(weekStart, session.startedAt)),
    0,
  );
  const weekHours = weekConnectedMs / 3_600_000;
  const perHour = weekHours >= 0.01 ? weekEarnings / weekHours : null;

  // Closed weeks with real deliveries (up to 4).
  const closedWeeks = Array.from({ length: 4 }, (_, index) => {
    const start = weekStart - (index + 1) * WEEK_MS;
    const orders = deliveredOrders.filter(
      (order) => deliveredAt(order) >= start && deliveredAt(order) < start + WEEK_MS,
    );
    return {
      start,
      count: orders.length,
      earnings: orders.reduce((sum, order) => sum + payout(order), 0),
    };
  }).filter((week) => week.count > 0);

  const formatDay = (at: number) =>
    new Date(at).toLocaleDateString(es ? "es-AR" : "en-US", { day: "2-digit", month: "short" });
  const formatDateTime = (at: number) =>
    new Date(at).toLocaleString(es ? "es-AR" : "en-US", { dateStyle: "short", timeStyle: "short" });

  const referralCode = `PIONEER-${username.replace(/[^a-z0-9]/gi, "").toUpperCase() || "DEMO"}`;

  function tabs<T extends string>(
    items: readonly (readonly [T, string])[],
    current: T,
    onChange: (value: T) => void,
  ) {
    return (
      <div role="tablist" className="grid grid-cols-2 gap-1 rounded-xl bg-secondary p-1">
        {items.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={current === id}
            onClick={() => onChange(id)}
            className={`rounded-lg py-2 text-sm font-semibold ${
              current === id ? "bg-card text-pi-violet-700 shadow-sm" : "text-muted-foreground"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
    );
  }

  function renderEarnings() {
    return (
      <div className="flex flex-col gap-4 p-4">
        {tabs(
          [
            ["activity", tx("Actividad", "Activity")],
            ["summary", tx("Resumen", "Summary")],
          ] as const,
          earningsTab,
          setEarningsTab,
        )}
        {earningsTab === "activity" ? (
          <>
            <section className="rounded-2xl bg-pi-violet-700 p-4 text-white">
              <p className="text-xs font-semibold uppercase tracking-wide text-white/70">
                {tx("Ganancia de esta semana", "This week's earnings")} · {tx("desde", "since")}{" "}
                {formatDay(weekStart)}
              </p>
              <p className="mt-1 text-3xl font-black tabular-nums">
                <Price amount={weekEarnings} className="text-white [&_span]:text-white/80" />
              </p>
              <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-white/10 p-2">
                  <dt className="text-xs text-white/70">{tx("Entregas", "Deliveries")}</dt>
                  <dd className="text-sm font-bold tabular-nums">{weekOrders.length}</dd>
                </div>
                <div className="rounded-xl bg-white/10 p-2">
                  <dt className="text-xs text-white/70">{tx("Conectado", "Connected")}</dt>
                  <dd className="text-sm font-bold tabular-nums">{weekHours.toFixed(1)} h</dd>
                </div>
                <div className="rounded-xl bg-white/10 p-2">
                  <dt className="text-xs text-white/70">{tx("Por hora", "Per hour")}</dt>
                  <dd className="text-sm font-bold tabular-nums">
                    {perHour === null ? "—" : `π ${formatPi(perHour)}`}
                  </dd>
                </div>
              </dl>
            </section>
            <p className="text-xs text-muted-foreground">
              {tx(
                "Cálculo local desde tus pedidos entregados (tarifa + bono). Equivalente local estimado. No es un pago en Mainnet; las horas son las del turno compartido de la demo.",
                "Local calculation from your delivered orders (fee + bonus). Estimated local equivalent. Not a Mainnet payout; hours come from the demo's shared shift.",
              )}
            </p>
            <h3 className="text-sm font-bold">{tx("Entregas completadas", "Completed deliveries")}</h3>
            {weekOrders.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                {tx("Todavía no completaste entregas esta semana.", "No deliveries completed this week yet.")}
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {weekOrders.map((order) => {
                  const financials = calculateOrderFinancials(order, config);
                  const bonus = order.riderPerformanceBonusPi ?? 0;
                  return (
                    <li key={order.id} className="rounded-2xl border border-border bg-card p-3">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold">{order.id}</p>
                          <p className="text-xs text-muted-foreground">
                            {formatDateTime(deliveredAt(order))} · {financials.distanceKm} km
                          </p>
                        </div>
                        <Price amount={payout(order)} />
                      </div>
                      <dl className="mt-2 grid grid-cols-2 gap-1 border-t border-border pt-2 text-xs">
                        <dt className="text-muted-foreground">{tx("Tarifa de envío", "Delivery fee")}</dt>
                        <dd className="text-right tabular-nums">π {formatPi(financials.riderFeePi)}</dd>
                        <dt className="text-muted-foreground">{tx("Bono de rendimiento", "Performance bonus")}</dt>
                        <dd className="text-right tabular-nums">π {formatPi(bonus)}</dd>
                      </dl>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        ) : (
          <ul className="flex flex-col gap-2">
            <li className="flex items-center justify-between gap-3 rounded-2xl border-2 border-pi-violet-700 bg-card p-3">
              <div>
                <p className="text-sm font-semibold">
                  {tx("Semana del", "Week of")} {formatDay(weekStart)}
                </p>
                <p className="text-xs font-semibold text-pi-violet-700">
                  {tx("En progreso", "In progress")} · {weekOrders.length} {tx("entregas", "deliveries")}
                </p>
              </div>
              <Price amount={weekEarnings} />
            </li>
            {closedWeeks.length === 0 ? (
              <li className="rounded-2xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                {tx("Sin semanas cerradas todavía.", "No closed weeks yet.")}
              </li>
            ) : (
              closedWeeks.map((week) => (
                <li
                  key={week.start}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card p-3"
                >
                  <div>
                    <p className="text-sm font-semibold">
                      {tx("Semana del", "Week of")} {formatDay(week.start)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {tx("Cerrada", "Closed")} · {week.count} {tx("entregas", "deliveries")}
                    </p>
                  </div>
                  <Price amount={week.earnings} />
                </li>
              ))
            )}
            <li className="text-xs text-muted-foreground">
              {tx(
                "Semanas calculadas desde tus entregas guardadas en este navegador. Pago pendiente: la liquidación real llega con Pi Testnet (Fase 6).",
                "Weeks calculated from deliveries saved in this browser. Payout pending: real settlement comes with Pi Testnet (Phase 6).",
              )}
            </li>
          </ul>
        )}
      </div>
    );
  }

  function renderOpportunities() {
    const count = weekOrders.length;
    const nextStage = RIDER_CHALLENGE_STAGES.find((stage) => count < stage.deliveries) ?? null;
    const maxDeliveries = RIDER_CHALLENGE_STAGES[RIDER_CHALLENGE_STAGES.length - 1].deliveries;
    const progress = Math.min(100, (count / maxDeliveries) * 100);
    return (
      <div className="flex flex-col gap-4 p-4">
        {tabs(
          [
            ["bonuses", tx("Logros y Bonos", "Achievements and bonuses")],
            ["referrals", tx("Referidos", "Referrals")],
          ] as const,
          opportunityTab,
          setOpportunityTab,
        )}
        {opportunityTab === "bonuses" ? (
          <>
            {highDemand ? (
              <section className="rounded-2xl border border-pi-gold-400 bg-pi-gold-100 p-4 text-pi-gold-700">
                <p className="flex items-center gap-1.5 text-sm font-bold">
                  <Sparkles className="size-4" aria-hidden="true" />
                  {tx("Extra activo · Alta demanda / Clima", "Active extra · High demand / Weather")}
                </p>
                <p className="mt-1 text-2xl font-black">
                  +{DEMAND_EXTRA_OMNI} $OMNI {tx("por entrega", "per delivery")}
                </p>
                <p className="mt-1 text-xs">
                  {tx("En la franja pico mientras dure la alta demanda.", "During the peak window while high demand lasts.")}
                </p>
                <p className="mt-2 text-xs">
                  {tx(
                    "Demo · modelo propuesto: se financiaría con un recargo dinámico del envío visible para el cliente, sin costo oculto. Todavía no se acredita.",
                    "Demo · proposed model: it would be funded by a dynamic delivery surcharge shown to the customer, with no hidden cost. Not credited yet.",
                  )}
                </p>
              </section>
            ) : (
              <section className="rounded-2xl border border-dashed border-border p-4 text-xs text-muted-foreground">
                <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <Sparkles className="size-4 text-pi-violet-700" aria-hidden="true" />
                  {tx("Sin extra activo ahora", "No active extra right now")}
                </p>
                <p className="mt-1">
                  {tx(
                    "Cuando haya alta demanda o mal clima vas a ver acá el extra por entrega.",
                    "When there is high demand or bad weather, the per-delivery extra shows here.",
                  )}
                </p>
              </section>
            )}

            <section className="rounded-2xl border border-border bg-card p-4">
              <p className="flex items-center gap-1.5 text-sm font-bold">
                <Trophy className="size-4 text-pi-gold-400" aria-hidden="true" />
                {tx("Desafío semanal por etapas", "Weekly staged challenge")}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {nextStage
                  ? tx(
                      `${count} entregas esta semana · te faltan ${nextStage.deliveries - count} para la próxima etapa.`,
                      `${count} deliveries this week · ${nextStage.deliveries - count} more to the next stage.`,
                    )
                  : tx(
                      `${count} entregas esta semana · completaste todas las etapas.`,
                      `${count} deliveries this week · all stages completed.`,
                    )}
              </p>
              <div
                role="progressbar"
                aria-label={tx("Progreso del desafío", "Challenge progress")}
                aria-valuemin={0}
                aria-valuemax={maxDeliveries}
                aria-valuenow={Math.min(count, maxDeliveries)}
                className="relative mt-3 h-2.5 overflow-hidden rounded-full bg-secondary"
              >
                <div className="h-full rounded-full bg-pi-violet-700" style={{ width: `${progress}%` }} />
              </div>
              <ol className="mt-3 flex flex-col gap-2">
                {RIDER_CHALLENGE_STAGES.map((stage, index) => {
                  const done = count >= stage.deliveries;
                  return (
                    <li
                      key={stage.deliveries}
                      className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2 text-sm ${
                        done ? "border-pi-violet-700 bg-pi-violet-700/5" : "border-border"
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <span
                          className={`flex size-5 items-center justify-center rounded-full text-xs font-bold ${
                            done ? "bg-pi-violet-700 text-white" : "bg-secondary text-muted-foreground"
                          }`}
                        >
                          {done ? <Check className="size-3" aria-hidden="true" /> : index + 1}
                        </span>
                        {tx(`Etapa ${index + 1}: ${stage.deliveries} entregas`, `Stage ${index + 1}: ${stage.deliveries} deliveries`)}
                      </span>
                      <span className={`font-bold ${done ? "text-pi-violet-700" : "text-muted-foreground"}`}>
                        +{stage.omni} $OMNI
                      </span>
                    </li>
                  );
                })}
              </ol>
              <p className="mt-2 text-xs text-muted-foreground">
                {tx(
                  "Demo: el progreso usa tus entregas reales de la semana; la recompensa todavía no se acredita.",
                  "Demo: progress uses your real deliveries this week; the reward is not credited yet.",
                )}
              </p>
            </section>
          </>
        ) : (
          <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
            <p className="text-sm font-bold">{tx("Invitá Pioneers a OmniDrop", "Invite Pioneers to OmniDrop")}</p>
            <p className="text-xs text-muted-foreground">
              {tx(
                "Compartí tu código con nuevos riders o comercios. Cuando completen sus primeras 5 entregas (riders) o 5 pedidos (comercios), sumás +30 $OMNI.",
                "Share your code with new riders or stores. When they complete their first 5 deliveries (riders) or 5 orders (stores), you get +30 $OMNI.",
              )}
            </p>
            <div className="flex items-center justify-between gap-2 rounded-xl border-2 border-dashed border-pi-violet-700/40 bg-pi-violet-700/5 px-3 py-3">
              <span className="font-mono text-base font-black tracking-wider text-pi-violet-700">
                {referralCode}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(referralCode);
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 2000);
                  } catch {
                    setCopied(false);
                  }
                }}
                className="rounded-xl"
              >
                {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
                {copied ? tx("Copiado", "Copied") : tx("Copiar", "Copy")}
              </Button>
            </div>
            {typeof navigator !== "undefined" && "share" in navigator && (
              <Button
                type="button"
                onClick={() => {
                  void navigator
                    .share({
                      title: "OmniDrop π",
                      text: tx(
                        `Sumate a OmniDrop con mi código ${referralCode}`,
                        `Join OmniDrop with my code ${referralCode}`,
                      ),
                    })
                    .catch(() => undefined);
                }}
                className="rounded-xl bg-pi-violet-700 text-white hover:bg-pi-violet-700"
              >
                <Share2 className="size-4" aria-hidden="true" />
                {tx("Compartir código", "Share code")}
              </Button>
            )}
            <p className="text-xs text-muted-foreground">
              {tx(
                "Demo: el código no se registra todavía y la recompensa no se acredita.",
                "Demo: the code is not registered yet and the reward is not credited.",
              )}
            </p>
          </section>
        )}
      </div>
    );
  }

  function testNotification() {
    const message = tx(
      "🔔 Prueba: ¡nuevo pedido disponible! Así vas a ver los avisos.",
      "🔔 Test: new order available! This is how alerts look.",
    );
    setTestNotice(message);
    window.setTimeout(() => setTestNotice(null), 4000);
    try {
      const AudioContextClass =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioContextClass) {
        const audio = new AudioContextClass();
        const oscillator = audio.createOscillator();
        const gain = audio.createGain();
        oscillator.type = "sine";
        oscillator.frequency.value = 880;
        gain.gain.setValueAtTime(0.15, audio.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.6);
        oscillator.connect(gain).connect(audio.destination);
        oscillator.start();
        oscillator.stop(audio.currentTime + 0.6);
        oscillator.onended = () => void audio.close();
      }
      navigator.vibrate?.(200);
    } catch {
      // Sound and vibration are optional; the visual notice is enough.
    }
  }

  function renderSettings() {
    const options: { id: RiderNavigationPreference; label: string }[] = [
      { id: "in_app", label: tx("Mapa integrado en la app", "In-app map") },
      { id: "google", label: "Google Maps" },
      { id: "osm", label: "OpenStreetMap" },
    ];
    return (
      <div className="flex flex-col gap-4 p-4">
        <section className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4">
          <p className="text-sm font-bold">{tx("Notificaciones", "Notifications")}</p>
          <Button type="button" onClick={testNotification} className="rounded-xl bg-pi-violet-700 text-white hover:bg-pi-violet-700">
            <BellRing className="size-4" aria-hidden="true" />
            {tx("Comprobar notificaciones", "Test notifications")}
          </Button>
          {testNotice && (
            <p role="status" className="animate-pulse rounded-xl border border-pi-violet-700/40 bg-pi-violet-700/10 p-3 text-sm font-semibold text-pi-violet-700">
              {testNotice}
            </p>
          )}
          <label className="flex items-center justify-between gap-3 pt-1 text-sm">
            <span>{tx("Avisos de pedidos en la app", "In-app order updates")}</span>
            <input
              type="checkbox"
              checked={preferences.inAppOrderUpdates}
              onChange={(event) => updatePreferences({ inAppOrderUpdates: event.target.checked })}
              className="size-4 accent-primary"
            />
          </label>
          <label className="flex items-center justify-between gap-3 text-sm">
            <span>{tx("Recordatorios de turno", "Shift reminders")}</span>
            <input
              type="checkbox"
              checked={preferences.shiftReminders}
              onChange={(event) => updatePreferences({ shiftReminders: event.target.checked })}
              className="size-4 accent-primary"
            />
          </label>
        </section>

        <section className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4">
          <p className="flex items-center gap-1.5 text-sm font-bold">
            <Navigation className="size-4 text-pi-violet-700" aria-hidden="true" />
            {tx("Navegación preferida", "Preferred navigation")}
          </p>
          <div role="radiogroup" className="flex flex-col gap-1.5">
            {options.map((option) => (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={navigation === option.id}
                onClick={() => setNavigation(option.id)}
                className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-left text-sm ${
                  navigation === option.id
                    ? "border-pi-violet-700 bg-pi-violet-700/5 font-semibold text-pi-violet-700"
                    : "border-border"
                }`}
              >
                {option.label}
                {navigation === option.id && <Check className="size-4" aria-hidden="true" />}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {navigation === "in_app"
              ? tx("Usás el mapa de la app.", "You use the in-app map.")
              : tx(
                  "En tus pedidos activos vas a ver \"Abrir ruta GPS\" hacia el comercio o el domicilio del cliente.",
                  "Your active orders show \"Open GPS route\" to the store or the customer's address.",
                )}
          </p>
        </section>

        <section className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4">
          <p className="text-sm font-bold">{tx("Idioma", "Language")}</p>
          <div className="grid grid-cols-3 gap-2">
            {LANGUAGE_OPTIONS.map((option) => (
              <Button
                key={option.id}
                type="button"
                variant={locale === option.id ? "default" : "outline"}
                aria-pressed={locale === option.id}
                onClick={() => setLanguage(option.id)}
                className="h-auto flex-col gap-0 py-2"
              >
                <span className="text-sm font-bold">{option.short}</span>
                <span className="text-xs font-normal">{option.native}</span>
              </Button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {tx(
              "Algunas pantallas nuevas todavía se muestran en inglés en 中文, हिन्दी y 한국어.",
              "Some newer screens still show in English in 中文, हिन्दी and 한국어.",
            )}
          </p>
        </section>

        <section className="flex flex-col gap-1 rounded-2xl border border-border bg-card p-2">
          <a
            href="/privacy"
            className="flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-sm hover:bg-secondary"
          >
            <span className="flex items-center gap-2">
              <ShieldCheck className="size-4 text-pi-violet-700" aria-hidden="true" />
              {tx("Política de Privacidad", "Privacy Policy")}
            </span>
            <ExternalLink className="size-3.5 text-muted-foreground" aria-hidden="true" />
          </a>
          <a
            href="/terms"
            className="flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-sm hover:bg-secondary"
          >
            <span className="flex items-center gap-2">
              <FileText className="size-4 text-pi-violet-700" aria-hidden="true" />
              {tx("Términos y Condiciones", "Terms and Conditions")}
            </span>
            <ExternalLink className="size-3.5 text-muted-foreground" aria-hidden="true" />
          </a>
        </section>
      </div>
    );
  }

  const titles: Record<RiderHubView, [string, string]> = {
    earnings: [tx("Pagos y ganancias", "Payments and earnings"), tx("Lo que ganaste repartiendo.", "What you earned delivering.")],
    opportunities: [tx("Oportunidades", "Opportunities"), tx("Extras, desafíos y referidos.", "Extras, challenges and referrals.")],
    settings: [tx("Configuración", "Settings"), tx("Avisos, navegación y legales.", "Alerts, navigation and legal.")],
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        closeLabel={tx("Cerrar", "Close")}
        className="mx-auto h-[90dvh] w-full max-w-md gap-0 overflow-y-auto rounded-t-3xl p-0"
      >
        <SheetHeader className="border-b border-border p-4 pr-14 text-left">
          <SheetTitle>{titles[view][0]}</SheetTitle>
          <SheetDescription>{titles[view][1]}</SheetDescription>
        </SheetHeader>
        {view === "earnings" ? renderEarnings() : view === "opportunities" ? renderOpportunities() : renderSettings()}
      </SheetContent>
    </Sheet>
  );
}
