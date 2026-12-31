"use client";

import React, {
  createContext,
  useContext,
  useRef,
  useState,
  useEffect,
  type ReactNode,
} from "react";
import { PI_NETWORK_CONFIG, isTestnetEnv, usesOwnPiLogin } from "@/lib/system-config";
import { pi, type PiUser } from "@/lib/pi";
import { inPiBrowser, isNativeApp, workStorage } from "@/lib/omnidrop/native-app";
import { readPendingLink, redeemLink } from "@/lib/omnidrop/device-link";
import { forgetOperator } from "@/lib/omnidrop/operator-session";
import { clearSessionToken, saveSessionToken, sessionAuthHeaders } from "@/lib/omnidrop/session-client";
import { completeIncompletePayment, recoverPayments } from "@/lib/omnidrop/pi-payment-client";
import type {
  Product,
  SDKLiteInstance,
  UserPurchaseBalance,
} from "@/lib/sdklite-types";

const COMMUNICATION_REQUEST_TYPE = '@pi:app:sdk:communication_information_request';

function isInIframe(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  try {
    return window.self !== window.top;
  } catch (error) {
    // Cross-origin access may throw when in an iframe
    if (
      error instanceof DOMException &&
      (error.name === 'SecurityError' || error.code === DOMException.SECURITY_ERR || error.code === 18)
    ) {
      return true;
    }
    // Firefox may throw generic Permission denied errors
    if (error instanceof Error && /Permission denied/i.test(error.message)) {
      return true;
    }

    throw error;
  }
}

function parseJsonSafely(value: any): any {
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch (error) {
      return null;
    }
  }
  return typeof value === 'object' && value !== null ? value : null;
}

/**
 * Requests authentication credentials from the parent window (App Studio) via postMessage.
 * Returns null if not in iframe, timeout, or missing token (non-fatal check).
 *
 * @returns {Promise<{accessToken: string, appId: string}|null>} Resolves with credentials or null
 */
function requestParentCredentials(): Promise<{ accessToken: string; appId: string | null } | null> {
  // Early return if not in an iframe
  if (!isInIframe()) {
    return Promise.resolve(null);
  }

  const requestId = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const timeoutMs = 1500;

  return new Promise((resolve) => {
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    // Cleanup function to remove listener and clear timeout
    const cleanup = (listener: (event: MessageEvent) => void) => {
      window.removeEventListener('message', listener);
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
      }
    };

    const messageListener = (event: MessageEvent) => {
      // Security: only accept messages from parent window
      if (event.source !== window.parent) {
        return;
      }

      // Validate message type and request ID match
      const data = parseJsonSafely(event.data);
      if (!data || data.type !== COMMUNICATION_REQUEST_TYPE || data.id !== requestId) {
        return;
      }

      cleanup(messageListener);

      // Extract credentials from response payload
      const payload = typeof data.payload === 'object' && data.payload !== null ? data.payload : {};
      const accessToken = typeof payload.accessToken === 'string' ? payload.accessToken : null;
      const appId = typeof payload.appId === 'string' ? payload.appId : null;

      // Return credentials or null if missing token
      resolve(accessToken ? { accessToken, appId } : null);
    };

    // Set timeout handler (resolve with null on timeout)
    timeoutId = setTimeout(() => {
      cleanup(messageListener);
      resolve(null);
    }, timeoutMs);

    // Register listener before sending request to avoid race condition
    window.addEventListener('message', messageListener);

    // Send request to parent window to get credentials
    window.parent.postMessage(
      JSON.stringify({
        type: COMMUNICATION_REQUEST_TYPE,
        id: requestId
      }),
      '*'
    );
  });
}

/** Same scopes as lib/pi.ts, so Pi never asks the user for anything new. */
const SESSION_AUTH_SCOPES = ["username", "payments"];

/**
 * Bloque 3: a fresh Pi access token for /api/session. lib/pi.ts keeps its
 * own token private, so this asks window.Pi.authenticate again (the user
 * already consented in the login just before). Payments stay with SDKLite,
 * hence the no-op incomplete-payment callback, as in lib/pi.ts.
 * Resolves null on any failure.
 */
