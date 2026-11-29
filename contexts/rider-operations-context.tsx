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
import {
  DEFAULT_RIDER_ZONE,
  RIDER_ZONES,
  STORES,
  type RiderZoneId,
} from "@/lib/omnidrop/data";
import { usePiAuth } from "@/contexts/pi-auth-context";

const STORAGE_KEY = "rider_operations";
const MAX_INCIDENTS = 100;
/** A scheduled shift can be started from this long before it begins. */
export const SHIFT_EARLY_START_MS = 30 * 60_000;
export type PauseMinutes = 10 | 20 | 30;

export type IncidentType =
  | "cancellation"
  | "store_problem"
  | "safety"
  | "merchant_help";

export interface ScheduledShift {
  dayOfWeek: number;
  startTime: string;
  durationHours: 3 | 4;
  zone: RiderZoneId;
}

/** One concrete occurrence of a weekly shift. */
export interface ShiftWindow {
  shift: ScheduledShift;
  startsAt: number;
  endsAt: number;
}

export type ShiftStartReason =
  | "in_shift"
  | "starts_soon"
  | "high_demand"
  | "too_early"
  | "no_shift";

export interface ShiftStatus {
  /** Clock used for shift rules (real time plus the demo offset). */
  shiftNow: number;
  /** Current shift, or the next one that has not ended yet. */
  window: ShiftWindow | null;
  /** True when either way of starting is allowed. */
  canStart: boolean;
  /** The booked shift starts in 30 min or less, or is already running. */
  canStartScheduledShift: boolean;
  /** Free delivery outside a booked shift, only while high demand is on. */
  canStartHighDemand: boolean;
  reason: ShiftStartReason;
}

/** How a shift is started: the booked shift card or free high-demand delivery. */
export type ShiftStartSource = "scheduled" | "high_demand";

function isRiderZoneId(value: unknown): value is RiderZoneId {
  return RIDER_ZONES.some((zone) => zone.id === value);
}

/** Earliest shift occurrence that has not ended yet at `now`. */
export function getShiftWindow(
  shifts: ScheduledShift[],
  now: number,
): ShiftWindow | null {
  let best: ShiftWindow | null = null;
  const today = new Date(now);
  // Start from yesterday so a shift that crosses midnight is still found.
  for (let offset = -1; offset <= 7; offset += 1) {
    const day = new Date(today);
    day.setDate(today.getDate() + offset);
    const shift = shifts.find((item) => item.dayOfWeek === day.getDay());
    if (!shift) continue;
    const [hour, minute] = shift.startTime.split(":").map(Number);
    day.setHours(hour, minute, 0, 0);
    const startsAt = day.getTime();
    const endsAt = startsAt + shift.durationHours * 60 * 60_000;
    if (endsAt <= now) continue;
    if (!best || startsAt < best.startsAt) best = { shift, startsAt, endsAt };
  }
  return best;
}

function evaluateShiftStart(
  shifts: ScheduledShift[],
  highDemand: boolean,
  shiftNow: number,
): ShiftStatus {
  const next = getShiftWindow(shifts, shiftNow);
  const canStartScheduledShift =
    next !== null && next.startsAt - shiftNow <= SHIFT_EARLY_START_MS;
  const base = {
    shiftNow,
    window: next,
    canStart: canStartScheduledShift || highDemand,
    canStartScheduledShift,
    canStartHighDemand: highDemand,
  };
  if (next && next.startsAt <= shiftNow) return { ...base, reason: "in_shift" };
  if (canStartScheduledShift) return { ...base, reason: "starts_soon" };
  if (highDemand) return { ...base, reason: "high_demand" };
  return { ...base, reason: next ? "too_early" : "no_shift" };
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
  /** While set and in the future, the rider is on shift but takes no new orders. */
  pausedUntil: number | null;
  /** Demo only: shifts the clock used for shift rules. Never changes the schedule. */
  simulatedClockOffsetMs: number;
  /** Demo only: allows starting outside a scheduled shift. */
  highDemand: boolean;
}

