import { PILOT_STORE_HOURS } from "@/lib/omnidrop/data";
import { isOwnStoreId } from "@/lib/omnidrop/own-stores";

// The only city currently accepting delivery quotes is Mar del Plata.
// Its civil time is UTC-03 year-round. Never use the customer's device zone.
export const STORE_ZONE = "America/Argentina/Buenos_Aires";
const minute = 60_000;
const day = 1440 * minute;
const offset = -180 * minute;
export type Slot = { start: string; end: string };
/** automatic: standard pilot hours, never saved; the store opens by itself, with no confirmation. */
export type Schedule = { enabled: boolean; weekly: Slot[][]; since?: number; automatic?: true };
export type Opening = { confirmedStart?: number; openUntil?: number; closedUntil?: number };
export type Metrics = { onTime: number; late: number; priorWindows?: number; lastStart?: number };
export type Hours = {
  storeSchedules: Record<string, Schedule>;
  storeOpeningStates: Record<string, Opening>;
  storeOpeningMetrics: Record<string, Metrics>;
};
export type HoursAction =
  | { type: "schedule"; schedule: Schedule }
  | { type: "open" | "close" | "resume" }
  | { type: "pause"; minutes: 15 | 30 | null };
type Pause = { since: number; until: number | null };
export type Operations = Hours & {
  storeClosures: Record<string, number>;
  storePauses: Record<string, Pause>;
};
type Input = {
  storeId: string; schedule?: Schedule; openingState?: Opening; pause?: Pause | null;
  closure?: number; actorActive: boolean; now: number;
};
export type Availability = {
  status: "open" | "high_demand" | "paused" | "closed" | "opening_soon" |
    "awaiting_confirmation" | "suspended" | "unknown";
  canAcceptOrders: boolean;
  nextOpeningAt: number | null;
  nextClosingAt: number | null;
  currentStart: number | null;
  resumesAt: number | null;
};

const clock = /^([01]\d|2[0-3]):[0-5]\d$/;
function minutes(time: string) {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
}

// Monday first. Intervals are half-open. An earlier end crosses midnight.
export function validSchedule(value: unknown): value is Schedule {
  const s = value as Schedule | undefined;
  if (typeof s?.enabled !== "boolean" || !Array.isArray(s.weekly) || s.weekly.length !== 7) return false;
  const spans: [number, number][] = [];
  for (const [index, slots] of s.weekly.entries()) {
    if (!Array.isArray(slots) || slots.length > 8) return false;
    for (const slot of slots) {
      if (typeof slot?.start !== "string" || typeof slot.end !== "string" ||
          !clock.test(slot.start) || !clock.test(slot.end) || slot.start === slot.end) return false;
      const start = index * 1440 + minutes(slot.start);
      const end = index * 1440 + minutes(slot.end) + (slot.end < slot.start ? 1440 : 0);
      spans.push([start, end]);
    }
  }
  spans.sort((a,b) => a[0] - b[0]);
  return (!s.enabled || spans.length > 0) && spans.every(([,end], i) =>
    end <= (spans[i + 1]?.[0] ?? spans[0][0] + 7 * 1440));
}

const STANDARD_SCHEDULES: Record<string, Schedule> = Object.fromEntries(
  Object.entries(PILOT_STORE_HOURS).map(([id, weekly]) => [id, { enabled: true, weekly, automatic: true }]),
);

/** The pilot's schedules: what each store saved (also "manual") and the standard hours for the rest. */
export function withStandardHours(saved: Record<string, Schedule> = {}): Record<string, Schedule> {
  return { ...STANDARD_SCHEDULES, ...saved };
}

function windows(s: Schedule, now: number, daysBack = 1) {
  const today = Math.floor((now + offset) / day) * day;
  const weekday = (new Date(today).getUTCDay() + 6) % 7;
  const result: { start: number; end: number }[] = [];
  for (let i = -daysBack; i <= 7; i++) {
    const midnight = today + i * day - offset;
    for (const slot of s.weekly[((weekday + i) % 7 + 7) % 7]) {
      result.push({
        start: midnight + minutes(slot.start) * minute,
        end: midnight + minutes(slot.end) * minute + (slot.end < slot.start ? day : 0),
      });
    }
  }
  return result.sort((a,b) => a.start - b.start);
}

