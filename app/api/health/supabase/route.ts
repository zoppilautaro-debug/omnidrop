import { NextResponse } from "next/server";
import {
  OMNIDROP_TABLES,
  getSupabaseAdminClient,
  getSupabaseEnvStatus,
  type OmnidropTable,
} from "@/lib/supabase/server";
import { SECRETS_TABLE, rejectWithoutSyncToken } from "@/app/api/orders/shared";

/**
 * GET /api/health/supabase — diagnostic only (Fase 5, bloque 1).
 * Reports whether the variables are set, whether Supabase answers and which
 * OmniDrop tables exist. It never returns keys or table rows.
 *
 * Bloque 2: protected with the same shared test key as /api/orders
 * (header x-omnidrop-sync-token). Without it: 401 and no details.
 * Bloque 6A: also checks every table added later (custody secrets, users,
 * shared state, quotes, ledger), so a deploy shows at a glance whether the
 * database is fully migrated (supabase/schema.sql).
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type TableState = "ok" | "missing" | "error";

interface TableReport {
  state: TableState;
  code?: string;
}

/** Tables added after the first schema (Bloques 2 to 6B). */
const LATER_TABLES = [
  SECRETS_TABLE,
  "omnidrop_users",
  "omnidrop_shared_state",
  "omnidrop_quotes",
  "omnidrop_ledger",
  "omnidrop_payments",
] as const;
type HealthTable = OmnidropTable | (typeof LATER_TABLES)[number];

// PostgREST "table not in schema cache" and Postgres "undefined_table".
const MISSING_TABLE_CODES = new Set(["PGRST205", "42P01"]);
const TIMEOUT_MS = 8000;

export async function GET(request: Request) {
  const rejected = rejectWithoutSyncToken(request);
  if (rejected) return rejected;
  const env = getSupabaseEnvStatus();
  const headers = { "Cache-Control": "no-store" };
  const client = getSupabaseAdminClient();

  if (!client) {
    return NextResponse.json(
      {
        ok: false,
        env,
        connected: false,
        tables: {},
        message: "Faltan variables de Supabase en el servidor. La demo local sigue funcionando.",
      },
      { status: 503, headers },
    );
  }

  const tableNames: readonly HealthTable[] = [...OMNIDROP_TABLES, ...LATER_TABLES];
  const entries = await Promise.all(
    tableNames.map(async (table): Promise<[HealthTable, TableReport]> => {
      try {
        // limit(0): no rows are read. Not a HEAD request: supabase-js reports a
        // missing table as success when a HEAD answer is 404 with no body.
        const { error, status } = await client
          .from(table)
          .select("*")
          .limit(0)
          .abortSignal(AbortSignal.timeout(TIMEOUT_MS));
        if (!error) return [table, { state: "ok" }];
        // status 0 = no HTTP answer (DNS, network or timeout).
        const code = error.code || (status === 0 ? "NETWORK" : `HTTP_${status}`);
        return [table, { state: code && MISSING_TABLE_CODES.has(code) ? "missing" : "error", code }];
      } catch {
        return [table, { state: "error", code: "NETWORK" }];
      }
    }),
  );

  const tables = Object.fromEntries(entries) as Record<HealthTable, TableReport>;
  const states = entries.map(([, report]) => report.state);
  // "missing" means Supabase answered (connection works) but schema.sql was not run yet.
  const connected = states.some((state) => state === "ok" || state === "missing");
  const allTablesReady = states.every((state) => state === "ok");

  return NextResponse.json(
    {
      ok: connected && allTablesReady,
      env,
      connected,
      allTablesReady,
      tables,
      message: !connected
        ? "No se pudo conectar con Supabase (revisar URL, clave o red)."
        : allTablesReady
          ? "Conexión correcta y tablas creadas."
          : "Conexión correcta. Faltan tablas: ejecutar supabase/schema.sql en el SQL Editor.",
    },
    { status: connected ? 200 : 502, headers },
  );
}
