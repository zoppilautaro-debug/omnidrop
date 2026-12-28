"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  RIDER_ZONES,
  SHIFT_BANDS,
  bookedShiftEnd,
  hasBandBooking,
  SHIFT_WEEK_DAYS,
  STORES,
  getBaseShiftCapacity,
  getShiftDemandLevel,
  getShiftSlotId,
  type RiderZoneId,
  type ShiftBandId,
  type ShiftDemandLevel,
} from "@/lib/omnidrop/data";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { sessionAuthHeaders } from "@/lib/omnidrop/session-client";
import { serverClockOffset } from "@/lib/omnidrop/location-freshness";
import { MAX_SHIFT_MS, SHIFT_LAST_CALL_MS } from "@/lib/omnidrop/shift-end";

// ---------------------------------------------------------------------------
// Cloud sync for the multi-device test (Fase 5, bloque 2)
// ---------------------------------------------------------------------------

/** Where this device keeps the shared test key. */
const SYNC_TOKEN_STORAGE_KEY = "omnidrop_sync_token";
/** Header the /api/orders and /api/rider-location routes check. */
export const SYNC_TOKEN_HEADER = "x-omnidrop-sync-token";

/**
 * Shared test key of this device, or null (local mode). Opening the app once
 * with ?sync=KEY saves it and removes it from the address bar; ?sync=off
 * forgets it.
 */
