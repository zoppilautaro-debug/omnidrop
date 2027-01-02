"use client";

import type { HoursAction } from "@/lib/omnidrop/store-availability";
import { useEffect, useRef } from "react";
import { usePiAuth } from "@/contexts/pi-auth-context";
import { SYNC_TOKEN_HEADER, readCloudSyncToken } from "@/contexts/rider-operations-context";
import { sessionAuthHeaders } from "@/lib/omnidrop/session-client";
import { sharedStateDelay } from "@/lib/omnidrop/sync-rules";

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
 * - Pulls every 8 s; pushes ~0.6 s after a local change, and then pulls at once
 *   what the server adds to it (the history of the commission).
 * - Any failure (network, database, no session yet, no access) only spaces
 *   the next tries, up to one minute, and a good answer goes back to 8 s: the
 *   local copy works meanwhile. Coming back online tries at once.
 */

export type SharedStateKey = "platform_config" | "merchant_operations";
export type SharedSections = Record<string, unknown>;

const PATH = "/api/shared-state";
const PUSH_DELAY_MS = 600;
const REQUEST_TIMEOUT_MS = 8_000;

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

// Opening actions are atomic on the server, own stores and the photos are saved through /api/stores, and
// the server writes the history of the commission. Never push stale snapshots or client scores.
const serverSections = new Set(["storePauses", "storeClosures", "storeSchedules", "storeOpeningStates", "storeOpeningMetrics", "ownStores", "photos", "commissionHistory"]);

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
  return Object.fromEntries(Object.entries(entry.value).filter(([name]) => serverSections.has(name)));
}

/** The database gives the fields of an object back in its own order: two versions are compared by content. */
const canonical = (value: unknown) =>
  JSON.stringify(value, (_name, item: unknown) =>
    isRecord(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => (a < b ? -1 : 1))) : item);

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
  const { previewMode, user } = usePiAuth();
  // Before the sign-in the server refuses: as soon as there is an account it asks at once.
  const uid = user?.uid;

  useEffect(() => {
    if (!ready) return;
    const token = readCloudSyncToken();
    // The cookie of an earlier Pi session outlives it: without this, a change made in the
    // demo would be saved in the pilot with that person's role.
    if (previewMode && !token) return;
    let stopped = false;
    let busy = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let failures = 0;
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
      let answered = false;
      let saved = false;
      try {
        const response = await call("GET");
        const data = (await response.json().catch(() => null)) as { state?: Record<string, unknown> } | null;
        if (!response.ok || !data?.state || stopped) return;
        const remote = readEntry(data.state[key]);
        const local = sectionsRef.current;
        const localJson = new Map(Object.entries(local).map(([name, value]) => [name, canonical(value)]));
        const updates: SharedSections = {};
        const pending: SharedSections = {};

        if (agreed === null) {
          // First pull: the server copy wins where it has a section; the rest seeds it.
          agreed = new Map();
          for (const [name, json] of localJson) {
            if (remote && name in remote.value) {
              const remoteJson = canonical(remote.value[name]);
              agreed.set(name, remoteJson);
              if (remoteJson !== json) updates[name] = remote.value[name];
            } else if (!serverSections.has(name)) {
              pending[name] = local[name];
            }
          }
        } else {
          for (const [name, json] of localJson) {
            const base = agreed.get(name);
            const changedHere = json !== base;
            const remoteHas = remote !== null && name in remote.value;
            const remoteJson = remoteHas ? canonical(remote?.value[name]) : undefined;
            const changedThere = remoteHas && remoteJson !== base;
            if (changedHere && !serverSections.has(name)) pending[name] = local[name];
            else if (changedThere && remoteJson !== undefined) {
              updates[name] = remote?.value[name];
              agreed.set(name, remoteJson);
            }
          }
        }

        if (Object.keys(updates).length > 0) applyRef.current(updates);
        if (Object.keys(pending).length > 0) {
          const pushed = await call("PATCH", { key, sections: pending });
          saved = pushed.ok;
          if (pushed.status >= 500 || pushed.status === 401 || pushed.status === 429) return; // resent on the next round
          if (pushed.ok || pushed.status === 403 || pushed.status === 422 || pushed.status === 413) {
            // Sent, or refused for this caller: stop resending the same version.
            for (const name of Object.keys(pending)) agreed.set(name, canonical(pending[name]));
          }
        }
        answered = true;
      } catch {
        // Network trouble: try again on the next round.
      } finally {
        busy = false;
        failures = answered ? 0 : failures + 1;
        schedule(saved ? PUSH_DELAY_MS : sharedStateDelay(failures));
      }
    }

    kick.current = () => schedule(PUSH_DELAY_MS);
    const onOnline = () => schedule(PUSH_DELAY_MS);
    window.addEventListener("online", onOnline);
    void round();
    return () => {
      stopped = true;
      window.removeEventListener("online", onOnline);
      kick.current = null;
      if (timer) clearTimeout(timer);
    };
  }, [key, ready, previewMode, uid]);

  // Push soon after a local change of a shared section.
  useEffect(() => {
    kick.current?.();
  }, [signature]);
}
