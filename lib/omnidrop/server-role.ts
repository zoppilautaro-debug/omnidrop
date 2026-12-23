"use client";

import { useEffect, useState } from "react";
import { sessionAuthHeaders } from "@/lib/omnidrop/session-client";

/**
 * Bloque 6C: the signed-in user's role as the server has it (omnidrop_users,
 * read fresh through GET /api/session with the session cookie or its Bearer
 * copy). It only decides what the app shows: every action still goes through
 * the API, which checks the role again on each request.
 */
export type ServerRoleState =
  | { status: "checking" }
  | { status: "ready"; role: string; actorId: string | null }
  | { status: "none" };

/** The role the server has right now, or null if it did not say (no network, no session). */
export async function readServerRole(): Promise<{ role: string; actorId: string | null } | null> {
  try {
    const response = await fetch("/api/session", {
      headers: sessionAuthHeaders(),
      credentials: "same-origin",
      cache: "no-store",
    });
    const data = (await response.json().catch(() => null)) as {
      user?: { role?: unknown; actorId?: unknown };
    } | null;
    const role = data?.user?.role;
    const actorId = data?.user?.actorId;
    if (!response.ok || typeof role !== "string") return null;
    return { role, actorId: typeof actorId === "string" && actorId ? actorId : null };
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
    void readServerRole().then((found) => {
      if (!cancelled) setState(found ? { status: "ready", ...found } : { status: "none" });
    });
    return () => {
      cancelled = true;
    };
  }, [enabled]);
  return state;
}