async function requestPiAccessToken(): Promise<string | null> {
  try {
    if (typeof window === "undefined" || !window.Pi) return null;
    const result = await window.Pi.authenticate(SESSION_AUTH_SCOPES, () => {});
    return typeof result?.accessToken === "string" && result.accessToken ? result.accessToken : null;
  } catch {
    return null;
  }
}

/**
 * Bloque 3: opens the verified server session (httpOnly cookie) in the
 * background. Never blocks or breaks the login: without Supabase, without
 * network or with a rejected token, the app keeps working as before.
 */
async function openServerSession(accessToken: string | null): Promise<void> {
  if (!accessToken) return;
  try {
    const response = await fetch("/api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ accessToken }),
      credentials: "same-origin",
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      console.warn(`[PiAuth] Server session not opened (${response.status}).`);
    }
  } catch {
    console.warn("[PiAuth] Server session not opened (network).");
  }
}

// ---------------------------------------------------------------------------
// Bloque 6A-fix: the app's own Pi login (see usesOwnPiLogin)
// ---------------------------------------------------------------------------

/** Time limits per login step (Pi.authenticate leaves time for the consent screen). */
const STEP_TIMEOUT_MS = 15_000;
const PI_AUTHENTICATE_TIMEOUT_MS = 90_000;

/** Readable reason for any thrown value (the Pi SDK may reject with non-Errors). */
function describeError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  try {
    const json = JSON.stringify(error);
    if (json && json !== "{}") return json.slice(0, 200);
  } catch {
    // Not serializable: generic reason below.
  }
  return "unknown error";
}

/**
 * Runs one login step with a time limit. Any failure comes back as
 * "<step>: <reason>" (for example "Pi.init: timeout"); the login screen shows
 * it as is, so the step that failed is named on screen.
 */
async function withTimeout<T>(task: Promise<T>, ms: number, step: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      task,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), ms);
      }),
    ]);
  } catch (error) {
    throw new Error(`${step}: ${describeError(error)}`);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

/**
 * Opens the verified server session (POST /api/session: the server checks the
 * token with Pi and sets the httpOnly cookie) and returns the Pi user it
 * confirms. Bloque 6A-fix3: also keeps the signed copy of the session the
 * server returns, sent as a Bearer header where the browser blocks the cookie.
 * Throws "<reason> (<status>)" when the server refuses.
 */
async function verifyServerSession(accessToken: string): Promise<PiUser> {
  const response = await fetch("/api/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ accessToken }),
    credentials: "same-origin",
    cache: "no-store",
  });
  const data = asRecord(await response.json().catch(() => null));
  const user = asRecord(data?.user);
  const uid = user?.uid;
  const username = user?.username;
  if (!response.ok || typeof uid !== "string" || !uid || typeof username !== "string" || !username) {
    const reason = typeof data?.reason === "string" ? data.reason : "error";
    throw new Error(`${reason} (${response.status})`);
  }
  saveSessionToken(typeof data?.sessionToken === "string" ? data.sessionToken : null);
  return { uid, username };
}

/**
 * Confirms the session works for the next calls (GET /api/session), with the
 * cookie or, where the browser blocks it, the Bearer copy (Bloque 6A-fix3).
 * A 401 with no Bearer copy to send means this browser did not keep the cookie.
 */
async function confirmServerSession(): Promise<void> {
  const auth = sessionAuthHeaders();
  const response = await fetch("/api/session", {
    headers: auth,
    credentials: "same-origin",
    cache: "no-store",
  });
  if (response.ok) return;
  const data = asRecord(await response.json().catch(() => null));
  const reason = typeof data?.reason === "string" ? data.reason : "error";
  const noBearer = !("Authorization" in auth);
  throw new Error(
    response.status === 401 && noBearer ? `${reason} (cookie)` : `${reason} (${response.status})`,
  );
}

