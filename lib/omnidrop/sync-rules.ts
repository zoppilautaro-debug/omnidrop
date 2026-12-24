import type { Order } from "@/lib/omnidrop/data";

/**
 * Wait before reading the shared settings again: 8 s while all is well, twice
 * as long after each failure in a row and one minute at most. It never stops.
 */
export function sharedStateDelay(failures: number): number {
  return Math.min(60_000, 8_000 * 2 ** Math.min(failures, 3));
}

/** What a device does with the server's answer to one order it uploaded. */
export type PushOutcome = "saved" | "quote" | "conflict" | "refused" | "signed_out" | "failed";

/**
 * - saved: stored, with the server's copy;
 * - quote: its quote was not accepted, the next round goes without it;
 * - conflict: refused, with the server's copy to restore from;
 * - refused: the server will never take it: a repeated id of another account
 *   (409 without copy), not a fresh order (400), missing payment or quote
 *   (402), role (403), gone (404) or not valid (422). It is not a network
 *   failure: the round goes on and still reads the orders;
 * - signed_out: the session or the sync key is no longer valid;
 * - failed: network or server trouble, tried again on the next round.
 */
export function pushOutcome(status: number, reason: string | undefined, hasOrder: boolean): PushOutcome {
  if (status >= 200 && status < 300) return hasOrder ? "saved" : "failed";
  if (reason?.startsWith("quote_")) return "quote";
  if ((status === 409 || status === 422) && hasOrder) return "conflict";
  if ([400, 402, 403, 404, 409, 422].includes(status)) return "refused";
  return status === 401 || reason === "sync_disabled" ? "signed_out" : "failed";
}

/** A mandado asked for on this device that no rider has taken yet. */
export function isWaitingErrand(order: Order): boolean {
  return order.isCourier === true && order.mine && order.status === "ready" && !order.claimed && !order.pickedUp;
}

/** Minutes without an answer before the customer is told. */
export const WAIT_NOTICE_MINUTES = 5;

/** Who has kept this order waiting too long: the store, a rider or nobody (null). */
export function waitingFor(order: Order, now: number): "store" | "rider" | null {
  const since = (at: number) => now - at >= WAIT_NOTICE_MINUTES * 60_000;
  if (order.status === "new") return since(order.createdAt) ? "store" : null;
  if (order.status !== "ready" || order.claimed || order.pickedUp) return null;
  const last = Date.parse(order.events?.at(-1)?.timestamp ?? "");
  return since(Number.isFinite(last) ? last : order.createdAt) ? "rider" : null;
}
