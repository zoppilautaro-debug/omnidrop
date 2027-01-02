"use client";

import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useOmniNavigation } from "@/contexts/omnidrop-navigation-context";
import { useMerchantOperations } from "@/contexts/merchant-operations-context";
import { usePlatformConfig } from "@/contexts/platform-config-context";
import { useTranslation } from "@/lib/i18n";
import { updateFirst } from "@/lib/omnidrop/native-alerts";
import { isPublished } from "@/lib/omnidrop/own-stores";
import { eligibleWindows, STORE_ZONE, validSchedule, type HoursAction, type Schedule, type Slot } from "@/lib/omnidrop/store-availability";
import { isMainnetBlocked } from "@/lib/system-config";

/** The own store of a merchant takes orders once it is approved, and none in Mainnet, where the payments are closed. */
function useTakesOrders(storeId: string): boolean {
  const own = useMerchantOperations().ownStores[storeId];
  return own === undefined || (isPublished(own) && !isMainnetBlocked());
}

export function StoreStatus({ storeId, merchant = false }: { storeId: string; merchant?: boolean }) {
  const { availability } = useMerchantOperations();
  const takesOrders = useTakesOrders(storeId);
  const { isActorActive } = usePlatformConfig();
  const { t, locale } = useTranslation();
  const a = availability(storeId, isActorActive(storeId));
  const time = (at: number, weekday = false) => new Date(at).toLocaleString(locale, {
    timeZone: STORE_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    ...(weekday && { weekday: "short" }),
  });
  let label: string;
  let dot = "bg-red-600";
  switch (a.status) {
    case "open":
      dot = "bg-emerald-500";
      label = t("ui.merchantView.open");
      if (merchant && takesOrders) label += " · " + t("storeHours.takingOrders");
      if (a.nextClosingAt) label += " · " + t("storeHours.closesAt", { time: time(a.nextClosingAt) });
      break;
    case "high_demand":
    case "paused":
      dot = "bg-amber-500";
      label = t("ui.merchantView.highDemand") + " · " + (a.resumesAt
        ? t("storeHours.pausedUntil", { time: time(a.resumesAt) })
        : t("storeHours.paused"));
      break;
    case "awaiting_confirmation":
      dot = "bg-amber-500";
      label = t("storeHours.awaiting");
      break;
    case "unknown":
    case "suspended":
      label = t("customer.browse.paused");
      break;
    default:
      label = t("ui.merchantView.closed");
      if (merchant) label += " · " + t("merchant.noNew");
      if (a.nextOpeningAt) label += " · " + t("storeHours.nextOpening", { time: time(a.nextOpeningAt, true) });
  }
  return (
    <span className="mt-1 block text-xs font-semibold leading-relaxed">
      <span aria-hidden="true" className={`me-1.5 inline-block size-2.5 rounded-full ${dot}`} />{label}
    </span>
  );
}

const control = "min-h-11 min-w-0 rounded-xl border bg-background px-0.5 text-xs font-semibold [overflow-wrap:anywhere] min-[360px]:px-2 min-[360px]:text-sm disabled:not-aria-pressed:opacity-50 aria-pressed:bg-[#154036] aria-pressed:text-white";
const defaultSchedule = (): Schedule => ({
  enabled: false,
  weekly: Array.from({ length: 7 }, () => [{ start: "08:00", end: "18:00" }]),
});

