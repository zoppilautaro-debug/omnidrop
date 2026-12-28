/**
 * F6.2: the end of a shift, one rule for the screen and the server.
 *
 * open       more than 5 min left (or no end: a report without it)
 * last_call  5 min or less left: no new orders, no horn
 * ended      the end time has passed: close (or close after the open order)
 */

export type ShiftEndPhase = "open" | "last_call" | "ended";

/** No shift lasts longer, booked or not: 8 hours after it started it closes by itself. */
export const MAX_SHIFT_MS = 8 * 60 * 60_000;
export const SHIFT_LAST_CALL_MS = 5 * 60_000;
/** Server: grace after the end, for a phone clock a little off. */
export const SHIFT_END_GRACE_MS = 2 * 60_000;

export function shiftEndPhase(endsAt: number | null | undefined, now: number): ShiftEndPhase {
  if (typeof endsAt !== "number" || !Number.isFinite(endsAt)) return "open";
  if (now >= endsAt) return "ended";
  return endsAt - now <= SHIFT_LAST_CALL_MS ? "last_call" : "open";
}
