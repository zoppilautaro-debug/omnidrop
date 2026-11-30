import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Privileged Supabase client for Route Handlers (Fase 5, bloque 1).
 *
 * SUPABASE_SERVICE_ROLE_KEY bypasses RLS. It has no NEXT_PUBLIC_ prefix, so
 * Next.js never sends it to the browser. Import this file only from server
 * code (app/api/** route handlers); never from a "use client" component.
 */

/** Tables created by supabase/schema.sql. */
export const OMNIDROP_TABLES = [
  "omnidrop_orders",
  "omnidrop_rider_locations",
  "omnidrop_support_tickets",
  "omnidrop_merchant_applications",
  "omnidrop_rider_registrations",
] as const;

export type OmnidropTable = (typeof OMNIDROP_TABLES)[number];

/** Which variables are present (true/false only, never the values). */
export function getSupabaseEnvStatus() {
  return {
    url: Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL),
    anonKey: Boolean(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
    serviceRoleKey: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
  };
}

/** New admin client per call (no shared session), or null if not configured. */
export function getSupabaseAdminClient(): SupabaseClient | null {
  if (typeof window !== "undefined") {
    throw new Error("lib/supabase/server.ts is server-only.");
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) return null;
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
