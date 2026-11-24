"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { STORES } from "@/lib/omnidrop/data";

const STORAGE_KEY = "rider_operations";
const MAX_INCIDENTS = 100;

export type IncidentType =
  | "cancellation"
  | "store_problem"
  | "safety"
  | "merchant_help";

export interface ScheduledShift {
  dayOfWeek: number;
  startTime: string;
  durationHours: 3 | 4;
}

export interface RiderIncident {
  id: string;
  type: IncidentType;
  orderId?: string;
  storeId?: string;
  createdAt: number;
}

export type RiderVehicle = "bike" | "motorcycle" | "car";

export interface RiderProfile {
  vehicle: RiderVehicle;
  insurancePolicyNumber: string;
  agreementAcceptedAt: number | null;
}

export interface RiderPreferences {
  inAppOrderUpdates: boolean;
  shiftReminders: boolean;
}

interface RiderOperationsState {
  isOnline: boolean;
  connectedSince: number | null;
  totalConnectedMs: number;
  weeklySchedule: ScheduledShift[];
  incidents: RiderIncident[];
  riderProfiles: Record<string, RiderProfile>;
  preferences: RiderPreferences;
}

interface RiderOperationsContextValue extends RiderOperationsState {
  storageError: string | null;
  startShift: () => void;
  endShift: () => void;
  saveWeeklySchedule: (schedule: ScheduledShift[]) => void;
  reportIncident: (type: IncidentType, orderId?: string) => void;
  reportMerchantIncident: (storeId: string) => boolean;
  updateRiderProfile: (
    riderId: string,
    patch: Partial<Pick<RiderProfile, "vehicle" | "insurancePolicyNumber">>,
  ) => void;
  signIndependentAgreement: (riderId: string) => boolean;
  updatePreferences: (patch: Partial<RiderPreferences>) => void;
}

const DEFAULT_STATE: RiderOperationsState = {
  isOnline: false,
  connectedSince: null,
  totalConnectedMs: 0,
  weeklySchedule: [],
  incidents: [],
  riderProfiles: {},
  preferences: {
    inAppOrderUpdates: true,
    shiftReminders: true,
  },
};

export const DEFAULT_RIDER_PROFILE: RiderProfile = {
  vehicle: "bike",
  insurancePolicyNumber: "",
  agreementAcceptedAt: null,
};

export const DEFAULT_RIDER_PREFERENCES: RiderPreferences = {
  inAppOrderUpdates: true,
  shiftReminders: true,
};

const RiderOperationsContext = createContext<
  RiderOperationsContextValue | undefined
