"use client";

import { sessionAuthHeaders } from "@/lib/omnidrop/session-client";

/**
 * Bloque 6B: real Pi payment (user → app) on Pi Testnet with the official SDK
 * (github.com/pi-apps/pi-platform-docs, SDK_reference.md):
 *   Pi.createPayment → onReadyForServerApproval → POST /api/pi/approve
 *   → the user signs in the Pi wallet → onReadyForServerCompletion
 *   → POST /api/pi/complete (which also creates the paid orders).
 * The SDK repeats both server callbacks about every 10 s while they fail, so
 * the server routes are idempotent. Calls carry the session cookie and its
 * Bearer copy (Pi Browser blocks the cookie when the app is embedded).
 */

interface PiPaymentCallbacks {
  onReadyForServerApproval: (paymentId: string) => void;
  onReadyForServerCompletion: (paymentId: string, txid: string) => void;
  onCancel: (paymentId: string) => void;
  onError: (error: Error, payment?: unknown) => void;
}

interface PiPaymentsSdk {
  createPayment: (
    data: { amount: number; memo: string; metadata: Record<string, unknown> },
    callbacks: PiPaymentCallbacks,
  ) => void;
}

/** Where a failed payment stopped: before the user could sign, or after. */
export type PiPaymentStage = "start" | "approval" | "completion";

export type PiPaymentOutcome =
  | { status: "completed"; paymentId: string; txid: string; orderIds: string[]; orderStatus: string }
  | { status: "verification_pending"; paymentId: string; txid: string }
  | { status: "cancelled"; reason: string | null }
  | { status: "error"; reason: string; stage: PiPaymentStage };

interface ApiResult {
  ok: boolean;
  status: number;
  reason: string | null;
  data: Record<string, unknown> | null;
}

const PAYMENT_API_TIMEOUT_MS = 20_000;
/** The Pi payment screen waits for the user; this only guards against a lost callback. */
const PAYMENT_FLOW_TIMEOUT_MS = 10 * 60_000;
/** A server refusal cancels the payment at Pi: wait a moment for its reason. */
const REASON_WAIT_MS = 3_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function callPaymentApi(
  path: "/api/pi/approve" | "/api/pi/complete" | "/api/pi/reconcile",
  body: Record<string, unknown>,
): Promise<ApiResult> {
  try {
    const response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json", ...sessionAuthHeaders() },
      body: JSON.stringify(body),
      credentials: "include",
      cache: "no-store",
      signal: AbortSignal.timeout(PAYMENT_API_TIMEOUT_MS),
    });
    const data: unknown = await response.json().catch(() => null);
    const record = isRecord(data) ? data : null;
    return {
      ok: response.ok,
      status: response.status,
      reason: typeof record?.reason === "string" ? record.reason : null,
      data: record,
    };
  } catch {
    return { ok: false, status: 0, reason: "network", data: null };
  }
}

/** R9: waits between completion retries (network error or server trouble). */
const COMPLETE_RETRY_DELAYS_MS = [2_000, 4_000, 8_000, 15_000, 30_000, 60_000];
/** R9: one completion at a time per payment (the SDK repeats its callback). */
const completing = new Map<string, Promise<ApiResult>>();

/**
 * R9: POST /api/pi/complete, retried with growing waits while the answer is a
 * network error, a 5xx (e.g. orders_pending) or a 429 (too many calls: the payment is
 * signed, it only has to wait). A 2xx or another 4xx ends it. A repeated
 * call for the same payment joins the running one, so orders are never
 * requested twice at once (the server is idempotent anyway).
 */
function completeOnServer(paymentId: string, txid: string): Promise<ApiResult> {
  const running = completing.get(paymentId);
  if (running) return running;
  const run = (async () => {
    let result = await callPaymentApi("/api/pi/complete", { paymentId, txid });
    for (const delay of COMPLETE_RETRY_DELAYS_MS) {
      if (result.status !== 0 && result.status !== 429 && result.status < 500) break;
      await new Promise((done) => window.setTimeout(done, delay));
      result = await callPaymentApi("/api/pi/complete", { paymentId, txid });
    }
    return result;
  })().finally(() => completing.delete(paymentId));
  completing.set(paymentId, run);
  return run;
}

/**
 * Runs one payment. approval: what /api/pi/approve needs besides the payment
 * id (quoteId and the orders). Resolves once: completed, cancelled (by the
 * user, or by Pi after the server refused it, with that reason) or error.
 */
