import type { AppRole } from "@/lib/omnidrop/android-apps";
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
  /** Of the yes given in Pi Browser on this phone (v1.5.0). */
  key?: string;
}

/** OmniDropWebActivity loads "/?#linked=<key>" when it had to open the page again. The server never sees that part. */
const KEY_IN_ADDRESS = /^#linked=([A-Za-z0-9_-]{43})$/;

export function readPendingLink(): PendingLink | null {
  const key = KEY_IN_ADDRESS.exec(window.location.hash)?.[1];
  if (key) window.history.replaceState(window.history.state, "", window.location.pathname);
  try {
    const link = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null") as PendingLink | null;
    if (typeof link?.code === "string" && typeof link.verifier === "string" && link.expiresAt > Date.now()) {
      if (key) {
        link.key = key;
        savePendingLink(link);
      }
      return link;
    }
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

/** With the page still open, OmniDropWebActivity hands the key over here. True when a code was waiting for it. */
export const LINK_KEY_EVENT = "omnidrop:link-key";
export function receiveLinkKey(key: string): boolean {
  const link = readPendingLink();
  // The same key twice (a second tap in Pi Browser) does not start again what is already being asked.
  if (link && link.key !== key) {
    savePendingLink({ ...link, key });
    window.dispatchEvent(new Event(LINK_KEY_EVENT));
  }
  return link !== null;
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
  /** The app that asks, and the key that goes back to it (only after a yes from its link). */
  app?: AppRole;
  key?: string;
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

/** Asks for the session of this phone's code. Once linked the cookie is already here, and the code is spent. */
export async function redeemLink({ code, verifier, key }: PendingLink): Promise<LinkAnswer> {
  const answer = await callDeviceLink({ action: "redeem", code, verifier, ...(key && { key }) });
  if (answer.status === "linked") savePendingLink(null);
  return answer;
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