>(undefined);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseOperations(serialized: string): RiderOperationsState {
  const parsed: unknown = JSON.parse(serialized);
  if (!isRecord(parsed)) {
    throw new Error("Los datos del repartidor no tienen un formato válido.");
  }

  const isOnline = parsed.isOnline === true;
  const connectedSince =
    typeof parsed.connectedSince === "number" &&
    Number.isFinite(parsed.connectedSince)
      ? parsed.connectedSince
      : null;
  if (isOnline && connectedSince === null) {
    throw new Error("Falta la hora de inicio del turno activo.");
  }

  const totalConnectedMs =
    typeof parsed.totalConnectedMs === "number" &&
    Number.isFinite(parsed.totalConnectedMs) &&
    parsed.totalConnectedMs >= 0
      ? parsed.totalConnectedMs
      : 0;

  const weeklySchedule: ScheduledShift[] = [];
  if (Array.isArray(parsed.weeklySchedule)) {
    const scheduledDays = new Set<number>();
    for (const entry of parsed.weeklySchedule) {
      if (!isRecord(entry)) {
        throw new Error("Hay un turno semanal con formato inválido.");
      }
      const { dayOfWeek, startTime, durationHours } = entry;
      if (
        typeof dayOfWeek !== "number" ||
        !Number.isInteger(dayOfWeek) ||
        dayOfWeek < 0 ||
        dayOfWeek > 6 ||
        scheduledDays.has(dayOfWeek) ||
        typeof startTime !== "string" ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime) ||
        (durationHours !== 3 && durationHours !== 4)
      ) {
        throw new Error("Hay un turno semanal con valores inválidos.");
      }
      scheduledDays.add(dayOfWeek);
      weeklySchedule.push({ dayOfWeek, startTime, durationHours });
    }
  }

  const incidents: RiderIncident[] = [];
  if (Array.isArray(parsed.incidents)) {
    for (const entry of parsed.incidents.slice(0, MAX_INCIDENTS)) {
      if (!isRecord(entry)) continue;
      const { id, type, orderId, storeId, createdAt } = entry;
      if (
        typeof id !== "string" ||
        (type !== "cancellation" &&
          type !== "store_problem" &&
          type !== "safety" &&
          type !== "merchant_help") ||
        (type === "merchant_help" &&
          (typeof storeId !== "string" ||
            !STORES.some((store) => store.id === storeId))) ||
        (storeId !== undefined &&
          (typeof storeId !== "string" ||
            !STORES.some((store) => store.id === storeId))) ||
        typeof createdAt !== "number" ||
        !Number.isFinite(createdAt)
      ) {
        continue;
      }
      incidents.push({
        id,
        type,
        ...(typeof orderId === "string" ? { orderId } : {}),
        ...(typeof storeId === "string" ? { storeId } : {}),
        createdAt,
      });
    }
  }

  const riderProfiles: Record<string, RiderProfile> = {};
  if (parsed.riderProfiles !== undefined) {
    if (!isRecord(parsed.riderProfiles)) {
      throw new Error("Los perfiles de repartidores guardados no tienen un formato válido.");
    }
    for (const [riderId, value] of Object.entries(parsed.riderProfiles)) {
      if (!riderId || !isRecord(value)) {
        throw new Error("Hay un perfil de repartidor con formato inválido.");
      }
      const { vehicle, insurancePolicyNumber, agreementAcceptedAt } = value;
      if (
        (vehicle !== "bike" && vehicle !== "motorcycle" && vehicle !== "car") ||
        typeof insurancePolicyNumber !== "string" ||
        (agreementAcceptedAt !== null &&
          (typeof agreementAcceptedAt !== "number" ||
            !Number.isFinite(agreementAcceptedAt))) ||
        (agreementAcceptedAt !== null && insurancePolicyNumber.trim() === "")
      ) {
        throw new Error("Hay un perfil de repartidor con datos inválidos.");
      }
      riderProfiles[riderId] = {
        vehicle,
        insurancePolicyNumber,
        agreementAcceptedAt,
      };
    }
  }

  let preferences = DEFAULT_RIDER_PREFERENCES;
  if (parsed.preferences !== undefined) {
    if (!isRecord(parsed.preferences)) {
      throw new Error("Las preferencias del repartidor no tienen un formato válido.");
    }
    const { inAppOrderUpdates, shiftReminders } = parsed.preferences;
    if (
      (inAppOrderUpdates !== undefined &&
        typeof inAppOrderUpdates !== "boolean") ||
      (shiftReminders !== undefined && typeof shiftReminders !== "boolean")
    ) {
      throw new Error("Hay una preferencia del repartidor con valores inválidos.");
    }
    preferences = {
      inAppOrderUpdates:
        inAppOrderUpdates ?? DEFAULT_RIDER_PREFERENCES.inAppOrderUpdates,
      shiftReminders:
        shiftReminders ?? DEFAULT_RIDER_PREFERENCES.shiftReminders,
    };
  }

  return {
    isOnline,
    connectedSince: isOnline ? connectedSince : null,
    totalConnectedMs,
    weeklySchedule,
    incidents,
    riderProfiles,
    preferences,
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Error desconocido.";
}