export function startPiPayment(
  payment: { amount: number; memo: string; metadata: Record<string, unknown> },
  approval: Record<string, unknown>,
): Promise<PiPaymentOutcome> {
  return new Promise((resolve) => {
    let settled = false;
    let serverReason: string | null = null;
    let approvalCall: Promise<void> | null = null;
    let signed = false;
    const finish = (outcome: PiPaymentOutcome) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(outcome);
    };
    const timer = window.setTimeout(
      () => finish({ status: "error", reason: "timeout", stage: signed ? "completion" : "approval" }),
      PAYMENT_FLOW_TIMEOUT_MS,
    );
    /** Lets a pending approval answer arrive first, so its reason is known. */
    const afterApproval = (then: () => void) => {
      const pending = approvalCall ?? Promise.resolve();
      void Promise.race([pending, new Promise((done) => window.setTimeout(done, REASON_WAIT_MS))]).then(then);
    };

    const pi = (window as unknown as { Pi?: Partial<PiPaymentsSdk> }).Pi;
    if (!pi || typeof pi.createPayment !== "function") {
      finish({ status: "error", reason: "pi_sdk_unavailable", stage: "start" });
      return;
    }
    try {
      pi.createPayment(payment, {
        onReadyForServerApproval: (paymentId) => {
          approvalCall = callPaymentApi("/api/pi/approve", { ...approval, paymentId }).then((result) => {
            serverReason = result.ok ? null : (result.reason ?? `http_${result.status}`);
          });
        },
        onReadyForServerCompletion: (paymentId, txid) => {
          signed = true;
          void completeOnServer(paymentId, txid).then((result) => {
            if (result.ok) {
              const ids = result.data?.orderIds;
              const orderStatus = result.data?.orderStatus;
              const expected = payment.metadata.orderIds;
              if (
                orderStatus !== "created" ||
                !Array.isArray(expected) || expected.length === 0 ||
                !Array.isArray(ids) || ids.length !== expected.length ||
                new Set(expected).size !== expected.length ||
                !expected.every((id) => typeof id === "string" && id.length > 0 && ids.includes(id))
              ) {
                finish({ status: "verification_pending", paymentId, txid });
                return;
              }
              finish({ status: "completed", paymentId, txid, orderIds: ids, orderStatus });
              return;
            }
            serverReason = result.reason ?? `http_${result.status}`;
            // A refusal, or server trouble after every retry, ends the wait.
            finish({ status: "error", reason: serverReason, stage: "completion" });
          });
        },
        onCancel: () => afterApproval(() => finish({ status: "cancelled", reason: serverReason })),
        onError: (error) =>
          afterApproval(() =>
            finish({
              status: "error",
              reason: serverReason ?? (error instanceof Error && error.message ? error.message : "payment_error"),
              stage: signed ? "completion" : "approval",
            }),
          ),
      });
    } catch (error) {
      finish({
        status: "error",
        reason: error instanceof Error && error.message ? error.message : "payment_error",
        stage: "start",
      });
    }
  });
}

/**
 * Bloque 6B: a payment found incomplete at login or at a new payment (the
 * user signed it but the app never confirmed it; Pi blocks new payments until
 * it is). Completes it on the server, which also creates its orders when it
 * recorded them at approval.
 */
export async function completeIncompletePayment(payment: unknown): Promise<void> {
  if (!isRecord(payment)) return;
  const paymentId = typeof payment.identifier === "string" ? payment.identifier : null;
  const transaction = isRecord(payment.transaction) ? payment.transaction : null;
  const txid = typeof transaction?.txid === "string" ? transaction.txid : null;
  // Not signed: nothing to complete (Pi cancels it when a new payment starts).
  if (!paymentId || !txid) return;
  const result = await completeOnServer(paymentId, txid);
  if (!result.ok) {
    console.warn(`[PiPayments] Incomplete payment ${paymentId} not completed (${result.reason ?? result.status}).`);
  }
}

/**
 * After signing in: the server finishes this account's signed payments that never got their
 * order (the app was closed, or the database failed after Pi had closed the payment, which Pi
 * does not report again). The orders then arrive with the usual sync. It never charges.
 */
export async function recoverPayments(): Promise<void> {
  await callPaymentApi("/api/pi/reconcile", {});
}
