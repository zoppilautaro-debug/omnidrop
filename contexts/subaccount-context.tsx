"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

const STORAGE_KEY = "omnidrop_subaccounts";

/** Admin roles: Owner (everything), Main Moderator and Support (no global finances). */
export type AdminPreviewMode = "owner" | "moderator" | "support";
export type MerchantPreviewMode = "owner" | "counter";
export type PreviewModule = "merchant" | "rider" | "admin";
export type PreviewAccessLevel = "owner" | "employee" | "support";

export interface PreviewAccessSession {
  module: PreviewModule;
  username: string;
  accessLevel: PreviewAccessLevel;
}

interface SubAccountState {
  merchantEmployeeUsername: string | null;
  adminSupportUsername: string | null;
}

interface SubAccountContextValue extends SubAccountState {
  ready: boolean;
  error: string | null;
  adminPreviewMode: AdminPreviewMode;
  setAdminPreviewMode: (mode: AdminPreviewMode) => void;
  merchantPreviewMode: MerchantPreviewMode;
  setMerchantPreviewMode: (mode: MerchantPreviewMode) => void;
  previewAccess: PreviewAccessSession | null;
  setPreviewAccess: (session: PreviewAccessSession | null) => void;
  saveMerchantEmployee: (username: string) => boolean;
  saveAdminSupport: (username: string) => boolean;
}

const EMPTY_STATE: SubAccountState = {
  merchantEmployeeUsername: null,
  adminSupportUsername: null,
};

const SubAccountContext = createContext<SubAccountContextValue | undefined>(
  undefined,
);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizePiUsername(value: string): string | null {
  const username = value.trim().replace(/^@/, "");
  return /^[a-zA-Z0-9_]{3,30}$/.test(username) ? `@${username}` : null;
}

function parseState(serialized: string): SubAccountState {
  const parsed: unknown = JSON.parse(serialized);
  if (!isRecord(parsed)) throw new Error("Sub-account settings must be an object.");

  const values: SubAccountState = { ...EMPTY_STATE };
  for (const key of ["merchantEmployeeUsername", "adminSupportUsername"] as const) {
    const raw = parsed[key];
    if (raw === null || raw === undefined) continue;
    if (typeof raw !== "string" || normalizePiUsername(raw) !== raw) {
      throw new Error(`Invalid Pi username in ${key}.`);
    }
    values[key] = raw;
  }
  return values;
}

export function SubAccountProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState(EMPTY_STATE);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [adminPreviewMode, setAdminPreviewMode] =
    useState<AdminPreviewMode>("owner");
  const [merchantPreviewMode, setMerchantPreviewMode] =
    useState<MerchantPreviewMode>("owner");
  const [previewAccess, setPreviewAccess] =
    useState<PreviewAccessSession | null>(null);

  useEffect(() => {
    try {
      const serialized = window.localStorage.getItem(STORAGE_KEY);
      if (serialized !== null) setState(parseState(serialized));
    } catch (caught) {
      console.error("Could not load sub-account settings:", caught);
      setError("Could not load sub-account settings.");
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => {
    function syncStoredState(event: StorageEvent) {
      if (event.key !== STORAGE_KEY && event.key !== null) return;
      try {
        setState(event.newValue === null ? EMPTY_STATE : parseState(event.newValue));
        setError(null);
      } catch (caught) {
        console.error("Could not sync sub-account settings:", caught);
        setError("Could not sync sub-account settings.");
      }
    }

    window.addEventListener("storage", syncStoredState);
    return () => window.removeEventListener("storage", syncStoredState);
  }, []);

  const saveUsername = useCallback(
    (key: keyof SubAccountState, rawUsername: string) => {
      if (!ready) {
        setError("Sub-account settings are still loading.");
        return false;
      }
      const username = normalizePiUsername(rawUsername);
      if (!username) {
        setError("Enter a valid Pi username.");
        return false;
      }
      const next = { ...state, [key]: username };
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        setState(next);
        setError(null);
        return true;
      } catch (caught) {
        console.error("Could not save sub-account settings:", caught);
        setError("Could not save sub-account settings.");
        return false;
      }
    },
    [ready, state],
  );

  const saveMerchantEmployee = useCallback(
    (username: string) => saveUsername("merchantEmployeeUsername", username),
    [saveUsername],
  );
  const saveAdminSupport = useCallback(
    (username: string) => saveUsername("adminSupportUsername", username),
    [saveUsername],
  );

  const value = useMemo(
    () => ({
      ...state,
      ready,
      error,
      adminPreviewMode,
      setAdminPreviewMode,
      merchantPreviewMode,
      setMerchantPreviewMode,
      previewAccess,
      setPreviewAccess,
      saveMerchantEmployee,
      saveAdminSupport,
    }),
    [
      adminPreviewMode,
      error,
      merchantPreviewMode,
      previewAccess,
      ready,
      saveAdminSupport,
      saveMerchantEmployee,
      state,
    ],
  );

  return (
    <SubAccountContext.Provider value={value}>
      {children}
    </SubAccountContext.Provider>
  );
}

export function useSubAccounts() {
  const context = useContext(SubAccountContext);
  if (!context) {
    throw new Error("useSubAccounts must be used within a SubAccountProvider");
  }
  return context;
}
