import type { Order } from "@/lib/omnidrop/data";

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
