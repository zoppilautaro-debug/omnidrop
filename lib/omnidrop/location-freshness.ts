/**
 * Bloque 1 (GPS, verdad visual): how fresh a rider position is, measured on
 * the server clock (the Date header of the same answer), never the phone's.
 *
 * live    15 s or less   "En vivo"
 * recent  16 to 60 s     "Hace X s"
 * weak    61 to 120 s    "Hace 1–2 min · señal débil"
 * stale   more than 120 s "Sin señal reciente · última hace X min"
 */

export type LocationFreshness = "live" | "recent" | "weak" | "stale";

export const LIVE_MAX_MS = 15_000;
export const RECENT_MAX_MS = 60_000;
export const WEAK_MAX_MS = 120_000;
/** Worse than this, the position is shown with a low-precision notice. */
export const LOW_ACCURACY_M = 100;
/** Arrival at the store (150 m) only with a position this recent and precise. */
export const ARRIVAL_MAX_AGE_MS = 30_000;

/** Server time minus phone time, from a Date header; 0 when missing or invalid. */
export function serverClockOffset(dateHeader: string | null, localNow: number): number {
  const server = dateHeader ? Date.parse(dateHeader) : Number.NaN;
  return Number.isFinite(server) ? server - localNow : 0;
}

/** Age of a position in ms (never negative); null when the time is unreadable. */
export function locationAgeMs(updatedAt: string | number, serverNow: number): number | null {
  const at = typeof updatedAt === "number" ? updatedAt : Date.parse(updatedAt);
  return Number.isFinite(at) ? Math.max(0, serverNow - at) : null;
}

export function locationFreshness(ageMs: number): LocationFreshness {
  if (ageMs <= LIVE_MAX_MS) return "live";
  if (ageMs <= RECENT_MAX_MS) return "recent";
  if (ageMs <= WEAK_MAX_MS) return "weak";
  return "stale";
}

export function freshnessLabel(
  ageMs: number,
  t: (key: string, values?: Record<string, number>) => string,
): string {
  switch (locationFreshness(ageMs)) {
    case "live":
      return t("location.live");
    case "recent":
      return t("location.recent", { seconds: Math.round(ageMs / 1000) });
    case "weak":
      return t("location.weak");
    default:
      return t("location.stale", { minutes: Math.max(2, Math.floor(ageMs / 60_000)) });
  }
}

/** Precision worse than 100 m (unknown precision is not flagged). */
export function isLowAccuracy(accuracyM: number | null | undefined): boolean {
  return typeof accuracyM === "number" && accuracyM > LOW_ACCURACY_M;
}

/** R7 + Bloque 1: a position good enough to record the arrival at the store. */
export function usableForArrival(ageMs: number | null, accuracyM: number | null | undefined): boolean {
  return ageMs !== null && ageMs <= ARRIVAL_MAX_AGE_MS && !isLowAccuracy(accuracyM);
}
