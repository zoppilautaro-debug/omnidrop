import { sessionAuthHeaders } from "@/lib/omnidrop/session-client";

/**
 * Etapa 2A, device side of /api/device-link. The verifier never leaves this
 * phone except to redeem its own code. It is kept (5 min at most) because
 * Android may close the page while the person is in Pi Browser.
 */
const STORAGE_KEY = "omnidrop_device_link";

export interface PendingLink {
  code: string;
  verifier: string;
  expiresAt: number;
}

export function readPendingLink(): PendingLink | null {
  try {
    const link = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null") as PendingLink | null;
    if (typeof link?.code === "string" && typeof link.verifier === "string" && link.expiresAt > Date.now()) return link;
  } catch {
    // Storage blocked or damaged: ask for a new code.
  }
  return null;
}

export function savePendingLink(link: PendingLink | null): void {
  try {
    if (link) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(link));
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage blocked: it works while the page stays open.
  }
}

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

export interface LinkAnswer {
  /** HTTP status; 0 without connection. */
  http: number;
  ok?: boolean;
  status?: "pending" | "linked";
  code?: string;
  expiresInMs?: number;
  device?: string;
  username?: string;
}

export async function callDeviceLink(body: Record<string, string>): Promise<LinkAnswer> {
  try {
    const response = await fetch("/api/device-link", {
      method: "POST",
      headers: { "content-type": "application/json", ...sessionAuthHeaders() },
      credentials: "same-origin",
      cache: "no-store",
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(12_000),
    });
    const data = (await response.json().catch(() => ({}))) as Omit<LinkAnswer, "http">;
    return { ...data, http: response.status };
  } catch {
    return { http: 0 };
  }
}

/** A new code for this phone; null when the server did not give one. */
export async function startLink(): Promise<PendingLink | null> {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const answer = await callDeviceLink({ action: "start", challenge: base64url(new Uint8Array(digest)) });
  if (!answer.ok || !answer.code || !answer.expiresInMs) return null;
  const link = { code: answer.code, verifier, expiresAt: Date.now() + answer.expiresInMs };
  savePendingLink(link);
  return link;
}
