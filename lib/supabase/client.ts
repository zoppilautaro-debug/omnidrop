import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Supabase client for the browser (Fase 5, bloque 1).
 *
 * Uses only the public values (NEXT_PUBLIC_*). The privileged key lives in
 * lib/supabase/server.ts and is never read here.
 *
 * Safe fallback: if a variable is missing, getSupabaseBrowserClient() returns
 * null and the app keeps working in local demo mode. Nothing in the demo
 * imports this file yet.
 */

// Literal process.env.NEXT_PUBLIC_* reads so Next.js can inline them.
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const isSupabaseBrowserConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

let browserClient: SupabaseClient | null | undefined;

/** Shared browser client, or null when Supabase is not configured. */
export function getSupabaseBrowserClient(): SupabaseClient | null {
  if (browserClient !== undefined) return browserClient;
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    browserClient = null;
    return browserClient;
  }
  try {
    browserClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      // No Supabase Auth yet: identity comes from Pi. Do not keep sessions.
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  } catch {
    // Malformed URL or key: stay in demo mode instead of breaking the page.
    browserClient = null;
  }
  return browserClient;
}