export function resolveStoreAvailability(input: Input): Availability {
  const { schedule, openingState: state, now, closure, pause } = input;
  const result: Availability = {
    status: "unknown", canAcceptOrders: false, nextOpeningAt: null, nextClosingAt: null,
    currentStart: null, resumesAt: null,
  };
  const status = (status: Availability["status"]): Availability =>
    ({ ...result, status, canAcceptOrders: status === "open" });
  if (!input.actorActive) return status("suspended");
  if (!input.storeId || !Number.isFinite(now) || (schedule?.enabled && !validSchedule(schedule))) return result;
  const slots = schedule?.enabled ? windows(schedule, now) : [];
  const current = slots.find(w => w.start <= now && now < w.end);
  result.currentStart = current?.start ?? null;
  result.nextClosingAt = current?.end ?? null;
  result.nextOpeningAt = slots.find(w => w.start > now)?.start ?? null;
  // An own store starts closed: it takes orders once its merchant opens it or saves its hours.
  if (closure !== undefined || (isOwnStoreId(input.storeId) && !schedule && !state)) {
    return { ...status("closed"), nextOpeningAt: null };
  }
  if (state?.closedUntil && now < state.closedUntil) return status("closed");
  if (pause && (pause.until === null || pause.until > now)) {
    result.resumesAt = pause.until;
    return status(pause.until === null ? "high_demand" : "paused");
  }
  if (state?.openUntil && now < state.openUntil) {
    result.nextClosingAt = state.openUntil;
    return status("open");
  }
  if (!schedule?.enabled) return status("open");
  if (current) return status(schedule.automatic || state?.confirmedStart === current.start ? "open" : "awaiting_confirmation");
  return status(result.nextOpeningAt !== null && result.nextOpeningAt - now <= 30 * minute ? "opening_soon" : "closed");
}

export function availabilityFor(data: Omit<Operations, "storeOpeningMetrics">, storeId: string, now: number, actorActive = true) {
  return resolveStoreAvailability({
    storeId, now, actorActive, schedule: data.storeSchedules[storeId],
    openingState: data.storeOpeningStates[storeId], pause: data.storePauses[storeId],
    closure: data.storeClosures[storeId],
  });
}

// Count weekly occurrences arithmetically, even if no device was online.
// Freeze the elapsed denominator when hours change. An in-progress grace
// period is counted only once the shop confirms or the five minutes elapse.
export function eligibleWindows(schedule: Schedule | undefined, metrics: Metrics | undefined, now: number) {
  let count = metrics?.priorWindows ?? 0;
  if (!schedule?.enabled || !schedule.since) return count;
  const since = schedule.since;
  const week = 7 * day;
  const last = Math.max(now - 5 * minute - 1, metrics?.lastStart ?? 0);
  for (const { start } of windows(schedule, since)) {
    if (start >= since && start < since + week && start <= last) {
      count += 1 + Math.floor((last - start) / week);
    }
  }
  return count;
}

// Same transitions in preview and on the server. No timestamps or scores from callers.
// standard: the pilot, where a store with no saved hours follows the standard ones.
export function changeHours(
  data: Operations, id: string, action: HoursAction, now: number, standard = false,
): Operations | null {
  const next = {
    storeSchedules: { ...data.storeSchedules },
    storeOpeningStates: { ...data.storeOpeningStates },
    storeOpeningMetrics: { ...data.storeOpeningMetrics },
    storePauses: { ...data.storePauses }, storeClosures: { ...data.storeClosures },
  };
  const schedules = standard ? withStandardHours(next.storeSchedules) : next.storeSchedules;
  const schedule = schedules[id];
  const state = next.storeOpeningStates[id] ?? {};
  const current = availabilityFor({ ...next, storeSchedules: schedules }, id, now);
  switch (action?.type) {
    case "schedule": {
      if (!validSchedule(action.schedule)) return null;
      const { enabled, weekly } = action.schedule;
      const clean = weekly.map(slots => slots.map(({start,end}) => ({start,end})));
      if (!schedule?.automatic && schedule?.enabled === enabled && JSON.stringify(schedule.weekly) === JSON.stringify(clean)) return next;
      const metrics = next.storeOpeningMetrics[id] ?? { onTime: 0, late: 0 };
      next.storeOpeningMetrics[id] = { ...metrics, priorWindows: eligibleWindows(schedule, metrics, now) };
      next.storeSchedules[id] = { enabled, weekly: clean, since: now };
      next.storeOpeningStates[id] = {};
      break;
    }
    case "pause":
      if (![null, 15, 30].includes(action.minutes)) return null;
      next.storePauses[id] = { since: now, until: action.minutes === null ? null : now + action.minutes * minute };
      break;
    case "resume":
      delete next.storePauses[id];
      break;
    case "close":
      delete next.storePauses[id];
      if (schedule?.enabled && current.nextOpeningAt) {
        next.storeOpeningStates[id] = { closedUntil: current.nextOpeningAt };
      } else {
        next.storeClosures[id] = now;
        next.storeOpeningStates[id] = {};
      }
      break;
    case "open": {
      delete next.storeClosures[id];
      delete next.storePauses[id];
      const start = current.currentStart;
      if (!schedule?.enabled) next.storeOpeningStates[id] = {};
      else if (start === null) {
        if (!current.nextOpeningAt) return null;
        next.storeOpeningStates[id] = { openUntil: Math.min(now + 60 * minute, current.nextOpeningAt) };
      } else {
        next.storeOpeningStates[id] = { confirmedStart: start };
        const m = next.storeOpeningMetrics[id] ?? { onTime: 0, late: 0 };
        if (state.confirmedStart !== start && (m.lastStart ?? -Infinity) < start &&
            !schedule.automatic && start >= (schedule.since ?? 0)) {
          const timely = now - start <= 5 * minute;
          next.storeOpeningMetrics[id] = {
            ...m, onTime: m.onTime + Number(timely), late: m.late + Number(!timely), lastStart: start,
          };
        }
      }
      break;
    }
    default: return null;
  }
  return next;
}