interface RiderOperationsContextValue extends RiderOperationsState {
  storageError: string | null;
  /** Shift rules at `now` (demo offset and high demand apply only in preview). */
  getShiftStatus: (now: number) => ShiftStatus;
  /**
   * Returns false, without changes, when that way of starting is not allowed.
   * Without a source, either allowed way is accepted.
   */
  startShift: (source?: ShiftStartSource) => boolean;
  endShift: () => void;
  /** Returns false unless the rider is on shift. */
  pauseShift: (minutes: PauseMinutes) => boolean;
  resumeShift: () => void;
  /** Demo only: jumps the shift clock to the start of the next scheduled shift. */
  simulateShiftStart: () => boolean;
  setHighDemand: (enabled: boolean) => void;
  /**
   * Preview only. Back to "Sin turno": no active shift, pause, schedule, demo
   * time jump or high demand. Incidents, profiles and preferences are kept.
   */
  resetDemoShiftState: () => void;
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
  pausedUntil: null,
  simulatedClockOffsetMs: 0,
  highDemand: false,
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
      const { dayOfWeek, startTime, durationHours, zone } = entry;
      if (
        typeof dayOfWeek !== "number" ||
        !Number.isInteger(dayOfWeek) ||
        dayOfWeek < 0 ||
        dayOfWeek > 6 ||
        scheduledDays.has(dayOfWeek) ||
        typeof startTime !== "string" ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime) ||
        (durationHours !== 3 && durationHours !== 4) ||
        (zone !== undefined && !isRiderZoneId(zone))
      ) {
        throw new Error("Hay un turno semanal con valores inválidos.");
      }
      scheduledDays.add(dayOfWeek);
      // Shifts saved before zones existed default to the central zone.
      weeklySchedule.push({
        dayOfWeek,
        startTime,
        durationHours,
        zone: isRiderZoneId(zone) ? zone : DEFAULT_RIDER_ZONE,
      });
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

  const pausedUntil =
    isOnline &&
    typeof parsed.pausedUntil === "number" &&
    Number.isFinite(parsed.pausedUntil) &&
    parsed.pausedUntil > Date.now()
      ? parsed.pausedUntil
      : null;
  const simulatedClockOffsetMs =
    typeof parsed.simulatedClockOffsetMs === "number" &&
    Number.isFinite(parsed.simulatedClockOffsetMs) &&
    parsed.simulatedClockOffsetMs >= 0
      ? parsed.simulatedClockOffsetMs
      : 0;

  return {
    isOnline,
    connectedSince: isOnline ? connectedSince : null,
    totalConnectedMs,
    weeklySchedule,
    incidents,
    riderProfiles,
    preferences,
    pausedUntil,
    simulatedClockOffsetMs,
    highDemand: parsed.highDemand === true,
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
  const { previewMode } = usePiAuth();
  const previewModeRef = useRef(previewMode);
  previewModeRef.current = previewMode;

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

  const getShiftStatus = useCallback(
    (now: number) => {
      const current = stateRef.current;
      const demo = previewModeRef.current;
      return evaluateShiftStart(
        current.weeklySchedule,
        demo && current.highDemand,
        now + (demo ? current.simulatedClockOffsetMs : 0),
      );
    },
    [],
  );

  const startShift = useCallback((source?: ShiftStartSource) => {
    if (stateRef.current.isOnline) return true;
    const status = getShiftStatus(Date.now());
    const allowed =
      source === "scheduled"
        ? status.canStartScheduledShift
        : source === "high_demand"
          ? status.canStartHighDemand
          : status.canStart;
    if (!allowed) return false;
    commit((current) => ({
      ...current,
      isOnline: true,
      connectedSince: Date.now(),
      pausedUntil: null,
    }));
    return true;
  }, [commit, getShiftStatus]);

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
        pausedUntil: null,
        simulatedClockOffsetMs: 0,
      };
    });
  }, [commit]);

  const pauseShift = useCallback(
    (minutes: PauseMinutes) => {
      if (minutes !== 10 && minutes !== 20 && minutes !== 30) return false;
      if (!stateRef.current.isOnline) return false;
      return commit((current) => ({
        ...current,
        pausedUntil: Date.now() + minutes * 60_000,
      }));
    },
    [commit],
  );

  const resumeShift = useCallback(() => {
    if (stateRef.current.pausedUntil === null) return;
    commit((current) => ({ ...current, pausedUntil: null }));
  }, [commit]);

  // A pause ends by itself: clear it when its time is up.
  useEffect(() => {
    if (state.pausedUntil === null) return;
    const remaining = state.pausedUntil - Date.now();
    const clear = () => {
      const current = stateRef.current;
      if (current.pausedUntil !== null && current.pausedUntil <= Date.now()) {
        commit((latest) => ({ ...latest, pausedUntil: null }));
      }
    };
    if (remaining <= 0) {
      clear();
      return;
    }
    const timeoutId = window.setTimeout(clear, remaining + 50);
    return () => window.clearTimeout(timeoutId);
  }, [commit, state.pausedUntil]);

  const simulateShiftStart = useCallback(() => {
    if (!previewModeRef.current) return false;
    const now = Date.now();
    const next = getShiftWindow(stateRef.current.weeklySchedule, now);
    if (!next) return false;
    // One second into the shift; the saved schedule is left untouched.
    const offset = Math.max(0, next.startsAt - now + 1000);
    return commit((current) => ({ ...current, simulatedClockOffsetMs: offset }));
  }, [commit]);

  const setHighDemand = useCallback(
    (enabled: boolean) => {
      commit((current) => ({ ...current, highDemand: enabled }));
    },
    [commit],
  );

  const resetDemoShiftState = useCallback(() => {
    if (!previewModeRef.current) return;
    commit((current) => ({
      ...current,
      isOnline: DEFAULT_STATE.isOnline,
      connectedSince: DEFAULT_STATE.connectedSince,
      weeklySchedule: DEFAULT_STATE.weeklySchedule,
      pausedUntil: DEFAULT_STATE.pausedUntil,
      simulatedClockOffsetMs: DEFAULT_STATE.simulatedClockOffsetMs,
      highDemand: DEFAULT_STATE.highDemand,
    }));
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
          (shift.durationHours !== 3 && shift.durationHours !== 4) ||
          !isRiderZoneId(shift.zone)
        ) {
          return false;
        }
        days.add(shift.dayOfWeek);
        return true;
      });
      if (!valid) {
        setStorageError("Revisa los días, la duración y la zona de los turnos.");
        return;
      }
      // A new schedule invalidates any demo time jump made for the old one.
      commit((current) => ({
        ...current,
        weeklySchedule: schedule,
        simulatedClockOffsetMs: current.isOnline
          ? current.simulatedClockOffsetMs
          : 0,
      }));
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
        getShiftStatus,
        startShift,
        endShift,
        pauseShift,
        resumeShift,
        simulateShiftStart,
        setHighDemand,
        resetDemoShiftState,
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
