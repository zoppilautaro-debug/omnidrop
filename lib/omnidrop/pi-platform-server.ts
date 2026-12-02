/**
 * Bloque 6B: server side of the Pi Platform API for real U2A payments (user
 * → app) on Pi Testnet. Endpoints and payment shape from the official docs
 * (github.com/pi-apps/pi-platform-docs: platform_API.md, payments.md):
 *   GET  /v2/payments/{id}            the payment as Pi knows it
 *   POST /v2/payments/{id}/approve    server-side approval
 *   POST /v2/payments/{id}/complete   server-side completion { txid }
 *   POST /v2/payments/{id}/cancel     cancels it
 * Authorization "Key <PI_API_KEY>". The key is a server variable: it is
 * never logged, returned or sent anywhere but the Pi Platform API.
 */

const PI_API_BASE = (process.env.PI_PLATFORM_API_URL || "https://api.minepi.com").replace(/\/+$/, "");
const PI_TIMEOUT_MS = 10_000;

export interface PiPaymentDTO {
  identifier: string;
  /** App-specific Pi uid of the payer (the same uid /v2/me gives). */
  user_uid: string;
  amount: number;
  memo: string;
  metadata: Record<string, unknown>;
  network: string | null;
  direction: string | null;
  status: {
    developer_approved: boolean;
    transaction_verified: boolean;
    developer_completed: boolean;
    cancelled: boolean;
    user_cancelled: boolean;
  };
  /** null until the user submits the blockchain transaction. */
  transaction: { txid: string; verified: boolean } | null;
}

export type PiPaymentResult =
  | { ok: true; payment: PiPaymentDTO }
  | { ok: false; status: number; reason: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A PaymentDTO from the Pi API, or null when it is malformed. */
export function readPaymentDTO(value: unknown): PiPaymentDTO | null {
  if (!isRecord(value) || !isRecord(value.status)) return null;
  const { identifier, user_uid: userUid, amount } = value;
  if (typeof identifier !== "string" || !identifier) return null;
  if (typeof userUid !== "string" || !userUid) return null;
  if (typeof amount !== "number" || !Number.isFinite(amount)) return null;
  const status = value.status;
  const transaction = value.transaction;
  return {
    identifier,
    user_uid: userUid,
    amount,
    memo: typeof value.memo === "string" ? value.memo : "",
    metadata: isRecord(value.metadata) ? value.metadata : {},
    network: typeof value.network === "string" ? value.network : null,
    direction: typeof value.direction === "string" ? value.direction : null,
    status: {
      developer_approved: status.developer_approved === true,
      transaction_verified: status.transaction_verified === true,
      developer_completed: status.developer_completed === true,
      cancelled: status.cancelled === true,
      user_cancelled: status.user_cancelled === true,
    },
    transaction:
      isRecord(transaction) && typeof transaction.txid === "string" && transaction.txid
        ? { txid: transaction.txid, verified: transaction.verified === true }
        : null,
  };
}

export function piApiKeyConfigured(): boolean {
  return Boolean(process.env.PI_API_KEY);
}

async function callPayments(
  path: string,
  method: "GET" | "POST",
  body?: Record<string, unknown>,
): Promise<PiPaymentResult> {
  const key = process.env.PI_API_KEY;
  if (!key) return { ok: false, status: 503, reason: "pi_api_key_missing" };
  let response: Response;
  try {
    response = await fetch(`${PI_API_BASE}/v2/payments/${path}`, {
      method,
      headers: {
        Authorization: `Key ${key}`,
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(PI_TIMEOUT_MS),
    });
  } catch {
    return { ok: false, status: 503, reason: "pi_unreachable" };
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const code = isRecord(data) && typeof data.error === "string" ? data.error : `http_${response.status}`;
    return {
      ok: false,
      status: response.status === 404 ? 404 : 502,
      reason: `pi_${code}`.replace(/[^A-Za-z0-9_]/g, "_").slice(0, 60),
    };
  }
  const payment = readPaymentDTO(data);
  return payment ? { ok: true, payment } : { ok: false, status: 502, reason: "pi_invalid_response" };
}

const segment = (paymentId: string) => encodeURIComponent(paymentId);

export const getPiPayment = (paymentId: string) => callPayments(segment(paymentId), "GET");
export const approvePiPayment = (paymentId: string) => callPayments(`${segment(paymentId)}/approve`, "POST");
export const completePiPayment = (paymentId: string, txid: string) =>
  callPayments(`${segment(paymentId)}/complete`, "POST", { txid });
export const cancelPiPayment = (paymentId: string) => callPayments(`${segment(paymentId)}/cancel`, "POST");