/** One change to the store's hours at a time: saving, and whether it failed. */
function useHoursAction(storeId: string, preview: boolean) {
  const { updateHours } = useMerchantOperations();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function send(action: HoursAction): Promise<boolean> {
    setFailed(false);
    setBusy(true);
    try {
      await updateHours(storeId, action, preview);
      return true;
    } catch {
      setFailed(true);
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, failed, send };
}

function HoursResult({ busy, failed }: { busy: boolean; failed: boolean }) {
  const { t } = useTranslation();
  return <>
    {busy && <p role="status">{t("common.saving")}</p>}
    {failed && <p role="alert">{t("common.notConfirmed")}</p>}
  </>;
}

/** One line with the state of the store, on the dark header: its controls open below, by themselves when it is time to open. */
export function StoreHoursPanel({ storeId, owner, preview, onEditHours }: {
  storeId: string; owner: boolean; preview: boolean; onEditHours: () => void;
}) {
  const { ready, hours, availability } = useMerchantOperations();
  const { isActorActive } = usePlatformConfig();
  const { t } = useTranslation();
  const { busy, failed, send } = useHoursAction(storeId, preview);
  const saved = hours.storeSchedules[storeId];
  const a = availability(storeId, isActorActive(storeId));
  const timeToOpen = useTakesOrders(storeId) && a.status === "awaiting_confirmation";
  const paused = a.status === "paused" || a.status === "high_demand";
  const outside = saved?.enabled && !a.currentStart;
  const metrics = hours.storeOpeningMetrics[storeId];
  const count = eligibleWindows(saved, metrics, Date.now());

  return (
    <details open={timeToOpen} className="group">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-2xl bg-white/10 px-3.5 pb-1.5 pt-0.5 hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-pi-gold-400 [&::-webkit-details-marker]:hidden">
        <span className="sr-only">{t("ui.merchantView.storeStatus")}</span>
        <span role="status" className="min-w-0 flex-1"><StoreStatus storeId={storeId} merchant /></span>
        <ChevronDown className="mt-1 size-5 shrink-0 text-pi-gold-400 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="mt-2 space-y-3 rounded-2xl bg-card p-3 text-foreground">
      {timeToOpen && (
        <p role="alert" className="rounded-xl bg-amber-100 p-3 text-sm text-amber-950">
          🔔 {t("storeHours.timeToOpen")}
        </p>
      )}
      {a.status === "opening_soon" && <p className="text-sm">{t("storeHours.startsSoon")}</p>}
      {!a.canAcceptOrders && <p className="text-xs">{t("ui.merchantView.ordersAlreadyAcceptedContinue")}</p>}
      <fieldset disabled={!ready || busy || a.status === "suspended"} className="grid min-w-0 grid-cols-3 gap-2">
        <button type="button" className={control} aria-pressed={a.canAcceptOrders} disabled={a.canAcceptOrders}
          onClick={() => { if (preview || !updateFirst()) void send({ type: "open" }); }}>
          {outside && !a.canAcceptOrders ? t("storeHours.openOneHour") : t("ui.merchantView.open")}
        </button>
        <button type="button" className={control} aria-pressed={paused} disabled={!a.canAcceptOrders && !paused}
          onClick={() => send({ type: "pause", minutes: null })}>{t("ui.merchantView.highDemand")}</button>
        <button type="button" className={control} aria-pressed={a.status === "closed" || a.status === "opening_soon"}
          onClick={() => send({ type: "close" })}>{t("ui.merchantView.closed")}</button>
        {paused && <>
          {([15, 30] as const).map(minutes => (
            <button type="button" className={control} key={minutes} onClick={() => send({ type: "pause", minutes })}>{minutes} {t("rider.minuteUnit")}</button>
          ))}
          <button type="button" className={control} onClick={() => send({ type: "resume" })}>{t("ui.riderStatusSheet.resume")}</button>
        </>}
      </fieldset>
      <HoursResult busy={busy} failed={failed} />
      {owner && <>
        <button type="button" onClick={onEditHours}
          className="flex min-h-11 w-full items-center justify-between gap-2 border-t text-start text-sm font-bold">
          {t("storeHours.title")}
          <ChevronRight className="size-4 shrink-0 rtl:-scale-x-100" aria-hidden="true" />
        </button>
        <div className="rounded-xl bg-secondary p-3 text-sm">
          <strong>{t("storeHours.punctuality")} · {count ? Math.round((metrics?.onTime ?? 0) * 100 / count) + "%" : "—"}</strong>
          <p className="text-xs">{t("storeHours.punctualityAbout")} · {metrics?.onTime ?? 0}/{count}</p>
        </div>
      </>}
      </div>
    </details>
  );
}

/** NAV-4: the weekly hours on their own page. Leaving with changes asks first. */
export function StoreHoursEditor({ storeId, preview }: { storeId: string; preview: boolean }) {
  const { ready, hours } = useMerchantOperations();
  const { locale, t } = useTranslation();
  const { setHold } = useOmniNavigation();
  const [draft, setDraft] = useState<Schedule>();
  const { busy, failed, send } = useHoursAction(storeId, preview);
  const saved = hours.storeSchedules[storeId];
  const schedule = draft ?? saved ?? defaultSchedule();
  const changed = draft !== undefined && JSON.stringify(draft) !== JSON.stringify(saved ?? defaultSchedule());
  useEffect(() => {
    setHold("store/hours", changed ? "ask" : null);
    return () => setHold("store/hours", null);
  }, [changed, setHold]);
  const dayName = (day: number) => new Date(Date.UTC(2024, 0, 1 + day)).toLocaleDateString(locale, { weekday: "long", timeZone: "UTC" });
  const changeDay = (day: number, slots: Slot[]) =>
    setDraft({ ...schedule, weekly: schedule.weekly.map((old, index) => day === index ? slots : old) });
  async function save() {
    if (await send({ type: "schedule", schedule })) setDraft(undefined);
  }

  return (
    <section className="space-y-3 rounded-2xl border bg-card px-4 py-3">
      <fieldset disabled={!ready || busy} className="min-w-0 space-y-3">
        <select className={control + " w-full"} aria-label={t("storeHours.mode")} value={schedule.enabled ? "weekly" : "manual"}
          onChange={event => setDraft(event.target.value === "weekly"
            ? { ...schedule, enabled: true }
            : { ...(saved ?? defaultSchedule()), enabled: false })}>
          <option value="manual">{t("storeHours.manual")}</option>
          <option value="weekly">{t("storeHours.weekly")}</option>
        </select>
        {schedule.enabled && <>
          <p className="text-xs">{t(schedule.automatic ? "storeHours.standard" : "storeHours.about")}</p>
          {schedule.weekly.map((slots, day) => (
            <div key={day} className="space-y-2 border-t pt-2">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <strong className="text-sm capitalize">{dayName(day)}</strong>
                <button type="button" className={control} onClick={() => setDraft({ ...schedule, weekly: schedule.weekly.map(() => slots) })}>
                  {t("storeHours.copyToAll")}
                </button>
              </div>
              {!slots.length && <p className="text-xs">{t("ui.merchantView.closed")}</p>}
              {slots.map((slot, index) => (
                <div className="grid grid-cols-[1fr_1fr_44px] gap-1" key={index}>
                  {(["start", "end"] as const).map(field => (
                    <label key={field} className="min-w-0 text-xs">
                      {t(`storeHours.${field}`)}
                      <input type="time" className="block min-h-11 w-full min-w-0 rounded-lg border bg-background text-sm"
                        value={slot[field]} aria-label={`${dayName(day)} ${index + 1}: ${t(`storeHours.${field}`)}`}
                        onChange={event => changeDay(day, slots.map((old,i) => i === index ? { ...slot, [field]: event.target.value } : old))} />
                    </label>
                  ))}
                  <button type="button" className={control + " self-end"} aria-label={`${t("ui.merchantView.remove")}: ${dayName(day)} ${index + 1}`}
                    onClick={() => changeDay(day, slots.filter((_,i) => i !== index))}>×</button>
                </div>
              ))}
              <button type="button" className={control} disabled={slots.length >= 8}
                onClick={() => changeDay(day, [...slots, { start: "", end: "" }])}>
                + {t("storeHours.addSlot")}
              </button>
            </div>
          ))}
        </>}
        {!validSchedule(schedule) && <p role="alert" className="text-sm">{t("storeHours.invalid")}</p>}
        <button type="button" className={control + " w-full"} disabled={!draft || !validSchedule(schedule)}
          onClick={() => void save()}>{t("storeHours.save")}</button>
      </fieldset>
      <HoursResult busy={busy} failed={failed} />
    </section>
  );
}
