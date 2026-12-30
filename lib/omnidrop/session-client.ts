/**
 * Bloque 6A-fix3: signed copy of the Pi session for browsers that block the
 * session cookie, as Pi Browser's embedded WebView does. POST /api/session
 * returns it; the app keeps it for this tab only (sessionStorage, or memory
 * when that storage is blocked) and sends it to its own API as
 * "Authorization: Bearer <token>". The server checks it with the same HMAC
 * as the cookie.
 *
 * Unlike the httpOnly cookie, page scripts can read this copy: it lasts the
 * session's 12 h at most and is cleared on every new login and in demo mode.
 */

const STORAGE_KEY = "omnidrop_session_token";
const MAX_TOKEN_CHARS = 2048;

/** Fallback when sessionStorage is blocked: lasts while the page is open. */
let memoryToken: string | null = null;

export function saveSessionToken(token: string | null): void {
  const value = typeof token === "string" && token && token.length <= MAX_TOKEN_CHARS ? token : null;
  memoryToken = value;
  try {
    if (value) window.sessionStorage.setItem(STORAGE_KEY, value);
    else window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage blocked: the copy in memory still works for this page.
  }
}

export function clearSessionToken(): void {
  saveSessionToken(null);
}

export function readSessionToken(): string | null {
  try {
    const stored = window.sessionStorage.getItem(STORAGE_KEY);
    if (stored) return stored;
  } catch {
    // Storage blocked: use the copy in memory.
  }
  return memoryToken;
}

/** A call to the app's own API with this session: its status and its JSON answer. A POST when it has a body. */
export async function callApi(path: string, body?: Record<string, unknown>) {
  const response = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: { ...(body && { "content-type": "application/json" }), ...sessionAuthHeaders() },
    credentials: "same-origin",
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
    body: body && JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}

/** Headers for the app's own API: the Bearer copy of the session, when there is one. */
export function sessionAuthHeaders(): Record<string, string> {
  const token = readSessionToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}