/** authMessage while OmniDrop for Android looks for the session it was given (Etapa 2A). */
export const SESSION_CHECK = "Checking session...";

/** Etapa 2A: the user of the httpOnly cookie; null when this app is not linked. Throws without an answer. */
async function readLinkedUser(): Promise<PiUser | null> {
  const response = await fetch("/api/session", {
    credentials: "same-origin",
    cache: "no-store",
    signal: AbortSignal.timeout(STEP_TIMEOUT_MS),
  });
  if (response.status === 401 || response.status === 403) return null;
  const user = asRecord(asRecord(await response.json().catch(() => null))?.user);
  if (!response.ok || typeof user?.uid !== "string" || typeof user.username !== "string") {
    throw new Error(`/api/session: ${response.status}`);
  }
  return { uid: user.uid, username: user.username };
}

interface PiAuthContextType {
  isAuthenticated: boolean;
  authMessage: string;
  hasError: boolean;
  // The signed-in Pi user (uid and username). Null until login completes.
  user: PiUser | null;
  sdk: SDKLiteInstance | null;
  products: Product[] | null;
  restoredPurchases: UserPurchaseBalance[] | null;
  reinitialize: () => Promise<void>;
  /** True when running inside Pi Browser (window.Pi is injected). */
  isPiBrowser: boolean;
  /** True when the app is running in browser demo / preview mode. */
  previewMode: boolean;
  /** Enters preview mode without calling Pi SDK (for Chrome/local browser). */
  enterPreviewMode: () => void;
}

const PiAuthContext = createContext<PiAuthContextType | undefined>(undefined);

const loadPiSDK = (): Promise<void> => {
  return new Promise((resolve, reject) => {
    if (typeof window.Pi !== "undefined") {
      resolve();
      return;
    }

    const script = document.createElement("script");
    if (!PI_NETWORK_CONFIG.SDK_URL) {
      reject(new Error("SDK URL is not set"));
      return;
    }
    script.src = PI_NETWORK_CONFIG.SDK_URL;
    script.async = true;

    script.onload = () => {
      console.log("Pi SDK script loaded successfully");
      resolve();
    };

    script.onerror = () => {
      console.error("Failed to load Pi SDK script");
      reject(new Error("Failed to load Pi SDK script"));
    };

    document.head.appendChild(script);
  });
};

const loadSDKLite = (): Promise<void> => {
  return new Promise((resolve, reject) => {
    if (typeof window.SDKLite !== "undefined") {
      resolve();
      return;
    }

    const script = document.createElement("script");
    if (!PI_NETWORK_CONFIG.SDK_LITE_URL) {
      reject(new Error("SDKLite URL is not set"));
      return;
    }
    script.src = PI_NETWORK_CONFIG.SDK_LITE_URL;
    script.async = true;

    script.onload = () => {
      console.log("SDKLite script loaded successfully");
      resolve();
    };

    script.onerror = () => {
      console.error("Failed to load SDKLite script");
      reject(new Error("Failed to load SDKLite script"));
    };

    document.head.appendChild(script);
  });
};

