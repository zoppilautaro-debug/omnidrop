/**
 * NAV-1: the Merchant/Rider access the server approved (POST
 * /api/operator-access), kept for this tab so moving between screens or roles,
 * or reloading, does not ask for user and PIN again. Only the server's answer
 * is kept (role and linked store or rider), never the PIN or a token. It is
 * tied to the Pi user and the module and lasts at most 12 h, like the Pi
 * session. It opens screens only: every API call is still authorized by the
 * Pi session on the server.
 *
 * In OmniDrop for Android it is kept on the phone, for as long as the app's own
 * session: Android may drop the page at any moment to free memory, also during a
 * shift, and what belongs to a tab is lost with it. The open screen still asks the
 * server at once, and every 30 s, whether the access goes on; each yes starts its
 * 30 days again, as the session does.
 */

export interface ApprovedOperator {
  verified: true;
  role: string | null;
  employee: boolean;
  lockedStoreId: string | null;
  lockedRiderId: string | null;
}

type SessionStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const KEY_PREFIX = "omnidrop_operator_access:";
export const OPERATOR_ACCESS_MAX_AGE_MS = 12 * 60 * 60 * 1000;
/** In OmniDrop for Android: the same as APP_SESSION_TTL_SECONDS on the server. */
export const APP_ACCESS_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

const idOrNull = (value: unknown) =>
  value === null || (typeof value === "string" && ID.test(value));

export function rememberOperator(
  store: SessionStore | null,
  uid: string | undefined,
  module: "merchant" | "rider",
  access: ApprovedOperator,
  now = Date.now(),
): void {
  if (!store || !uid) return;
  const saved = {
    uid,
    module,
    savedAt: now,
    role: access.role,
    employee: access.employee,
    lockedStoreId: access.lockedStoreId,
    lockedRiderId: access.lockedRiderId,
  };
  try {
    store.setItem(KEY_PREFIX + module, JSON.stringify(saved));
  } catch {
    // Storage blocked: the access lasts while this screen stays open.
  }
}

export function forgetOperator(store: SessionStore | null, module: "merchant" | "rider"): void {
  try {
    store?.removeItem(KEY_PREFIX + module);
  } catch {
    // Storage blocked: there was nothing kept.
  }
}

/** Whether the account still has on the server the access its open screen was given. */
export function stillApproved(
  access: Pick<ApprovedOperator, "role" | "lockedStoreId" | "lockedRiderId">,
  server: { role: string; actorId: string | null; storeId?: string | null },
): boolean {
  // Its own store opens from the sign-up on: the approval that comes later changes its role, not its access.
  if (server.storeId && server.storeId === access.lockedStoreId) return true;
  if (server.role !== access.role) return false;
  // The Propietario's own test access opens any store or rider without being linked to it.
  return server.role === "admin" || server.actorId === (access.lockedStoreId ?? access.lockedRiderId);
}

export function recallOperator(
  store: SessionStore | null,
  uid: string | undefined,
  module: "merchant" | "rider",
  now = Date.now(),
  maxAgeMs = OPERATOR_ACCESS_MAX_AGE_MS,
): ApprovedOperator | null {
  if (!store || !uid) return null;
  try {
    const raw = store.getItem(KEY_PREFIX + module);
    if (!raw) return null;
    const saved: unknown = JSON.parse(raw);
    const valid =
      typeof saved === "object" &&
      saved !== null &&
      "uid" in saved &&
      saved.uid === uid &&
      "module" in saved &&
      saved.module === module &&
      "savedAt" in saved &&
      typeof saved.savedAt === "number" &&
      now - saved.savedAt >= 0 &&
      now - saved.savedAt < maxAgeMs &&
      "role" in saved &&
      (saved.role === null || typeof saved.role === "string") &&
      "employee" in saved &&
      typeof saved.employee === "boolean" &&
      "lockedStoreId" in saved &&
      idOrNull(saved.lockedStoreId) &&
      "lockedRiderId" in saved &&
      idOrNull(saved.lockedRiderId);
    if (!valid) {
      store.removeItem(KEY_PREFIX + module);
      return null;
    }
    const value = saved as unknown as Omit<ApprovedOperator, "verified">;
    return {
      verified: true,
      role: value.role,
      employee: value.employee,
      lockedStoreId: value.lockedStoreId,
      lockedRiderId: value.lockedRiderId,
    };
  } catch {
    return null;
  }
}
