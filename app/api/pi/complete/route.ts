import { overMemoryLimit, rateLimitedReply, readBody, reply, text } from "@/app/api/orders/shared";
import { PAYMENT_ID_PATTERN, TXID_PATTERN, openPaymentRequest } from "../payments";
import { settlePayment } from "../settle";

/**
 * POST /api/pi/complete — server-side completion of a real Pi payment and
 * creation of the paid orders (Bloque 6B). The rules are in ../settle.ts.
 *
 * Body: { paymentId, txid }, from the SDK's onReadyForServerCompletion or
 * from a payment found incomplete at login (onIncompletePaymentFound).
 *
 * At most 30 calls per minute per user (the SDK and the app together make
 * fewer than 10): 429 before asking Pi, and the app tries again later.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  const opened = await openPaymentRequest(request);
  if ("response" in opened) return opened.response;
  const { client, actor } = opened;
  if (overMemoryLimit(`complete:${actor.uid}`, 30, 60_000)) return rateLimitedReply(60);

  const body = await readBody(request);
  const paymentId = text(body?.paymentId);
  const txid = text(body?.txid);
  if (!paymentId || !PAYMENT_ID_PATTERN.test(paymentId)) return reply(422, { ok: false, reason: "invalid_payment" });
  if (!txid || !TXID_PATTERN.test(txid)) return reply(422, { ok: false, reason: "invalid_txid" });
  const settled = await settlePayment(client, actor, paymentId, txid);
  return reply(settled.status, settled.body);
}