export function PiAuthProvider({ children }: { children: ReactNode }) {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authMessage, setAuthMessage] = useState("Initializing Pi Network...");
  const [hasError, setHasError] = useState(false);
  const [sdk, setSdk] = useState<SDKLiteInstance | null>(null);
  const [products, setProducts] = useState<Product[] | null>(null);
  const [restoredPurchases, setRestoredPurchases] = useState<
    UserPurchaseBalance[] | null
  >(null);
  const [user, setUser] = useState<PiUser | null>(null);

  /** Capture the browser-provided Pi SDK before this app loads the SDK script itself. */
  const [isPiBrowser] = useState(
    () => typeof window !== "undefined" && typeof (window as any).Pi !== "undefined",
  );
  const [previewMode, setPreviewMode] = useState(false);

  // Bloque 6B: payments the user signed but the app never completed (Pi blocks
  // new payments until they are). Pi reports them during Pi.authenticate or
  // when a new payment starts; they go to /api/pi/complete once the server
  // session is ready (founder authorization, Bloque 6B).
  const sessionReady = useRef(false);
  const pendingIncomplete = useRef<unknown>(null);
  const onIncompletePaymentFound = (payment: unknown) => {
    if (sessionReady.current) void completeIncompletePayment(payment);
    else pendingIncomplete.current = payment;
  };

  const previewStarted = useRef(false);
  const enterPreviewMode = () => {
    previewStarted.current = true;
    // Browser demo mode: authenticate as a demo user without touching Pi SDK
    // (Pi.init, Pi.authenticate and Pi.createPayment are never called here).
    // Bloque 6A-fix3: the demo never sends a Pi session's Bearer copy.
    clearSessionToken();
    setUser({ uid: "demo-001", username: "demo" });
    setIsAuthenticated(true);
    setHasError(false);
    setAuthMessage("Modo demostración activado");
    setPreviewMode(true);
  };

  const fetchProducts = async (sdkInstance: SDKLiteInstance): Promise<void> => {
    try {
      const { products } = await sdkInstance.state.products();
      setProducts(products);
    } catch (e) {
      console.error("Failed to load products:", e);
      setProducts([]);
    }
  };

  /**
   * Bloque 6A-fix: the app's own Pi login (every environment, Mainnet only to
   * explore, see usesOwnPiLogin). One Pi.authenticate and the app's
   * own verified session (/api/session). The Pi App Studio backend and
   * SDKLite are not used here: they only know apps hosted by App Studio
   * (their login answered 404 on Vercel).
   */
  const initializeOwnLogin = async () => {
    sessionReady.current = false;
    pendingIncomplete.current = null;
    setAuthMessage("Loading Pi SDK...");
    await withTimeout(loadPiSDK(), STEP_TIMEOUT_MS, "Pi SDK");
    if (previewStarted.current) return;
    if (typeof window.Pi === "undefined") throw new Error("Pi SDK: not available");
    setAuthMessage("Initializing Pi Network...");
    await withTimeout(
      Promise.resolve().then(() =>
        window.Pi.init({ version: "2.0", sandbox: PI_NETWORK_CONFIG.SANDBOX }),
      ),
      STEP_TIMEOUT_MS,
      "Pi.init",
    );
    setAuthMessage("Logging in...");
    if (previewStarted.current) return;
    const auth = await withTimeout(
      Promise.resolve().then(() => window.Pi.authenticate(SESSION_AUTH_SCOPES, onIncompletePaymentFound)),
      PI_AUTHENTICATE_TIMEOUT_MS,
      "Pi.authenticate",
    );
    const accessToken = typeof auth?.accessToken === "string" ? auth.accessToken : "";
    if (!accessToken) throw new Error("Pi.authenticate: no access token");
    if (previewStarted.current) return;
    setAuthMessage("Verifying session...");
    const piUser = await withTimeout(verifyServerSession(accessToken), STEP_TIMEOUT_MS, "/api/session");
    if (previewStarted.current) return clearSessionToken();
    await withTimeout(confirmServerSession(), STEP_TIMEOUT_MS, "/api/session");
    if (previewStarted.current) return;
    // Bloque 6B: the session works now: complete a payment Pi found incomplete.
    sessionReady.current = true;
    const incomplete = pendingIncomplete.current;
    pendingIncomplete.current = null;
    void Promise.resolve(incomplete ? completeIncompletePayment(incomplete) : undefined).then(() => {
      if (isTestnetEnv()) void recoverPayments();
    });
    setUser(piUser);
    setSdk(null);
    setProducts([]);
    setRestoredPurchases([]);
    setIsAuthenticated(true);
  };

  const initialize = async () => {
    // Every attempt starts from a clean Pi session, so a retry re-authenticates instead of
    // reusing a user cached by an earlier, partially failed attempt.
    pi.auth.reset();
    // Bloque 6A-fix3: each login attempt gets a new Bearer copy of the session.
    clearSessionToken();
    setUser(null);
    setHasError(false);
    setRestoredPurchases(null);
    // OmniDrop for Android has no Pi SDK: nothing to load. It enters with the session
    // given by /api/device-link; without one, its first screen offers the code and the demo.
    if (isNativeApp()) {
      setAuthMessage(SESSION_CHECK);
      try {
        // Back from Pi Browser with the page closed meanwhile: straight in, behind the logo.
        const pending = readPendingLink();
        if (pending) await redeemLink(pending);
        const linked = await readLinkedUser();
        if (previewStarted.current) return;
        setAuthMessage("");
        if (!linked) {
          // Signed out (here or on every device) or expired: the panels ask for their key again too.
          for (const module of ["merchant", "rider"] as const) forgetOperator(workStorage(), module);
          return;
        }
        setUser(linked);
        setProducts([]);
        setRestoredPurchases([]);
        setIsAuthenticated(true);
      } catch {
        if (!previewStarted.current) setHasError(true);
      }
      return;
    }
    try {
      // Bloque 6A-fix2: own login everywhere, so the Pi App Studio backend
      // (lib/pi.ts, SDKLite) is never called.
      if (usesOwnPiLogin()) {
        await initializeOwnLogin();
        return;
      }

      // Probe for parent credentials (App Studio iframe environment).
      // When running inside App Studio's restore-preview iframe, SDKLite.login()
      // cannot complete outside the Pi CDN wrapper and would hang indefinitely.
      const parentCredentials = await requestParentCredentials();
      if (parentCredentials) {
        setIsAuthenticated(true);
        // App Studio already handed over a Pi token: verify it on the server too.
        void openServerSession(parentCredentials.accessToken);
        return;
      }

      setAuthMessage("Loading Pi SDK...");
      await loadPiSDK();
      setAuthMessage("Initializing Pi Network...");
      await window.Pi.init({
        version: "2.0",
        sandbox: PI_NETWORK_CONFIG.SANDBOX,
      });
      setAuthMessage("Loading SDKLite...");
      await loadSDKLite();

      setAuthMessage("Initializing SDKLite...");
      const sdkLite = await window.SDKLite.init();

      // Two logins, two backends: the shared `pi` client (lib/pi.ts) owns auth and user
      // state, SDKLite owns payments, ads, products and purchase balances.
      setAuthMessage("Logging in...");
      const piUser = await pi.auth.login();
      const success = await sdkLite.login();
      if (!success) {
        throw new Error("Login failed. Please try again.");
      }

      setUser(piUser);
      setSdk(sdkLite);
      setIsAuthenticated(true);
      await fetchProducts(sdkLite);

      try {
        const { purchases } = await sdkLite.state.restore();
        setRestoredPurchases(purchases);
        console.log("[PiAuth] Purchases restored", purchases);
      } catch (e) {
        console.error("[PiAuth] Failed to restore purchases:", e);
        setRestoredPurchases([]);
      }

      // Verified server session in the background (Bloque 3); not awaited.
      void requestPiAccessToken().then(openServerSession);
    } catch (err) {
      console.error("SDKLite initialization failed:", err);
      setHasError(true);
      setAuthMessage("No pudimos conectar con Pi.");
    }
  };

  useEffect(() => {
    // Anywhere else the visit comes first: PiNet covers the app with "you must have an account" as soon as
    // Pi.authenticate is called, and asks for apps to wait. The button of the first screen signs in.
    if (isNativeApp() || isPiBrowser || inPiBrowser()) void initialize();
    else setAuthMessage("");
  }, []);

  const value: PiAuthContextType = {
    isAuthenticated,
    authMessage,
    hasError,
    user,
    sdk,
    products,
    restoredPurchases,
    reinitialize: initialize,
    isPiBrowser,
    previewMode,
    enterPreviewMode,
  };

  return (
    <PiAuthContext.Provider value={value}>{children}</PiAuthContext.Provider>
  );
}

export function usePiAuth() {
  const context = useContext(PiAuthContext);
  if (context === undefined) {
    throw new Error("usePiAuth must be used within a PiAuthProvider");
  }
  return context;
}