export function readCloudSyncToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const url = new URL(window.location.href);
    const fromUrl = url.searchParams.get("sync");
    if (fromUrl !== null) {
      url.searchParams.delete("sync");
      window.history.replaceState(window.history.state, "", url.toString());
      const token = fromUrl.trim();
      if (token && token !== "off") {
        window.localStorage.setItem(SYNC_TOKEN_STORAGE_KEY, token);
        return token;
      }
      window.localStorage.removeItem(SYNC_TOKEN_STORAGE_KEY);
      return null;
    }
    return window.localStorage.getItem(SYNC_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

/** Rider this device delivers as, and the order in progress (set by the order store). */
export interface SharedLocationTarget {
  riderId: string;
  orderId: string | null;
}

/** Latest position of a rider as stored in Supabase. */
export interface SharedRiderLocation {
  riderId: string;
  orderId: string | null;
  latitude: number;
  longitude: number;
  accuracyM: number | null;
  updatedAt: string;
}

/**
 * off: no shared key, rider not on shift or no rider known on this device.
 * waiting: waiting for the first GPS reading.
 * sharing: real GPS position sent.
 * no_gps: GPS unavailable (no permission, not https or no support).
 * offline: the server could not be reached; the app keeps working locally.
 * device: Bloque 2a: the OmniDrop π Rider app is the rider's GPS source, so
 *         this browser stopped sending (it asks again after a minute).
 */
export type LocationSharingState = "off" | "waiting" | "sharing" | "no_gps" | "offline" | "device";

const LOCATION_SEND_MIN_GAP_MS = 5_000;
/** Bloque 2a: after "device_is_source", the browser tries again this much later. */
const DEVICE_SOURCE_RETRY_MS = 60_000;
const LOCATION_READ_INTERVAL_MS = 5_000;
const LOCATION_REQUEST_TIMEOUT_MS = 8_000;

function parseSharedLocations(value: unknown): SharedRiderLocation[] {
  if (typeof value !== "object" || value === null) return [];
  const list = (value as { locations?: unknown }).locations;
  if (!Array.isArray(list)) return [];
  return list.flatMap((entry): SharedRiderLocation[] => {
    if (typeof entry !== "object" || entry === null) return [];
    const item = entry as Record<string, unknown>;
    if (
      typeof item.riderId !== "string" ||
      typeof item.latitude !== "number" ||
      typeof item.longitude !== "number" ||
      typeof item.updatedAt !== "string"
    ) {
      return [];
    }
    return [
      {
        riderId: item.riderId,
        orderId: typeof item.orderId === "string" ? item.orderId : null,
        latitude: item.latitude,
        longitude: item.longitude,
        accuracyM: typeof item.accuracyM === "number" ? item.accuracyM : null,
        updatedAt: item.updatedAt,
      },
    ];
  });
}

const STORAGE_KEY = "rider_operations";
/** Demo: when it was last open with the shift on (every 30 s). 2 min of silence: that session was closed. */
const DEMO_SEEN_KEY = "omnidrop_demo_shift_seen";
const SHIFT_BEAT_MS = 30_000;
const DEMO_SILENCE_MS = 2 * 60_000;
/** Acceptance metrics, streaks, account reviews and demo group per rider. */
const METRICS_STORAGE_KEY = "rider_metrics";
const MAX_METRIC_EVENTS = 100;
const MAX_ACCOUNT_REVIEWS = 50;
/** Rejections in a row that trigger the automatic pause. */
export const AUTO_PAUSE_REJECTION_LIMIT = 3;
export const AUTO_PAUSE_MINUTES = 10;
/** Key of the texts, saved as the reason of the pause. */
export const AUTO_PAUSE_REASON = "ui.riderStatusSheet.automaticPauseForRejections";
const MAX_INCIDENTS = 100;
const MAX_SHIFT_SESSIONS = 300;
/** Highest number of riders the Owner can offer in one slot. */
export const MAX_SLOT_CAPACITY = 20;
/** A scheduled shift can be started from this long before it begins. */
export const SHIFT_EARLY_START_MS = 30 * 60_000;
export type PauseMinutes = 10 | 20 | 30;
export type PauseChoice = PauseMinutes | "end";

export type IncidentType =
  | "cancellation"
  | "store_problem"
  | "safety"
  | "merchant_help";

/** A weekly shift the rider is responsible for (derived from a booking). */
export interface ScheduledShift {
  dayOfWeek: number;
  startTime: string;
  durationHours: (typeof SHIFT_BANDS)[number]["durationHours"];
  zone: RiderZoneId;
  bookingId?: string;
}

/**
 * A booked slot. It repeats every week on that day and band. While offered
 * for swap it still belongs to this rider until someone else takes it.
 */
export interface ShiftBooking {
  id: string;
  slotId: string;
  dayOfWeek: number;
  band: ShiftBandId;
  zone: RiderZoneId;
  bookedAt: number;
  offeredForSwap: boolean;
}

/** One finished connection, optionally tied to the booked shift it covered. */
export interface ShiftSession {
  riderId?: string;
  startedAt: number;
  endedAt: number;
  bookingId?: string;
  occurrenceStartsAt?: number;
}

/** One offered slot: day, band and zone with its capacity. */
export interface ShiftSlot {
  id: string;
  dayOfWeek: number;
  band: ShiftBandId;
  zone: RiderZoneId;
  startTime: string;
  durationHours: (typeof SHIFT_BANDS)[number]["durationHours"];
  demand: ShiftDemandLevel;
  /** Demand-based default before any Owner adjustment. */
  baseSlots: number;
  /** Slots offered now (base, or the Owner's adjustment). */
  totalSlots: number;
  /** Slots held by this rider and by other riders. */
  reservedSlots: number;
  availableSlots: number;
  bookingId: string | null;
}

export interface WeeklyHistoryDay {
  dayOfWeek: number;
  /** Local midnight of that day. */
  date: number;
  scheduledCount: number;
  completedMs: number;
  noShowCount: number;
}

export interface WeeklyHistory {
  weekStart: number;
  days: WeeklyHistoryDay[];
  scheduledCount: number;
  completedMs: number;
  noShowCount: number;
}

/** `message` is a key of the texts. */
export interface ShiftActionResult {
  ok: boolean;
  message?: string;
}

function getBand(band: ShiftBandId) {
  return SHIFT_BANDS.find((item) => item.id === band) ?? SHIFT_BANDS[0];
}

function isShiftBandId(value: unknown): value is ShiftBandId {
  return SHIFT_BANDS.some((band) => band.id === value);
}

function bookingsToSchedule(bookings: ShiftBooking[]): ScheduledShift[] {
  return bookings.map((booking) => {
    const band = getBand(booking.band);
    return {
      dayOfWeek: booking.dayOfWeek,
      startTime: band.startTime,
      durationHours: band.durationHours,
      zone: booking.zone,
      bookingId: booking.id,
    };
  });
}

/** Slots offered for one day, band and zone: the Owner's adjustment or the base. */
function getSlotCapacity(
  dayOfWeek: number,
  band: ShiftBandId,
  zone: RiderZoneId,
  capacityOverrides: Record<string, number>,
): number {
  return (
    capacityOverrides[getShiftSlotId(dayOfWeek, band, zone)] ??
    getBaseShiftCapacity(dayOfWeek, band, zone)
  );
}

/**
 * Every day, band and zone of the week, including closed ones (0 slots), with
 * capacity left after other riders and this rider's bookings.
 */
function buildShiftSlotGrid(
  bookings: ShiftBooking[],
  takenByOthers: Record<string, number>,
  capacityOverrides: Record<string, number>,
): ShiftSlot[] {
  const slots: ShiftSlot[] = [];
  for (const { dayOfWeek } of SHIFT_WEEK_DAYS) {
    for (const band of SHIFT_BANDS) {
      for (const zone of RIDER_ZONES) {
        const totalSlots = getSlotCapacity(dayOfWeek, band.id, zone.id, capacityOverrides);
        const id = getShiftSlotId(dayOfWeek, band.id, zone.id);
        const booking = bookings.find((item) => item.slotId === id) ?? null;
        const reservedSlots = (takenByOthers[id] ?? 0) + (booking ? 1 : 0);
        slots.push({
          id,
          dayOfWeek,
          band: band.id,
          zone: zone.id,
          startTime: band.startTime,
          durationHours: band.durationHours,
          demand: getShiftDemandLevel(dayOfWeek, band.id),
          baseSlots: getBaseShiftCapacity(dayOfWeek, band.id, zone.id),
          totalSlots,
          reservedSlots,
          availableSlots: Math.max(0, totalSlots - reservedSlots),
          bookingId: booking?.id ?? null,
        });
      }
    }
  }
  return slots;
}

/** Slots offered to riders: closed ones (0 slots) are left out. */
function buildShiftSlots(
  bookings: ShiftBooking[],
  takenByOthers: Record<string, number>,
  capacityOverrides: Record<string, number>,
): ShiftSlot[] {
  return buildShiftSlotGrid(bookings, takenByOthers, capacityOverrides).filter(
    (slot) => slot.totalSlots > 0 || slot.bookingId !== null,
  );
}

function startOfDay(timestamp: number): Date {
  const day = new Date(timestamp);
  day.setHours(0, 0, 0, 0);
  return day;
}

/**
 * Monday-to-Sunday history of the week that contains `now`. A booking counts
 * for a day only if it existed before that day's shift began. A past shift
 * with no connection covering it is a no-show. Swapped-away shifts no longer
 * belong to the rider, so they never count.
 */
function buildWeeklyHistory(
  bookings: ShiftBooking[],
  sessions: ShiftSession[],
  activeSessionStartedAt: number | null,
  now: number,
): WeeklyHistory {
  const today = startOfDay(now);
  const mondayOffset = (today.getDay() + 6) % 7;
  const weekStart = new Date(today);
  weekStart.setDate(today.getDate() - mondayOffset);
  const allSessions =
    activeSessionStartedAt !== null
      ? [...sessions, { startedAt: activeSessionStartedAt, endedAt: now }]
      : sessions;

  const days = SHIFT_WEEK_DAYS.map(({ dayOfWeek }, index): WeeklyHistoryDay => {
    const dayStart = new Date(weekStart);
    dayStart.setDate(weekStart.getDate() + index);
    const dayEnd = new Date(dayStart);
    dayEnd.setDate(dayStart.getDate() + 1);
    let scheduledCount = 0;
    let noShowCount = 0;
    for (const booking of bookings) {
      if (booking.dayOfWeek !== dayOfWeek) continue;
      const band = getBand(booking.band);
      const [hour, minute] = band.startTime.split(":").map(Number);
      const startsAt = new Date(dayStart);
      startsAt.setHours(hour, minute, 0, 0);
      const occurrenceStart = startsAt.getTime();
      const occurrenceEnd = occurrenceStart + band.durationHours * 60 * 60_000;
      if (occurrenceStart < booking.bookedAt) continue;
      scheduledCount += 1;
      if (occurrenceEnd > now) continue;
      const covered = allSessions.some(
        (session) =>
          (session.bookingId === booking.id &&
            session.occurrenceStartsAt === occurrenceStart) ||
          (session.startedAt < occurrenceEnd && session.endedAt > occurrenceStart),
      );
      if (!covered) noShowCount += 1;
    }
    const completedMs = allSessions
      .filter(
        (session) =>
          session.startedAt >= dayStart.getTime() &&
          session.startedAt < dayEnd.getTime(),
      )
      .reduce((sum, session) => sum + Math.max(0, session.endedAt - session.startedAt), 0);
    return {
      dayOfWeek,
      date: dayStart.getTime(),
      scheduledCount,
      completedMs,
      noShowCount,
    };
  });

  return {
    weekStart: weekStart.getTime(),
    days,
    scheduledCount: days.reduce((sum, day) => sum + day.scheduledCount, 0),
    completedMs: days.reduce((sum, day) => sum + day.completedMs, 0),
    noShowCount: days.reduce((sum, day) => sum + day.noShowCount, 0),
  };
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

/** Prefer the latest started shift during handoff, otherwise the nearest upcoming one. */
export function getShiftWindow(
  shifts: ScheduledShift[],
  now: number,
): ShiftWindow | null {
  let best: ShiftWindow | null = null;
  const today = new Date(now);
  // Start from yesterday so a shift that crosses midnight is still found.
  // A day can hold several bookings (different bands).
  for (let offset = -1; offset <= 7; offset += 1) {
    const day = new Date(today);
    day.setDate(today.getDate() + offset);
    for (const shift of shifts) {
      if (shift.dayOfWeek !== day.getDay()) continue;
      const [hour, minute] = shift.startTime.split(":").map(Number);
      const occurrence = new Date(day);
      occurrence.setHours(hour, minute, 0, 0);
      const startsAt = occurrence.getTime();
      const endsAt = startsAt + shift.durationHours * 60 * 60_000;
      if (endsAt <= now) continue;
      if (!best || (startsAt <= now
        ? best.startsAt > now || startsAt > best.startsAt
        : startsAt < best.startsAt)) best = { shift, startsAt, endsAt };
    }
  }
  return best;
}

/**
 * When the connection ends by itself, on the shift clock (real time plus the demo offset), or
 * null off shift: the end of the booked shift it covers (F6.2) or 8 h after it started, whichever is first.
 */
function activeShiftEnd(state: RiderOperationsState, clockOffsetMs: number): number | null {
  if (!state.isOnline || state.connectedSince === null) return null;
  const { activeBooking, bookings } = state;
  const limit = state.connectedSince + MAX_SHIFT_MS + clockOffsetMs;
  const booking = bookings.find((item) => item.id === activeBooking?.bookingId);
  return activeBooking && booking
    ? Math.min(limit, bookedShiftEnd(bookings, booking, activeBooking.occurrenceStartsAt))
    : limit;
}

/** Ends the connection and keeps it in the history: never before it started nor over 8 h. */
function closeShift(state: RiderOperationsState, endedAt = Date.now()): RiderOperationsState {
  if (!state.isOnline || state.connectedSince === null) return state;
  const startedAt = state.connectedSince;
  const session: ShiftSession = {
    startedAt,
    riderId: state.connectedRiderId,
    endedAt: Math.max(startedAt, Math.min(Date.now(), startedAt + MAX_SHIFT_MS, endedAt)),
    ...state.activeBooking,
  };
  return {
    ...state,
    isOnline: false,
    connectedSince: null,
    connectedRiderId: undefined,
    demoShift: undefined,
    queuedPause: undefined,
    totalConnectedMs: state.totalConnectedMs + session.endedAt - startedAt,
    shiftSessions: [...state.shiftSessions, session].slice(-MAX_SHIFT_SESSIONS),
    activeBooking: null,
    pausedUntil: null,
    pauseReason: null,
    simulatedClockOffsetMs: 0,
  };
}

/** Last sign of life of a demo with the shift on; now when there is none, or with `mark`. */
function demoSeenAt(mark = false): number {
  const now = Date.now();
  try {
    if (mark) window.localStorage.setItem(DEMO_SEEN_KEY, String(now));
    return Number(window.localStorage.getItem(DEMO_SEEN_KEY)) || now;
  } catch {
    return now;
  }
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

/** Vehicle documents attached at sign-up (motorcycle and car). */
export type RiderDocumentKind = "license" | "insurance";
/** "not_required" for bike; motorcycle and car start "pending_review". */
export type RiderDocumentStatus = "not_required" | "pending_review" | "verified";

/**
 * Metadata of an attached file. DEMO: only name, type and size are kept; the
 * file itself is not uploaded or stored anywhere (no server yet).
 */
export interface RiderDocumentMeta {
  kind: RiderDocumentKind;
  fileName: string;
  fileType: string;
  sizeBytes: number;
  attachedAt: number;
  /** Key of the file saved in this browser (IndexedDB), when it was saved. */
  fileId?: string;
}

/*
 * Vehicle document files, saved only in this browser (IndexedDB, shared by
 * every tab and page of the app, kept after reloading). Nothing is uploaded.
 * Admin opens them with "Ver documento". DEMO: do not use real documents.
 */
const DOCUMENT_DB_NAME = "omnidrop_rider_documents";
const DOCUMENT_STORE = "files";

function openDocumentDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !window.indexedDB) {
      reject(new Error("IndexedDB is not available in this browser."));
      return;
    }
    const request = window.indexedDB.open(DOCUMENT_DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(DOCUMENT_STORE)) {
        request.result.createObjectStore(DOCUMENT_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open the document store."));
  });
}

/** Saves a document file in this browser and returns its key. */
export async function saveRiderDocumentFile(file: Blob): Promise<string> {
  const db = await openDocumentDb();
  const fileId = `doc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(DOCUMENT_STORE, "readwrite");
      transaction.objectStore(DOCUMENT_STORE).put(file, fileId);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error ?? new Error("Could not save the file."));
      transaction.onabort = () => reject(transaction.error ?? new Error("Saving the file was aborted."));
    });
  } finally {
    db.close();
  }
  return fileId;
}

/** Reads a saved document file, or null when it is not in this browser. */
export async function loadRiderDocumentFile(fileId: string): Promise<Blob | null> {
  const db = await openDocumentDb();
  try {
    return await new Promise<Blob | null>((resolve, reject) => {
      const request = db.transaction(DOCUMENT_STORE, "readonly").objectStore(DOCUMENT_STORE).get(fileId);
      request.onsuccess = () => resolve(request.result instanceof Blob ? request.result : null);
      request.onerror = () => reject(request.error ?? new Error("Could not read the file."));
    });
  } finally {
    db.close();
  }
}

export interface RiderDocumentRecord {
  vehicle: RiderVehicle;
  status: RiderDocumentStatus;
  documents: RiderDocumentMeta[];
  submittedAt: number;
  verifiedAt: number | null;
  verifiedBy: string | null;
}

interface RiderOperationsState {
  connectedRiderId?: string;
  /** Started in the demo: it ends with that session and never passes to a real one. */
  demoShift?: boolean;
  isOnline: boolean;
  connectedSince: number | null;
  totalConnectedMs: number;
  /** Booked weekly slots of this rider (the demo shares one rider shift state). */
  bookings: ShiftBooking[];
  /** Demo: slots filled by other riders, e.g. after taking a swap. */
  takenByOthers: Record<string, number>;
  /** Owner adjustments: slots offered per slot id, replacing the base capacity. */
  capacityOverrides: Record<string, number>;
  /** Finished connections, newest last. */
  shiftSessions: ShiftSession[];
  /** Booked shift the current connection covers, if it was started from one. */
  activeBooking: { bookingId: string; occurrenceStartsAt: number } | null;
  incidents: RiderIncident[];
  riderProfiles: Record<string, RiderProfile>;
  /** Vehicle documents and their verification, by rider id. */
  riderDocuments: Record<string, RiderDocumentRecord>;
  preferences: RiderPreferences;
  /** While set and in the future, the rider is on shift but takes no new orders. */
  queuedPause?: { choice: PauseChoice; orderIds: string[] };
  pausedUntil: number | null;
  /** Why the current pause started, e.g. the automatic pause after rejections. */
  pauseReason: string | null;
  /** Demo only: shifts the clock used for shift rules. Never changes the schedule. */
  simulatedClockOffsetMs: number;
  /** Demo only: allows starting outside a scheduled shift. */
  highDemand: boolean;
}

interface RiderOperationsContextValue extends RiderOperationsState {
  storageError: string | null;
  /** Demo mode: enables simulation tools such as forcing a group. */
  demoMode: boolean;
  /** Acceptance metrics, rejection streak, account reviews and demo group per rider. */
  riderMetrics: RiderMetrics;
  metricsStorageError: string | null;
  recordRiderMetric: (
    riderId: string,
    kind: RiderMetricEventKind,
    orderId: string,
    reason?: string,
  ) => RecordRiderMetricResult;
  resetRejectionStreak: (riderId: string) => void;
  /** Demo only. Returns false outside demo mode. */
  setRiderGroupOverride: (riderId: string, group: RiderGroup | null) => boolean;
  /** Weekly group (1-6), its inputs and booking opening, at `now`. */
  getRiderGroupSummary: (riderId: string, now: number) => RiderGroupSummary;
  /** The rider's weekly shifts, derived from `bookings`. */
  weeklySchedule: ScheduledShift[];
  /** Offered slots for the week with their remaining capacity. */
  shiftSlots: ShiftSlot[];
  /** Admin: every day, band and zone, closed ones (0 slots) included. */
  shiftSlotGrid: ShiftSlot[];
  /**
   * Admin: changes the slots offered by `delta`. It never goes below the
   * slots already reserved nor above MAX_SLOT_CAPACITY.
   */
  adjustSlotCapacity: (slotId: string, delta: number) => ShiftActionResult;
  /** Admin: same change for several slots at once (e.g. weekend nights). */
  adjustSlotsCapacity: (slotIds: string[], delta: number) => ShiftActionResult;
  /** Admin: drops every adjustment; all slots go back to their base capacity. */
  resetSlotCapacities: () => void;
  /** Books one slot. Fails when full, already booked or the band is taken that day. */
  bookSlot: (slotId: string) => ShiftActionResult;
  /** Offers a booked shift for swap; the rider stays responsible until taken. */
  offerSwap: (bookingId: string) => ShiftActionResult;
  /** Keeps the shift: withdraws it from swap, without penalty. */
  cancelSwap: (bookingId: string) => ShiftActionResult;
  /** Demo only: another rider takes the offered shift; no penalty for this rider. */
  simulateSwapTaken: (bookingId: string) => ShiftActionResult;
  /** Monday-to-Sunday history of the week that contains `now`. */
  getWeeklyHistory: (now: number) => WeeklyHistory;
  /** Shift rules at `now` (demo offset and high demand apply only in preview). */
  getShiftStatus: (now: number) => ShiftStatus;
  /**
   * Returns false, without changes, when that way of starting is not allowed.
   * Without a source, either allowed way is accepted.
   */
  startShift: (source?: ShiftStartSource, riderId?: string) => boolean;
  /**
   * F6.2: `endedAt` (real time) records an automatic close at the shift's end
   * even when the app was closed then; it is kept between the start and now,
   * and never over 8 h.
   */
  endShift: (endedAt?: number) => void;
  /**
   * F6.2: end of this connection on the shift clock (demo offset included): the
   * booked shift's, or 8 h after it started; null off shift.
   */
  activeShiftEndsAt: number | null;
  /** Returns false unless the rider is on shift. */
  pauseShift: (choice: PauseChoice, orderIds?: string[]) => boolean;
  resumeShift: () => void;
  /** Demo only: jumps the shift clock to the start of the next scheduled shift. */
  simulateShiftStart: () => boolean;
  /** Demo only (F6.2): jumps the shift clock to 5 min before the current shift ends. */
  simulateShiftEnd: () => boolean;
  setHighDemand: (enabled: boolean) => void;
  /**
   * Preview only. Back to "Sin turno": no active shift, pause, bookings, swap
   * transfers, Owner slot adjustments, connection history, demo time jump or
   * high demand, so every slot returns to its base capacity. Incidents,
   * profiles and preferences are kept.
   */
  resetDemoShiftState: () => void;
  reportIncident: (type: IncidentType, orderId?: string) => void;
  reportMerchantIncident: (storeId: string) => boolean;
  updateRiderProfile: (
    riderId: string,
    patch: Partial<Pick<RiderProfile, "vehicle" | "insurancePolicyNumber">>,
  ) => void;
  signIndependentAgreement: (riderId: string) => boolean;
  /**
   * Records the vehicle documents of a sign-up. Bike: "not_required".
   * Motorcycle and car need a license and an insurance file: "pending_review".
   */
  submitRiderDocuments: (
    riderId: string,
    vehicle: RiderVehicle,
    documents: Omit<RiderDocumentMeta, "attachedAt">[],
  ) => boolean;
  /** Owner or Lead Moderator: marks pending documents as verified. */
  verifyRiderDocuments: (riderId: string, reviewer: string) => boolean;
  updatePreferences: (patch: Partial<RiderPreferences>) => void;
  /** Latest rider positions shared through Supabase (empty in local mode). */
  sharedRiderLocations: SharedRiderLocation[];
  /** Bloque 1: server time minus this phone's time (Date header of the last read), for position ages. */
  serverClockOffsetMs: number;
  /** State of this device's GPS sharing. */
  locationSharing: LocationSharingState;
  /** Called by the order store: which rider this device is and its active order. */
  setSharedLocationTarget: (target: SharedLocationTarget | null) => void;
}

const DEFAULT_STATE: RiderOperationsState = {
  isOnline: false,
  connectedSince: null,
  totalConnectedMs: 0,
  bookings: [],
  takenByOthers: {},
  capacityOverrides: {},
  shiftSessions: [],
  activeBooking: null,
  incidents: [],
  riderProfiles: {},
  riderDocuments: {},
  preferences: {
    inAppOrderUpdates: true,
    shiftReminders: true,
  },
  pausedUntil: null,
  pauseReason: null,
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

  const capacityOverrides: Record<string, number> = {};
  if (isRecord(parsed.capacityOverrides)) {
    const knownSlotIds = new Set(
      buildShiftSlotGrid([], {}, {}).map((slot) => slot.id),
    );
    for (const [slotId, value] of Object.entries(parsed.capacityOverrides)) {
      if (
        !knownSlotIds.has(slotId) ||
        typeof value !== "number" ||
        !Number.isInteger(value) ||
        value < 0 ||
        value > MAX_SLOT_CAPACITY
      ) {
        continue;
      }
      capacityOverrides[slotId] = value;
    }
  }

  // Only bookings made with the slot screen are kept. Schedules saved by the
  // old weekly form are not migrated, so "Mis horarios" starts empty.
  const bookings: ShiftBooking[] = [];
  const addBooking = (
    dayOfWeek: number,
    band: ShiftBandId,
    zone: RiderZoneId,
    bookedAt: number,
    offeredForSwap: boolean,
    id: string,
  ) => {
    const slotId = getShiftSlotId(dayOfWeek, band, zone);
    // One booking per day and band; duplicates and closed slots are dropped.
    if (getSlotCapacity(dayOfWeek, band, zone, capacityOverrides) <= 0) return;
    if (hasBandBooking(bookings, dayOfWeek, band)) {
      return;
    }
    bookings.push({ id, slotId, dayOfWeek, band, zone, bookedAt, offeredForSwap });
  };
  if (Array.isArray(parsed.bookings)) {
    for (const entry of parsed.bookings) {
      if (!isRecord(entry)) continue;
      const { id, dayOfWeek, band, zone, bookedAt, offeredForSwap } = entry;
      if (
        typeof id !== "string" ||
        !id ||
        typeof dayOfWeek !== "number" ||
        !Number.isInteger(dayOfWeek) ||
        dayOfWeek < 0 ||
        dayOfWeek > 6 ||
        !isShiftBandId(band) ||
        !isRiderZoneId(zone) ||
        typeof bookedAt !== "number" ||
        !Number.isFinite(bookedAt)
      ) {
        console.warn("Rider operations: invalid shift booking omitted.");
        continue;
      }
      addBooking(dayOfWeek, band, zone, bookedAt, offeredForSwap === true, id);
    }
  }

  const takenByOthers: Record<string, number> = {};
  if (isRecord(parsed.takenByOthers)) {
    for (const [slotId, value] of Object.entries(parsed.takenByOthers)) {
      if (typeof value === "number" && Number.isInteger(value) && value > 0) {
        takenByOthers[slotId] = value;
      }
    }
  }

  const shiftSessions: ShiftSession[] = [];
  if (Array.isArray(parsed.shiftSessions)) {
    for (const entry of parsed.shiftSessions.slice(-MAX_SHIFT_SESSIONS)) {
      if (!isRecord(entry)) continue;
      const { startedAt, endedAt, bookingId, occurrenceStartsAt } = entry;
      if (
        typeof startedAt !== "number" ||
        !Number.isFinite(startedAt) ||
        typeof endedAt !== "number" ||
        !Number.isFinite(endedAt) ||
        endedAt < startedAt
      ) {
        continue;
      }
      shiftSessions.push({
        riderId: typeof entry.riderId === "string" ? entry.riderId : undefined,
        startedAt,
        endedAt,
        ...(typeof bookingId === "string" ? { bookingId } : {}),
        ...(typeof occurrenceStartsAt === "number" && Number.isFinite(occurrenceStartsAt)
          ? { occurrenceStartsAt }
          : {}),
      });
    }
  }

  const rawActiveBooking = parsed.activeBooking;
  const activeBooking =
    isOnline &&
    isRecord(rawActiveBooking) &&
    typeof rawActiveBooking.bookingId === "string" &&
    typeof rawActiveBooking.occurrenceStartsAt === "number" &&
    Number.isFinite(rawActiveBooking.occurrenceStartsAt)
      ? {
          bookingId: rawActiveBooking.bookingId,
          occurrenceStartsAt: rawActiveBooking.occurrenceStartsAt,
        }
      : null;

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

  // Lenient: an invalid document record is dropped, not fatal.
  const riderDocuments: Record<string, RiderDocumentRecord> = {};
  if (isRecord(parsed.riderDocuments)) {
    const finite = (value: unknown): value is number =>
      typeof value === "number" && Number.isFinite(value);
    for (const [riderId, value] of Object.entries(parsed.riderDocuments)) {
      if (!riderId || !isRecord(value)) continue;
      const { vehicle, status, documents, submittedAt, verifiedAt, verifiedBy } = value;
      if (
        (vehicle !== "bike" && vehicle !== "motorcycle" && vehicle !== "car") ||
        (status !== "not_required" && status !== "pending_review" && status !== "verified") ||
        !Array.isArray(documents) ||
        !finite(submittedAt) ||
        (verifiedAt !== null && !finite(verifiedAt)) ||
        (verifiedBy !== null && typeof verifiedBy !== "string")
      ) {
        continue;
      }
      const metas: RiderDocumentMeta[] = [];
      for (const raw of documents) {
        if (!isRecord(raw)) continue;
        const { kind, fileName, fileType, sizeBytes, attachedAt, fileId } = raw;
        if (
          (kind === "license" || kind === "insurance") &&
          typeof fileName === "string" &&
          fileName.length > 0 &&
          fileName.length <= 200 &&
          typeof fileType === "string" &&
          finite(sizeBytes) &&
          sizeBytes >= 0 &&
          finite(attachedAt)
        ) {
          metas.push({
            kind,
            fileName,
            fileType,
            sizeBytes,
            attachedAt,
            ...(typeof fileId === "string" && fileId.length > 0 && fileId.length <= 80 ? { fileId } : {}),
          });
        }
      }
      riderDocuments[riderId] = {
        vehicle,
        status,
        documents: metas,
        submittedAt,
        verifiedAt: verifiedAt as number | null,
        verifiedBy: verifiedBy as string | null,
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

  const pending = parsed.queuedPause;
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

  const loaded: RiderOperationsState = {
    isOnline,
    connectedRiderId: isOnline && typeof parsed.connectedRiderId === "string" ? parsed.connectedRiderId : undefined,
    demoShift: isOnline && parsed.demoShift === true,
    connectedSince: isOnline ? connectedSince : null,
    totalConnectedMs,
    bookings,
    takenByOthers,
    capacityOverrides,
    shiftSessions,
    activeBooking,
    incidents,
    riderProfiles,
    riderDocuments,
    preferences,
    queuedPause: isOnline && isRecord(pending) &&
      (pending.choice === "end" || pending.choice === 10 || pending.choice === 20 || pending.choice === 30) &&
      Array.isArray(pending.orderIds) && pending.orderIds.length && pending.orderIds.every(id => typeof id === "string")
      ? { choice: pending.choice, orderIds: pending.orderIds } : undefined,
    pausedUntil,
    pauseReason:
      pausedUntil !== null && typeof parsed.pauseReason === "string"
        ? parsed.pauseReason
        : null,
    simulatedClockOffsetMs,
    highDemand: parsed.highDemand === true,
  };
  // Left on with the app closed: it ended at its 8 hours.
  return connectedSince !== null && Date.now() - connectedSince >= MAX_SHIFT_MS ? closeShift(loaded) : loaded;
}

export type RiderMetricEventKind = "accepted" | "rejected" | "penalty" | "ticket";

export interface RiderMetricEvent {
  id: string;
  orderId: string;
  kind: RiderMetricEventKind;
  createdAt: number;
  reason?: string;
}

export type RiderAccountReviewKind = "auto_pause_rejections";

/** Account review or alert left in the rider's history (demo, local). */
export interface RiderAccountReview {
  id: string;
  kind: RiderAccountReviewKind;
  createdAt: number;
  note: string;
}

export type RiderGroup = 1 | 2 | 3 | 4 | 5 | 6;

export interface RiderMetric {
  accepted: number;
  rejected: number;
  penaltyPoints: number;
  /** Rejections in a row; back to 0 on accept, pickup, auto pause or demo reset. */
  consecutiveRejections: number;
  events: RiderMetricEvent[];
  accountReviews: RiderAccountReview[];
  /** Demo only: group forced from Admin instead of the calculated one. */
  groupOverride: RiderGroup | null;
}

export type RiderMetrics = Record<string, RiderMetric>;

export const EMPTY_RIDER_METRIC: RiderMetric = {
  accepted: 0,
  rejected: 0,
  penaltyPoints: 0,
  consecutiveRejections: 0,
  events: [],
  accountReviews: [],
  groupOverride: null,
};

/** Points added per penalty event (kept from the Rider view rules). */
export const RIDER_PENALTY_POINTS = 20;

function isRiderGroup(value: unknown): value is RiderGroup {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 6;
}

function nonNegativeInteger(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;
}

/** Reads saved metrics; data saved before streaks and reviews existed still loads. */
function parseRiderMetrics(value: unknown): RiderMetrics {
  if (!isRecord(value)) return {};
  const result: RiderMetrics = {};
  for (const [riderId, raw] of Object.entries(value)) {
    if (!riderId || !isRecord(raw)) continue;
    const events: RiderMetricEvent[] = [];
    if (Array.isArray(raw.events)) {
      for (const entry of raw.events.slice(0, MAX_METRIC_EVENTS)) {
        if (
          !isRecord(entry) ||
          typeof entry.id !== "string" ||
          typeof entry.orderId !== "string" ||
          typeof entry.createdAt !== "number" ||
          !Number.isFinite(entry.createdAt) ||
          (entry.kind !== "accepted" &&
            entry.kind !== "rejected" &&
            entry.kind !== "penalty" &&
            entry.kind !== "ticket")
        ) {
          continue;
        }
        events.push({
          id: entry.id,
          orderId: entry.orderId,
          kind: entry.kind,
          createdAt: entry.createdAt,
          ...(typeof entry.reason === "string" ? { reason: entry.reason } : {}),
        });
      }
    }
    const accountReviews: RiderAccountReview[] = [];
    if (Array.isArray(raw.accountReviews)) {
      for (const entry of raw.accountReviews.slice(0, MAX_ACCOUNT_REVIEWS)) {
        if (
          !isRecord(entry) ||
          typeof entry.id !== "string" ||
          entry.kind !== "auto_pause_rejections" ||
          typeof entry.createdAt !== "number" ||
          !Number.isFinite(entry.createdAt) ||
          typeof entry.note !== "string"
        ) {
          continue;
        }
        accountReviews.push({
          id: entry.id,
          kind: entry.kind,
          createdAt: entry.createdAt,
          note: entry.note,
        });
      }
    }
    result[riderId] = {
      accepted: nonNegativeInteger(raw.accepted),
      rejected: nonNegativeInteger(raw.rejected),
      penaltyPoints:
        typeof raw.penaltyPoints === "number" &&
        Number.isFinite(raw.penaltyPoints) &&
        raw.penaltyPoints >= 0
          ? raw.penaltyPoints
          : 0,
      consecutiveRejections: nonNegativeInteger(raw.consecutiveRejections),
      events,
      accountReviews,
      groupOverride: isRiderGroup(raw.groupOverride) ? raw.groupOverride : null,
    };
  }
  return result;
}

/**
 * Metrics from `rider_metrics`, or, for data saved by older versions, from
 * `rider_operations.riderMetrics` (migrated on the next save).
 */
function readStoredRiderMetrics(): RiderMetrics {
  const own = window.localStorage.getItem(METRICS_STORAGE_KEY);
  if (own !== null) return parseRiderMetrics(JSON.parse(own));
  const legacy = window.localStorage.getItem(STORAGE_KEY);
  if (!legacy) return {};
  const data: unknown = JSON.parse(legacy);
  return isRecord(data) ? parseRiderMetrics(data.riderMetrics) : {};
}

/** Booking opening per group: Group 1 books first. Information only for now. */
export const RIDER_GROUP_BOOKING_OPENINGS: Record<
  RiderGroup,
  { dayOfWeek: number; time: string }
> = {
  1: { dayOfWeek: 3, time: "09:00" },
  2: { dayOfWeek: 3, time: "18:00" },
  3: { dayOfWeek: 4, time: "12:00" },
  4: { dayOfWeek: 4, time: "18:00" },
  5: { dayOfWeek: 5, time: "15:00" },
  6: { dayOfWeek: 6, time: "10:00" },
};

/** Next moment (after `now`) when that group's booking opens. */
function getNextBookingOpening(group: RiderGroup, now: number): number {
  const { dayOfWeek, time } = RIDER_GROUP_BOOKING_OPENINGS[group];
  const [hour, minute] = time.split(":").map(Number);
  const candidate = new Date(now);
  candidate.setHours(hour, minute, 0, 0);
  candidate.setDate(candidate.getDate() + ((dayOfWeek - candidate.getDay() + 7) % 7));
  if (candidate.getTime() <= now) candidate.setDate(candidate.getDate() + 7);
  return candidate.getTime();
}

const GROUP_WINDOW_MS = 7 * 24 * 60 * 60_000;
const SPECIAL_STEP_MS = 5 * 60_000;
const NIGHT_BAND = SHIFT_BANDS.find((band) => band.id === "night") ?? SHIFT_BANDS[0];

/** Night band (from its start until it ends) or Saturday/Sunday. */
function isSpecialTime(timestamp: number): boolean {
  const date = new Date(timestamp);
  const day = date.getDay();
  if (day === 0 || day === 6) return true;
  const [hour, minute] = NIGHT_BAND.startTime.split(":").map(Number);
  const minutes = date.getHours() * 60 + date.getMinutes();
  const start = hour * 60 + minute;
  const end = start + NIGHT_BAND.durationHours * 60;
  return minutes >= start ? minutes < end : minutes + 24 * 60 < end;
}

export interface RiderGroupSummary {
  /** Group in effect (the demo override, if any). */
  group: RiderGroup;
  /** Group calculated from the metrics. */
  computedGroup: RiderGroup;
  simulated: boolean;
  /** 0-100, or null without enough history. */
  score: number | null;
  acceptanceRate: number | null;
  decisions: number;
  /** Worked hours over planned hours of past booked shifts, last 7 days. */
  compliancePercent: number | null;
  plannedHours: number;
  workedHours: number;
  /** Hours connected at night or on weekends, last 7 days. */
  specialHours: number;
  autoPausesLast7Days: number;
  consecutiveRejections: number;
  bookingOpening: { dayOfWeek: number; time: string };
  nextBookingOpensAt: number;
}

function groupFromScore(score: number): RiderGroup {
  if (score >= 92) return 1;
  if (score >= 85) return 2;
  if (score >= 75) return 3;
  if (score >= 65) return 4;
  if (score >= 50) return 5;
  return 6;
}

/**
 * Weekly group, 1 (best) to 6. Score = acceptance (weight 60) and shift
 * compliance (weight 40), averaged over what exists, plus up to 10 points
 * for special hours (2 per hour), minus 5 per automatic pause in 7 days.
 * Without acceptance or shift history the rider starts in Group 4.
 * Shift data is the demo's single shared shift, the same for every rider.
 */
function buildRiderGroupSummary(
  metric: RiderMetric,
  bookings: ShiftBooking[],
  sessions: ShiftSession[],
  activeSessionStartedAt: number | null,
  now: number,
): RiderGroupSummary {
  const from = now - GROUP_WINDOW_MS;
  const allSessions =
    activeSessionStartedAt !== null
      ? [...sessions, { startedAt: activeSessionStartedAt, endedAt: now }]
      : sessions;

  const decisions = metric.accepted + metric.rejected;
  const acceptanceRate =
    decisions > 0 ? Math.round((metric.accepted / decisions) * 100) : null;

  // Past booked occurrences in the window, and the time covered by sessions.
  // Count the shared handoff once, regardless of reservation order.
  const ordered = [...bookings].sort((a, b) => getBand(a.band).startTime.localeCompare(getBand(b.band).startTime));
  let plannedMs = 0;
  let workedMs = 0;
  const day = new Date(from);
  day.setHours(0, 0, 0, 0);
  for (; day.getTime() <= now; day.setDate(day.getDate() + 1)) {
    let countedUntil = 0;
    for (const booking of ordered) {
      if (booking.dayOfWeek !== day.getDay()) continue;
      const band = getBand(booking.band);
      const [hour, minute] = band.startTime.split(":").map(Number);
      const startsAt = new Date(day);
      startsAt.setHours(hour, minute, 0, 0);
      const start = startsAt.getTime();
      const end = start + band.durationHours * 60 * 60_000;
      if (start < from || end > now || start < booking.bookedAt) continue;
      const uncoveredStart = Math.max(start, countedUntil);
      countedUntil = end;
      plannedMs += end - uncoveredStart;
      for (const session of allSessions) {
        workedMs += Math.max(
          0,
          Math.min(end, session.endedAt) - Math.max(uncoveredStart, session.startedAt),
        );
      }
    }
  }
  workedMs = Math.min(workedMs, plannedMs);
  const compliancePercent =
    plannedMs > 0 ? Math.round((workedMs / plannedMs) * 100) : null;

  let specialMs = 0;
  for (const session of allSessions) {
    const start = Math.max(from, session.startedAt);
    for (let at = start; at < session.endedAt; at += SPECIAL_STEP_MS) {
      if (isSpecialTime(at)) specialMs += Math.min(SPECIAL_STEP_MS, session.endedAt - at);
    }
  }
  const specialHours = Math.round((specialMs / 3_600_000) * 10) / 10;

  const autoPausesLast7Days = metric.accountReviews.filter(
    (review) => review.kind === "auto_pause_rejections" && review.createdAt >= from,
  ).length;

  const parts: { value: number; weight: number }[] = [];
  if (acceptanceRate !== null) parts.push({ value: acceptanceRate, weight: 60 });
  if (compliancePercent !== null) parts.push({ value: compliancePercent, weight: 40 });
  let score: number | null = null;
  if (parts.length > 0) {
    const weight = parts.reduce((sum, part) => sum + part.weight, 0);
    const base = parts.reduce((sum, part) => sum + part.value * part.weight, 0) / weight;
    score = Math.round(
      Math.max(0, Math.min(100, base + Math.min(10, specialHours * 2) - autoPausesLast7Days * 5)),
    );
  }
  const computedGroup: RiderGroup = score === null ? 4 : groupFromScore(score);
  const group = metric.groupOverride ?? computedGroup;

  return {
    group,
    computedGroup,
    simulated: metric.groupOverride !== null,
    score,
    acceptanceRate,
    decisions,
    compliancePercent,
    plannedHours: Math.round((plannedMs / 3_600_000) * 10) / 10,
    workedHours: Math.round((workedMs / 3_600_000) * 10) / 10,
    specialHours,
    autoPausesLast7Days,
    consecutiveRejections: metric.consecutiveRejections,
    bookingOpening: RIDER_GROUP_BOOKING_OPENINGS[group],
    nextBookingOpensAt: getNextBookingOpening(group, now),
  };
}

export interface RecordRiderMetricResult {
  saved: boolean;
  /** True when this rejection triggered the automatic 10-minute pause. */
  autoPaused: boolean;
}

/**
 * Serializes the shift state keeping fields this context does not own.
 * Rider metrics (level, acceptance bonus) now live in `rider_metrics`, but
 * older saves keep them in `rider_operations.riderMetrics` until the Rider
 * view migrates them, so a shift start or end must never drop that field.
 */
function serializeOperations(next: RiderOperationsState): string {
  let legacyMetrics: unknown;
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = stored ? JSON.parse(stored) : null;
    if (isRecord(parsed)) legacyMetrics = parsed.riderMetrics;
  } catch {
    legacyMetrics = undefined;
  }
  return JSON.stringify(
    legacyMetrics !== undefined ? { ...next, riderMetrics: legacyMetrics } : next,
  );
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
  const { previewMode, isAuthenticated } = usePiAuth();
  const previewModeRef = useRef(previewMode);
  previewModeRef.current = previewMode;

  const commit = useCallback(
    (update: (current: RiderOperationsState) => RiderOperationsState) => {
      const next = update(stateRef.current);
      stateRef.current = next;
      setState(next);
      try {
        window.localStorage.setItem(STORAGE_KEY, serializeOperations(next));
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

  const [riderMetrics, setRiderMetricsState] = useState<RiderMetrics>({});
  const [metricsStorageError, setMetricsStorageError] = useState<string | null>(null);
  const metricsRef = useRef(riderMetrics);
  metricsRef.current = riderMetrics;

  const commitMetrics = useCallback(
    (update: (current: RiderMetrics) => RiderMetrics) => {
      const next = update(metricsRef.current);
      metricsRef.current = next;
      setRiderMetricsState(next);
      try {
        window.localStorage.setItem(METRICS_STORAGE_KEY, JSON.stringify(next));
        setMetricsStorageError(null);
        return true;
      } catch (error) {
        setMetricsStorageError(
          `No se pudo guardar ${METRICS_STORAGE_KEY}: ${errorMessage(error)}`,
        );
        return false;
      }
    },
    [],
  );

  useEffect(() => {
    try {
      const loaded = readStoredRiderMetrics();
      metricsRef.current = loaded;
      setRiderMetricsState(loaded);
    } catch (error) {
      setMetricsStorageError(`No se pudo leer ${METRICS_STORAGE_KEY}: ${errorMessage(error)}`);
    }

    function syncStoredMetrics(event: StorageEvent) {
      if (event.key !== METRICS_STORAGE_KEY && event.key !== null) return;
      try {
        const loaded = event.newValue === null ? {} : parseRiderMetrics(JSON.parse(event.newValue));
        metricsRef.current = loaded;
        setRiderMetricsState(loaded);
        setMetricsStorageError(null);
      } catch (error) {
        setMetricsStorageError(`No se pudo leer ${METRICS_STORAGE_KEY}: ${errorMessage(error)}`);
      }
    }

    window.addEventListener("storage", syncStoredMetrics);
    return () => window.removeEventListener("storage", syncStoredMetrics);
  }, []);

  /**
   * Records an acceptance metric. A rejection adds to the streak; at 3 in a
   * row while delivering (on shift, not paused) the rider is paused for 10 min
   * with an explicit reason, an account review is saved and the streak resets.
   * Accepting resets the streak.
   */
  const recordRiderMetric = useCallback(
    (
      riderId: string,
      kind: RiderMetricEventKind,
      orderId: string,
      reason?: string,
    ): RecordRiderMetricResult => {
      if (!riderId.trim()) return { saved: false, autoPaused: false };
      const now = Date.now();
      const previous = metricsRef.current[riderId] ?? EMPTY_RIDER_METRIC;
      const streak =
        kind === "rejected"
          ? previous.consecutiveRejections + 1
          : kind === "accepted"
            ? 0
            : previous.consecutiveRejections;
      const operations = stateRef.current;
      const delivering =
        operations.isOnline &&
        (operations.pausedUntil === null || operations.pausedUntil <= now);
      const autoPause =
        kind === "rejected" && streak >= AUTO_PAUSE_REJECTION_LIMIT && delivering;
      const saved = commitMetrics((current) => {
        const latest = current[riderId] ?? EMPTY_RIDER_METRIC;
        const event: RiderMetricEvent = {
          id: `RO-${now}-${Math.random().toString(36).slice(2, 8)}`,
          orderId,
          kind,
          createdAt: now,
          ...(reason ? { reason } : {}),
        };
        const review: RiderAccountReview | null = autoPause
          ? {
              id: `AR-${now}-${Math.random().toString(36).slice(2, 8)}`,
              kind: "auto_pause_rejections",
              createdAt: now,
              note: `Pausa automática por ${AUTO_PAUSE_REJECTION_LIMIT} rechazos seguidos (último: ${orderId}). Pausa de ${AUTO_PAUSE_MINUTES} min.`,
            }
          : null;
        return {
          ...current,
          [riderId]: {
            ...latest,
            accepted: latest.accepted + (kind === "accepted" ? 1 : 0),
            rejected: latest.rejected + (kind === "rejected" ? 1 : 0),
            penaltyPoints:
              latest.penaltyPoints + (kind === "penalty" ? RIDER_PENALTY_POINTS : 0),
            consecutiveRejections: autoPause ? 0 : streak,
            events: [event, ...latest.events].slice(0, MAX_METRIC_EVENTS),
            accountReviews: review
              ? [review, ...latest.accountReviews].slice(0, MAX_ACCOUNT_REVIEWS)
              : latest.accountReviews,
          },
        };
      });
      if (autoPause) {
        commit((current) => ({
          ...current,
          pausedUntil: now + AUTO_PAUSE_MINUTES * 60_000,
          pauseReason: AUTO_PAUSE_REASON,
        }));
      }
      return { saved, autoPaused: autoPause };
    },
    [commit, commitMetrics],
  );

  /** Pickup also breaks the rejection streak. */
  const resetRejectionStreak = useCallback(
    (riderId: string) => {
      if ((metricsRef.current[riderId]?.consecutiveRejections ?? 0) === 0) return;
      commitMetrics((current) => ({
        ...current,
        [riderId]: { ...(current[riderId] ?? EMPTY_RIDER_METRIC), consecutiveRejections: 0 },
      }));
    },
    [commitMetrics],
  );

  /** Demo only: forces a group (null goes back to the calculated one). */
  const setRiderGroupOverride = useCallback(
    (riderId: string, group: RiderGroup | null) => {
      if (!previewModeRef.current || !riderId.trim()) return false;
      return commitMetrics((current) => ({
        ...current,
        [riderId]: { ...(current[riderId] ?? EMPTY_RIDER_METRIC), groupOverride: group },
      }));
    },
    [commitMetrics],
  );

  const getRiderGroupSummary = useCallback(
    (riderId: string, now: number) => {
      const current = stateRef.current;
      return buildRiderGroupSummary(
        metricsRef.current[riderId] ?? EMPTY_RIDER_METRIC,
        current.bookings,
        current.shiftSessions,
        current.isOnline ? current.connectedSince : null,
        now,
      );
    },
    [],
  );

  const getShiftStatus = useCallback(
    (now: number) => {
      const current = stateRef.current;
      const demo = previewModeRef.current;
      return evaluateShiftStart(
        bookingsToSchedule(current.bookings),
        demo && current.highDemand,
        now + (demo ? current.simulatedClockOffsetMs : 0),
      );
    },
    [],
  );

  const startShift = useCallback((source?: ShiftStartSource, riderId?: string) => {
    if (stateRef.current.isOnline) return true;
    const status = getShiftStatus(Date.now());
    const allowed =
      source === "scheduled"
        ? status.canStartScheduledShift
        : source === "high_demand"
          ? status.canStartHighDemand
          : status.canStart;
    if (!allowed) return false;
    if (previewModeRef.current) demoSeenAt(true);
    // Starting from the booked shift ties this connection to it (history).
    const coversBooking =
      source !== "high_demand" &&
      status.canStartScheduledShift &&
      status.window?.shift.bookingId !== undefined;
    commit((current) => ({
      ...current,
      isOnline: true,
      connectedSince: Date.now(),
      connectedRiderId: riderId,
      demoShift: previewModeRef.current,
      queuedPause: undefined,
      pausedUntil: null,
      pauseReason: null,
      activeBooking:
        coversBooking && status.window?.shift.bookingId
          ? {
              bookingId: status.window.shift.bookingId,
              occurrenceStartsAt: status.window.startsAt,
            }
          : null,
    }));
    return true;
  }, [commit, getShiftStatus]);

  const endShift = useCallback((endedAt?: number) => {
    if (stateRef.current.isOnline) commit((latest) => closeShift(latest, endedAt));
  }, [commit]);

  // 8 hours at most, on any screen. A shift of the demo leaves a sign of life while the demo is
  // open, and one left behind by a closed session (or found by a real one) ends at the last sign.
  const { isOnline, demoShift } = state;
  useEffect(() => {
    if (!isAuthenticated || !isOnline) return;
    const seen = demoSeenAt();
    if (demoShift && (!previewMode || Date.now() - seen > DEMO_SILENCE_MS)) return endShift(seen);
    const beat = () => {
      const { connectedSince } = stateRef.current;
      if (connectedSince !== null && Date.now() - connectedSince >= MAX_SHIFT_MS) endShift();
      else if (demoShift) demoSeenAt(true);
    };
    beat();
    const timer = window.setInterval(beat, SHIFT_BEAT_MS);
    return () => window.clearInterval(timer);
  }, [demoShift, endShift, isAuthenticated, isOnline, previewMode]);

  const pauseShift = useCallback(
    (choice: PauseChoice, orderIds: string[] = []) => {
      const state = stateRef.current;
      if (!state.isOnline) return false;
      const now = Date.now();
      const offset = previewModeRef.current ? state.simulatedClockOffsetMs : 0;
      const deadline = (activeShiftEnd(state, offset) ?? 0) - offset;
      if (deadline <= now) return false;
      const until = choice === "end" ? deadline : Math.min(deadline, now + choice * 60_000);
      return commit(current => ({
        ...current,
        queuedPause: orderIds.length ? { choice, orderIds } : undefined,
        pausedUntil: orderIds.length ? null : until,
        pauseReason: null,
      }));
    },
    [commit],
  );

  const resumeShift = useCallback(() => {
    if (stateRef.current.pausedUntil === null && !stateRef.current.queuedPause) return;
    commit((current) => ({ ...current, queuedPause: undefined, pausedUntil: null, pauseReason: null }));
  }, [commit]);

  // A pause ends by itself: clear it when its time is up.
  useEffect(() => {
    if (state.pausedUntil === null) return;
    const remaining = state.pausedUntil - Date.now();
    const clear = () => {
      const current = stateRef.current;
      if (current.pausedUntil !== null && current.pausedUntil <= Date.now()) {
        commit((latest) => ({ ...latest, pausedUntil: null, pauseReason: null }));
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
    const next = getShiftWindow(bookingsToSchedule(stateRef.current.bookings), now);
    if (!next) return false;
    // One second into the shift; the saved schedule is left untouched.
    const offset = Math.max(0, next.startsAt - now + 1000);
    return commit((current) => ({ ...current, simulatedClockOffsetMs: offset }));
  }, [commit]);

  const simulateShiftEnd = useCallback(() => {
    if (!previewModeRef.current) return false;
    const { connectedSince, simulatedClockOffsetMs } = stateRef.current;
    const endsAt = activeShiftEnd(stateRef.current, simulatedClockOffsetMs);
    if (endsAt === null || connectedSince === null) return false;
    // Shift clock to 5 min (minus 2 s) before the end; the schedule is left untouched.
    const jump = Math.max(0, endsAt - SHIFT_LAST_CALL_MS + 2000 - Date.now() - simulatedClockOffsetMs);
    return commit((latest) => ({
      ...latest,
      simulatedClockOffsetMs: simulatedClockOffsetMs + jump,
      // On shift that much longer too, or the 8 h limit would move with the clock.
      connectedSince: connectedSince - jump,
    }));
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
      queuedPause: undefined,
      connectedRiderId: undefined,
      demoShift: undefined,
      bookings: DEFAULT_STATE.bookings,
      takenByOthers: DEFAULT_STATE.takenByOthers,
      capacityOverrides: DEFAULT_STATE.capacityOverrides,
      shiftSessions: DEFAULT_STATE.shiftSessions,
      activeBooking: DEFAULT_STATE.activeBooking,
      pausedUntil: DEFAULT_STATE.pausedUntil,
      pauseReason: DEFAULT_STATE.pauseReason,
      simulatedClockOffsetMs: DEFAULT_STATE.simulatedClockOffsetMs,
      highDemand: DEFAULT_STATE.highDemand,
    }));
    // Rejection streaks and demo groups also start over; history is kept.
    commitMetrics((current) =>
      Object.fromEntries(
        Object.entries(current).map(([riderId, metric]) => [
          riderId,
          { ...metric, consecutiveRejections: 0, groupOverride: null },
        ]),
      ),
    );
  }, [commit, commitMetrics]);

  const bookSlot = useCallback(
    (slotId: string): ShiftActionResult => {
      const current = stateRef.current;
      const slot = buildShiftSlots(
        current.bookings,
        current.takenByOthers,
        current.capacityOverrides,
      ).find((item) => item.id === slotId);
      if (!slot) return { ok: false, message: "shift.messages.unavailable" };
      if (slot.bookingId) return { ok: false, message: "shift.messages.alreadyBooked" };
      if (slot.availableSlots <= 0) return { ok: false, message: "ui.riderView.full" };
      if (hasBandBooking(current.bookings, slot.dayOfWeek, slot.band)) {
        return {
          ok: false,
          message: "shift.messages.alreadyBooked",
        };
      }
      const booking: ShiftBooking = {
        id: `SB-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        slotId: slot.id,
        dayOfWeek: slot.dayOfWeek,
        band: slot.band,
        zone: slot.zone,
        bookedAt: Date.now(),
        offeredForSwap: false,
      };
      const saved = commit((latest) => ({
        ...latest,
        bookings: [...latest.bookings, booking],
        // A new booking invalidates a demo time jump made for another shift.
        simulatedClockOffsetMs: latest.isOnline ? latest.simulatedClockOffsetMs : 0,
      }));
      return saved ? { ok: true } : { ok: false, message: "shift.messages.notSaved" };
    },
    [commit],
  );

  const setSwapOffer = useCallback(
    (bookingId: string, offered: boolean): ShiftActionResult => {
      const current = stateRef.current;
      const booking = current.bookings.find((item) => item.id === bookingId);
      if (!booking) return { ok: false, message: "shift.messages.unavailable" };
      if (offered && current.isOnline && current.activeBooking?.bookingId === bookingId) {
        return {
          ok: false,
          message: "shift.messages.inUse",
        };
      }
      if (booking.offeredForSwap === offered) return { ok: true };
      commit((latest) => ({
        ...latest,
        bookings: latest.bookings.map((item) =>
          item.id === bookingId ? { ...item, offeredForSwap: offered } : item,
        ),
      }));
      return { ok: true };
    },
    [commit],
  );

  const offerSwap = useCallback(
    (bookingId: string) => setSwapOffer(bookingId, true),
    [setSwapOffer],
  );

  const cancelSwap = useCallback(
    (bookingId: string) => setSwapOffer(bookingId, false),
    [setSwapOffer],
  );

  const simulateSwapTaken = useCallback(
    (bookingId: string): ShiftActionResult => {
      if (!previewModeRef.current) {
        return { ok: false, message: "shift.messages.unavailable" };
      }
      const current = stateRef.current;
      const booking = current.bookings.find((item) => item.id === bookingId);
      if (!booking?.offeredForSwap) {
        return { ok: false, message: "shift.messages.unavailable" };
      }
      if (current.activeBooking?.bookingId === bookingId) {
        return { ok: false, message: "shift.messages.inUse" };
      }
      // The shift moves to another rider: the slot stays covered, this rider
      // is released without penalty and it leaves their history.
      commit((latest) => ({
        ...latest,
        bookings: latest.bookings.filter((item) => item.id !== bookingId),
        takenByOthers: {
          ...latest.takenByOthers,
          [booking.slotId]: (latest.takenByOthers[booking.slotId] ?? 0) + 1,
        },
        simulatedClockOffsetMs: latest.isOnline ? latest.simulatedClockOffsetMs : 0,
      }));
      return { ok: true };
    },
    [commit],
  );

  const getWeeklyHistory = useCallback(
    (now: number) => {
      const current = stateRef.current;
      return buildWeeklyHistory(
        current.bookings,
        current.shiftSessions,
        current.isOnline ? current.connectedSince : null,
        now,
      );
    },
    [],
  );

  const adjustSlotsCapacity = useCallback(
    (slotIds: string[], delta: number): ShiftActionResult => {
      if (!Number.isInteger(delta) || delta === 0) {
        return { ok: false, message: "shift.messages.notSaved" };
      }
      const current = stateRef.current;
      const grid = buildShiftSlotGrid(
        current.bookings,
        current.takenByOthers,
        current.capacityOverrides,
      );
      const targets = grid.filter((slot) => slotIds.includes(slot.id));
      if (targets.length === 0) {
        return { ok: false, message: "shift.messages.unavailable" };
      }
      const overrides = { ...current.capacityOverrides };
      let changed = 0;
      let limited = false;
      for (const slot of targets) {
        // Never below the slots already reserved, so no booked rider is dropped.
        const wanted = slot.totalSlots + delta;
        const total = Math.min(MAX_SLOT_CAPACITY, Math.max(slot.reservedSlots, wanted));
        if (total !== wanted) limited = true;
        if (total === slot.totalSlots) continue;
        changed += 1;
        if (total === slot.baseSlots) delete overrides[slot.id];
        else overrides[slot.id] = total;
      }
      if (changed === 0) {
        return {
          ok: false,
          message:
            delta < 0
              ? "shift.messages.belowBooked"
              : "shift.messages.atMaximum",
        };
      }
      const saved = commit((latest) => ({ ...latest, capacityOverrides: overrides }));
      if (!saved) return { ok: false, message: "shift.messages.notSaved" };
      return limited
        ? {
            ok: true,
            message: "shift.messages.partial",
          }
        : { ok: true };
    },
    [commit],
  );

  const adjustSlotCapacity = useCallback(
    (slotId: string, delta: number) => adjustSlotsCapacity([slotId], delta),
    [adjustSlotsCapacity],
  );

  const resetSlotCapacities = useCallback(() => {
    if (Object.keys(stateRef.current.capacityOverrides).length === 0) return;
    // Going back to base never drops a booked rider: where reservations exceed
    // the base (e.g. a slot the Owner had opened), the reserved count is kept.
    commit((latest) => {
      const grid = buildShiftSlotGrid(latest.bookings, latest.takenByOthers, {});
      const overrides: Record<string, number> = {};
      for (const slot of grid) {
        if (slot.reservedSlots > slot.baseSlots) overrides[slot.id] = slot.reservedSlots;
      }
      return { ...latest, capacityOverrides: overrides };
    });
  }, [commit]);

  const activeShiftEndsAt = activeShiftEnd(state, previewMode ? state.simulatedClockOffsetMs : 0);
  const weeklySchedule = useMemo(
    () => bookingsToSchedule(state.bookings),
    [state.bookings],
  );
  const shiftSlotGrid = useMemo(
    () =>
      buildShiftSlotGrid(state.bookings, state.takenByOthers, state.capacityOverrides),
    [state.bookings, state.takenByOthers, state.capacityOverrides],
  );
  const shiftSlots = useMemo(
    () => shiftSlotGrid.filter((slot) => slot.totalSlots > 0 || slot.bookingId !== null),
    [shiftSlotGrid],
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

  const submitRiderDocuments = useCallback(
    (
      riderId: string,
      vehicle: RiderVehicle,
      documents: Omit<RiderDocumentMeta, "attachedAt">[],
    ) => {
      const motorized = vehicle !== "bike";
      const kinds = new Set(documents.map((document) => document.kind));
      if (!riderId.trim() || (motorized && (!kinds.has("license") || !kinds.has("insurance")))) {
        setStorageError("Faltan la licencia o el seguro del vehículo.");
        return false;
      }
      const now = Date.now();
      return commit((current) => ({
        ...current,
        riderDocuments: {
          ...current.riderDocuments,
          [riderId]: {
            vehicle,
            status: motorized ? "pending_review" : "not_required",
            documents: motorized
              ? documents.map((document) => ({
                  ...document,
                  fileName: document.fileName.slice(0, 200),
                  attachedAt: now,
                }))
              : [],
            submittedAt: now,
            verifiedAt: null,
            verifiedBy: null,
          },
        },
      }));
    },
    [commit],
  );

  const verifyRiderDocuments = useCallback(
    (riderId: string, reviewer: string) => {
      const record = stateRef.current.riderDocuments[riderId];
      if (!record || record.status !== "pending_review") return false;
      return commit((current) => ({
        ...current,
        riderDocuments: {
          ...current.riderDocuments,
          [riderId]: {
            ...record,
            status: "verified",
            verifiedAt: Date.now(),
            verifiedBy: reviewer.slice(0, 80),
          },
        },
      }));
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

  // --- Shared rider GPS (Fase 5, bloque 2) --------------------------------
  const [sharedLocationTarget, setSharedLocationTargetState] =
    useState<SharedLocationTarget | null>(null);
  const [sharedRiderLocations, setSharedRiderLocations] = useState<SharedRiderLocation[]>([]);
  const [serverClockOffsetMs, setServerClockOffsetMs] = useState(0);
  const [locationSharing, setLocationSharing] = useState<LocationSharingState>("off");

  const setSharedLocationTarget = useCallback((target: SharedLocationTarget | null) => {
    setSharedLocationTargetState((current) =>
      current?.riderId === target?.riderId && current?.orderId === target?.orderId
        ? current
        : target,
    );
  }, []);

  const sharingRiderId = sharedLocationTarget?.riderId ?? null;
  const sharingOrderId = sharedLocationTarget?.orderId ?? null;
  const riderOnShift = state.isOnline;

  // Sends the device's real GPS while the rider is on shift.
  useEffect(() => {
    const token = readCloudSyncToken();
    // Bloque 7A: outside demo mode the Pi session authenticates when there is no sync token.
    const authHeaders: Record<string, string> | null = token
      ? { [SYNC_TOKEN_HEADER]: token }
      : !previewMode
        ? sessionAuthHeaders()
        : null;
    if (!authHeaders || !riderOnShift || !sharingRiderId) {
      setLocationSharing("off");
      return;
    }
    if (!window.isSecureContext || !navigator.geolocation) {
      // Browsers only give GPS on https (or localhost).
      setLocationSharing("no_gps");
      return;
    }
    setLocationSharing("waiting");
    let lastSentAt = 0;
    let sending = false;
    let stopped = false;

    const send = async (position: GeolocationPosition) => {
      const now = Date.now();
      if (sending || now - lastSentAt < LOCATION_SEND_MIN_GAP_MS) return;
      sending = true;
      lastSentAt = now;
      const { latitude, longitude, accuracy, heading, speed } = position.coords;
      try {
        const response = await fetch("/api/rider-location", {
          method: "POST",
          headers: { "content-type": "application/json", ...authHeaders },
          credentials: "include",
          body: JSON.stringify({
            riderId: sharingRiderId,
            orderId: sharingOrderId,
            latitude,
            longitude,
            accuracyM: accuracy,
            headingDeg: heading ?? undefined,
            // GPS speed comes in m/s.
            speedKmh: speed === null ? undefined : speed * 3.6,
          }),
          cache: "no-store",
          signal: AbortSignal.timeout(LOCATION_REQUEST_TIMEOUT_MS),
        });
        const answer = response.ok
          ? ((await response.json().catch(() => null)) as { ignored?: string } | null)
          : null;
        if (stopped) return;
        if (answer?.ignored === "device_is_source") {
          // Bloque 2a: the phone app is the source; this browser goes quiet
          // (GPS off) and asks again in a minute, in case the phone stopped.
          setLocationSharing("device");
          stopWatch();
          retryTimer = window.setTimeout(startWatch, DEVICE_SOURCE_RETRY_MS);
          return;
        }
        setLocationSharing(response.ok ? "sharing" : "offline");
      } catch {
        if (!stopped) setLocationSharing("offline");
      } finally {
        sending = false;
      }
    };

    let watchId: number | null = null;
    let retryTimer: number | null = null;
    function stopWatch() {
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      watchId = null;
    }
    function startWatch() {
      retryTimer = null;
      if (stopped || watchId !== null) return;
      try {
        watchId = navigator.geolocation.watchPosition(
          (position) => void send(position),
          () => {
            if (!stopped) setLocationSharing("no_gps");
          },
          { enableHighAccuracy: true, maximumAge: 5_000, timeout: 15_000 },
        );
      } catch {
        setLocationSharing("no_gps");
      }
    }
    startWatch();
    return () => {
      stopped = true;
      stopWatch();
      if (retryTimer !== null) window.clearTimeout(retryTimer);
    };
  }, [previewMode, riderOnShift, sharingOrderId, sharingRiderId]);

  // Reads the positions shared by every rider, for the maps.
  useEffect(() => {
    const token = readCloudSyncToken();
    const authHeaders: Record<string, string> | null = token
      ? { [SYNC_TOKEN_HEADER]: token }
      : !previewMode
        ? sessionAuthHeaders()
        : null;
    if (!authHeaders) {
      setSharedRiderLocations([]);
      return;
    }
    let stopped = false;
    const read = async () => {
      try {
        const response = await fetch("/api/rider-location", {
          headers: authHeaders,
          credentials: "include",
          cache: "no-store",
          signal: AbortSignal.timeout(LOCATION_REQUEST_TIMEOUT_MS),
        });
        if (!response.ok || stopped) return;
        // Bloque 1: ages are measured on the server clock, never this phone's.
        const dateHeader = response.headers.get("date");
        const locations = parseSharedLocations(await response.json());
        if (stopped) return;
        setSharedRiderLocations(locations);
        if (dateHeader) setServerClockOffsetMs(serverClockOffset(dateHeader, Date.now()));
      } catch {
        // Offline: keep the last known positions; the app keeps working.
      }
    };
    void read();
    const interval = window.setInterval(() => void read(), LOCATION_READ_INTERVAL_MS);
    return () => {
      stopped = true;
      window.clearInterval(interval);
    };
  }, [previewMode]);

  return (
    <RiderOperationsContext.Provider
      value={{
        ...state,
        storageError,
        demoMode: previewMode,
        riderMetrics,
        metricsStorageError,
        recordRiderMetric,
        resetRejectionStreak,
        setRiderGroupOverride,
        getRiderGroupSummary,
        getShiftStatus,
        startShift,
        endShift,
        activeShiftEndsAt,
        pauseShift,
        resumeShift,
        simulateShiftStart,
        simulateShiftEnd,
        setHighDemand,
        resetDemoShiftState,
        weeklySchedule,
        shiftSlots,
        shiftSlotGrid,
        adjustSlotCapacity,
        adjustSlotsCapacity,
        resetSlotCapacities,
        bookSlot,
        offerSwap,
        cancelSwap,
        simulateSwapTaken,
        getWeeklyHistory,
        reportIncident,
        reportMerchantIncident,
        updateRiderProfile,
        signIndependentAgreement,
        submitRiderDocuments,
        verifyRiderDocuments,
        updatePreferences,
        sharedRiderLocations,
        serverClockOffsetMs,
        locationSharing,
        setSharedLocationTarget,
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