export function RiderOperationsProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [state, setState] = useState(DEFAULT_STATE);
  const [storageError, setStorageError] = useState<string | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  const commit = useCallback(
    (update: (current: RiderOperationsState) => RiderOperationsState) => {
      const next = update(stateRef.current);
      stateRef.current = next;
      setState(next);
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        setStorageError(null);
        return true;
      } catch (error) {
        setStorageError(`No se pudo guardar ${STORAGE_KEY}: ${errorMessage(error)}`);
        return false;
      }
    },
    [],
  );

  useEffect(() => {
    try {
      const serialized = window.localStorage.getItem(STORAGE_KEY);
      if (serialized !== null) {
        const loaded = parseOperations(serialized);
        stateRef.current = loaded;
        setState(loaded);
      } else {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(DEFAULT_STATE));
      }
    } catch (error) {
      setStorageError(`No se pudo leer ${STORAGE_KEY}: ${errorMessage(error)}`);
    }

    function syncStoredOperations(event: StorageEvent) {
      if (event.key !== STORAGE_KEY && event.key !== null) return;
      try {
        const loaded =
          event.newValue === null
            ? DEFAULT_STATE
            : parseOperations(event.newValue);
        stateRef.current = loaded;
        setState(loaded);
        setStorageError(null);
      } catch (error) {
        setStorageError(`No se pudo leer ${STORAGE_KEY}: ${errorMessage(error)}`);
      }
    }

    window.addEventListener("storage", syncStoredOperations);
    return () => window.removeEventListener("storage", syncStoredOperations);
  }, []);

  const startShift = useCallback(() => {
    if (stateRef.current.isOnline) return;
    commit((current) => ({
      ...current,
      isOnline: true,
      connectedSince: Date.now(),
    }));
  }, [commit]);

  const endShift = useCallback(() => {
    const current = stateRef.current;
    if (!current.isOnline || current.connectedSince === null) return;
    const now = Date.now();
    commit((latest) => {
      if (!latest.isOnline || latest.connectedSince === null) return latest;
      return {
        ...latest,
        isOnline: false,
        connectedSince: null,
        totalConnectedMs:
          latest.totalConnectedMs + Math.max(0, now - latest.connectedSince),
      };
    });
  }, [commit]);

  const saveWeeklySchedule = useCallback(
    (schedule: ScheduledShift[]) => {
      const days = new Set<number>();
      const valid = schedule.every((shift) => {
        if (
          !Number.isInteger(shift.dayOfWeek) ||
          shift.dayOfWeek < 0 ||
          shift.dayOfWeek > 6 ||
          days.has(shift.dayOfWeek) ||
          !/^([01]\d|2[0-3]):[0-5]\d$/.test(shift.startTime) ||
          (shift.durationHours !== 3 && shift.durationHours !== 4)
        ) {
          return false;
        }
        days.add(shift.dayOfWeek);
        return true;
      });
      if (!valid) {
        setStorageError("Revisa los días y la duración de los turnos.");
        return;
      }
      commit((current) => ({ ...current, weeklySchedule: schedule }));
    },
    [commit],
  );

  const reportIncident = useCallback(
    (type: IncidentType, orderId?: string) => {
      const incident: RiderIncident = {
        id: `RI-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        type,
        ...(orderId ? { orderId } : {}),
        createdAt: Date.now(),
      };
      commit((current) => ({
        ...current,
        incidents: [incident, ...current.incidents].slice(0, MAX_INCIDENTS),
      }));
    },
    [commit],
  );

  const reportMerchantIncident = useCallback(
    (storeId: string) => {
      if (!STORES.some((store) => store.id === storeId)) {
        setStorageError("Selecciona un comercio válido para el reporte.");
        return false;
      }
      const incident: RiderIncident = {
        id: `MI-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        type: "merchant_help",
        storeId,
        createdAt: Date.now(),
      };
      return commit((current) => ({
        ...current,
        incidents: [incident, ...current.incidents].slice(0, MAX_INCIDENTS),
      }));
    },
    [commit],
  );

  const updateRiderProfile = useCallback(
    (
      riderId: string,
      patch: Partial<Pick<RiderProfile, "vehicle" | "insurancePolicyNumber">>,
    ) => {
      if (!riderId.trim()) {
        setStorageError("Selecciona un perfil de repartidor válido.");
        return;
      }
      commit((current) => {
        const existing = current.riderProfiles[riderId] ?? DEFAULT_RIDER_PROFILE;
        const updated = {
          ...existing,
          ...patch,
          insurancePolicyNumber:
            patch.insurancePolicyNumber ?? existing.insurancePolicyNumber,
        };
        const detailsChanged =
          updated.vehicle !== existing.vehicle ||
          updated.insurancePolicyNumber !== existing.insurancePolicyNumber;
        return {
          ...current,
          riderProfiles: {
            ...current.riderProfiles,
            [riderId]: {
              ...updated,
              agreementAcceptedAt: detailsChanged
                ? null
                : existing.agreementAcceptedAt,
            },
          },
        };
      });
    },
    [commit],
  );

  const signIndependentAgreement = useCallback(
    (riderId: string) => {
      const profile = stateRef.current.riderProfiles[riderId] ?? DEFAULT_RIDER_PROFILE;
      if (!riderId.trim() || !profile.insurancePolicyNumber.trim()) {
        setStorageError("Ingresa una póliza de seguro antes de firmar el acuerdo.");
        return false;
      }
      commit((current) => ({
        ...current,
        riderProfiles: {
          ...current.riderProfiles,
          [riderId]: {
            ...(current.riderProfiles[riderId] ?? DEFAULT_RIDER_PROFILE),
            agreementAcceptedAt: Date.now(),
          },
        },
      }));
      return true;
    },
    [commit],
  );

  const updatePreferences = useCallback(
    (patch: Partial<RiderPreferences>) => {
      commit((current) => ({
        ...current,
        preferences: { ...current.preferences, ...patch },
      }));
    },
    [commit],
  );

  return (
    <RiderOperationsContext.Provider
      value={{
        ...state,
        storageError,
        startShift,
        endShift,
        saveWeeklySchedule,
        reportIncident,
        reportMerchantIncident,
        updateRiderProfile,
        signIndependentAgreement,
        updatePreferences,
      }}
    >
      {children}
    </RiderOperationsContext.Provider>
  );
}

export function useRiderOperations() {
  const context = useContext(RiderOperationsContext);
  if (context === undefined) {
    throw new Error(
      "useRiderOperations must be used within a RiderOperationsProvider",
    );
  }
  return context;
}
