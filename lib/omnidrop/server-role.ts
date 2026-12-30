"use client";

import { useEffect, useState } from "react";
import { sessionAuthHeaders } from "@/lib/omnidrop/session-client";

/**
 * Bloque 6C: the signed-in user's role as the server has it (omnidrop_users,
 * read fresh through GET /api/session with the session cookie or its Bearer
 * copy). It only decides what the app shows: every action still goes through
 * the API, which checks the role again on each request.
 */
export interface ServerRole {
  role: string;
  actorId: string | null;
  /** The own store it signed up and can open, also before its approval gives it a role. */
  storeId: string | null;
}

export type ServerRoleState =
  | { status: "checking" }
  | ({ status: "ready" } & ServerRole)
  | { status: "none" };

/** The role the server has right now, or null if it did not say (no network, no session). */
export async function readServerRole(): Promise<ServerRole | null> {
  try {
    const response = await fetch("/api/session", {
      headers: sessionAuthHeaders(),
      credentials: "same-origin",
      cache: "no-store",
    });
    const data = (await response.json().catch(() => null)) as {
      user?: { role?: unknown; actorId?: unknown; storeId?: unknown };
    } | null;
    const role = data?.user?.role;
    if (!response.ok || typeof role !== "string") return null;
    const id = (value: unknown) => (typeof value === "string" && value ? value : null);
    return { role, actorId: id(data?.user?.actorId), storeId: id(data?.user?.storeId) };
  } catch {
    return null;
  }
}

export function useServerRole(enabled: boolean): ServerRoleState {
  const [state, setState] = useState<ServerRoleState>(() =>
    enabled ? { status: "checking" } : { status: "none" },
  );
  useEffect(() => {
    if (!enabled) {
      setState({ status: "none" });
      return;
    }
    let cancelled = false;
    setState({ status: "checking" });
    // One lost answer is not "no role": it asks again before giving up.
    async function check() {
      for (const wait of [1_000, 3_000, 0]) {
        const found = await readServerRole();
        if (cancelled) return;
        if (found) return setState({ status: "ready", ...found });
        if (wait) await new Promise((done) => window.setTimeout(done, wait));
      }
      if (!cancelled) setState({ status: "none" });
    }
    void check();
    return () => {
      cancelled = true;
    };
  }, [enabled]);
  return state;
}
