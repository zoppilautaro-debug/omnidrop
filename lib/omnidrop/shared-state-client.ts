"use client";

import type { HoursAction } from "@/lib/omnidrop/store-availability";
import { useEffect, useRef } from "react";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { SYNC_TOKEN_HEADER, readCloudSyncToken } from "@/contexts/rider-operations-context";
import { sessionAuthHeaders } from "@/lib/omnidrop/session-client";

/**
 * Client side of /api/shared-state (Bloque 4C), used by the platform config
 * and merchant operations contexts so PC and phone share the same rules.
 *
 * - On with the demo sync key (?sync=) or a verified Pi session (cookie, or
 *   its Bearer copy where the browser blocks the cookie, Bloque 6A-fix3);
 *   otherwise the context stays local (as before). The demo only uses the
 *   demo sync key: it never reads or writes with a Pi session.
 * - Works per top-level section: only sections changed on this device are
 *   sent; sections changed elsewhere are applied here. If both changed, this
 *   device's version is sent (last write wins per section).
 * - Pulls every 8 s; pushes ~0.6 s after a local change.
 * - A missing table or sync turned off on the server (503) or no access
 *   (401) stops it quietly: the local fallback keeps working.
 */

export type SharedStateKey = "platform_config" | "merchant_operations";
export type SharedSections = Record<string, unknown>;

const PATH = "/api/shared-state";
const POLL_MS = 8_000;
const PUSH_DELAY_MS = 600;
const REQUEST_TIMEOUT_MS = 8_000;
/** The Pi session opens in the background after login: try a few times. */
const SESSION_PROBE_TRIES = 8;
const SESSION_PROBE_MS = 15_000;

interface RemoteEntry {
  value: SharedSections;
  updatedAt: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readEntry(value: unknown): RemoteEntry | null {
  if (!isRecord(value) || !isRecord(value.value) || typeof value.updatedAt !== "string") return null;
  return { value: value.value, updatedAt: value.updatedAt };
}

// Opening actions are atomic on the server. Never push stale snapshots or client scores.
const hoursFields = new Set(["storePauses", "storeClosures", "storeSchedules", "storeOpeningStates", "storeOpeningMetrics"]);

export async function sendHoursAction(storeId: string, action: HoursAction, preview: boolean) {
  const token = readCloudSyncToken();
  if (preview && !token) return null;
  const response = await fetch(PATH, {
    method: "PATCH", credentials: "include",
    headers: { "content-type": "application/json", ...(token ? { [SYNC_TOKEN_HEADER]: token } : sessionAuthHeaders()) },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    body: JSON.stringify({ key: "merchant_operations", sections: { hoursAction: { ...action, storeId } } }),
  });
  if (!response.ok) throw new Error("hours_update_failed");
  const entry = readEntry((await response.json()).merchant_operations);
  if (!entry) throw new Error("hours_update_failed");
  return Object.fromEntries(Object.entries(entry.value).filter(([name]) => hoursFields.has(name)));
}

export function useSharedStateSync(
  key: SharedStateKey,
  ready: boolean,
  sections: SharedSections,
  applyRemote: (updates: SharedSections) => void,
): void {
  const sectionsRef = useRef(sections);
  sectionsRef.current = sections;
  const applyRef = useRef(applyRemote);
  applyRef.current = applyRemote;
  const kick = useRef<(() => void) | null>(null);
  const signature = JSON.stringify(sections);
  const { previewMode } = usePiAuth();

  useEffect(() => {
    if (!ready) return;
    const token = readCloudSyncToken();
    // The cookie of an earlier Pi session outlives it: without this, a change made in the
    // demo would be saved in the pilot with that person's role.
    if (previewMode && !token) return;
    let stopped = false;
    let busy = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let sessionTries = 0;
    /** Section → JSON this device last agreed on with the server; null before the first pull. */
    let agreed: Map<string, string> | null = null;

    const call = (method: "GET" | "PATCH", body?: unknown) =>
      fetch(PATH, {
        method,
        headers: {
          "content-type": "application/json",
          ...(token ? { [SYNC_TOKEN_HEADER]: token } : sessionAuthHeaders()),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: "include",
        cache: "no-store",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

    const schedule = (delay: number) => {
      if (stopped) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void round(), delay);
    };

    async function round() {
      if (stopped) return;
      if (busy) {
        schedule(PUSH_DELAY_MS);
        return;
      }
      busy = true;
      let next = POLL_MS;
      try {
        const response = await call("GET");
        if (response.status === 401) {
          // No sync key and no Pi session (yet): the session may still open.
          sessionTries += 1;
          if (token || sessionTries >= SESSION_PROBE_TRIES) stopped = true;
          next = SESSION_PROBE_MS;
          return;
        }
        if (response.status === 403 || response.status === 503) {
          stopped = true; // no access, table missing or sync off: stay local
          return;
        }
        const data = (await response.json().catch(() => null)) as { state?: Record<string, unknown> } | null;
        if (!response.ok || !data?.state) return;
        const remote = readEntry(data.state[key]);
        const local = sectionsRef.current;
        const localJson = new Map(Object.entries(local).map(([name, value]) => [name, JSON.stringify(value)]));
        const updates: SharedSections = {};
        const pending: SharedSections = {};

        if (agreed === null) {
          // First pull: the server copy wins where it has a section; the rest seeds it.
          agreed = new Map();
          for (const [name, json] of localJson) {
            if (remote && name in remote.value) {
              const remoteJson = JSON.stringify(remote.value[name]);
              agreed.set(name, remoteJson);
              if (remoteJson !== json) updates[name] = remote.value[name];
            } else if (!hoursFields.has(name)) {
              pending[name] = local[name];
            }
          }
        } else {
          for (const [name, json] of localJson) {
            const base = agreed.get(name);
            const changedHere = json !== base;
            const remoteHas = remote !== null && name in remote.value;
            const remoteJson = remoteHas ? JSON.stringify(remote?.value[name]) : undefined;
            const changedThere = remoteHas && remoteJson !== base;
            if (changedHere && !hoursFields.has(name)) pending[name] = local[name];
            else if (changedThere && remoteJson !== undefined) {
              updates[name] = remote?.value[name];
              agreed.set(name, remoteJson);
            }
          }
        }

        if (Object.keys(updates).length > 0) applyRef.current(updates);
        if (Object.keys(pending).length > 0) {
          const pushed = await call("PATCH", { key, sections: pending });
          if (pushed.ok || pushed.status === 403 || pushed.status === 422 || pushed.status === 413) {
            // Sent, or refused for this caller: stop resending the same version.
            for (const name of Object.keys(pending)) agreed.set(name, JSON.stringify(pending[name]));
          } else if (pushed.status === 503) {
            stopped = true;
          }
        }
      } catch {
        // Network trouble: try again on the next round.
      } finally {
        busy = false;
        schedule(next);
      }
    }

    kick.current = () => schedule(PUSH_DELAY_MS);
    void round();
    return () => {
      stopped = true;
      kick.current = null;
      if (timer) clearTimeout(timer);
    };
  }, [key, ready, previewMode]);

  // Push soon after a local change of a shared section.
  useEffect(() => {
    kick.current?.();
  }, [signature]);
}
