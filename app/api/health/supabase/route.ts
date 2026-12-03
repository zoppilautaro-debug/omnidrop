import { NextResponse } from "next/server";
import {
  OMNIDROP_TABLES,
  getSupabaseAdminClient,
  getSupabaseEnvStatus,
  type OmnidropTable,
} from "@/lib/supabase/server";
import {
  SECRETS_TABLE,
  SYNC_TOKEN_HEADER,
  isMissingColumn,
  rejectWithoutSyncToken,
  resolveActor,
} from "@/app/api/orders/shared";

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
 * R6: open to a Pi session with role admin (the shared key works only on a
 * demo_local build), and also checks the columns and SQL functions added
 * after each table was created. The unique index of R3 cannot be seen
 * through the API: it is reported as "check by hand".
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
// PostgREST "function not found" and Postgres "undefined_function".
const MISSING_FUNCTION_CODES = new Set(["PGRST202", "42883"]);
const TIMEOUT_MS = 8000;

/** R6: columns added to a table after it was first created, with the block of their SQL. */
const LATER_COLUMNS: readonly { table: string; column: string; block: string }[] = [
  { table: "omnidrop_orders", column: "payload", block: "Bloque 2" },
  { table: "omnidrop_orders", column: "updated_by", block: "Bloque 3" },
  { table: "omnidrop_orders", column: "customer_uid", block: "Bloque 4B" },
  { table: "omnidrop_rider_locations", column: "updated_by", block: "Bloque 3" },
  { table: SECRETS_TABLE, column: "pickup_code_id", block: "Bloque 2" },
  { table: SECRETS_TABLE, column: "pickup_attempts", block: "Bloque 3" },
  { table: SECRETS_TABLE, column: "pickup_attempt_at", block: "Bloque 3" },
  { table: SECRETS_TABLE, column: "delivery_attempts", block: "Bloque 3" },
  { table: SECRETS_TABLE, column: "delivery_attempt_at", block: "Bloque 3" },
  { table: SECRETS_TABLE, column: "pickup_pin", block: "Bloque 6B" },
  { table: SECRETS_TABLE, column: "pickup_qr_token", block: "Bloque 6B" },
  { table: SECRETS_TABLE, column: "delivery_pin", block: "Bloque 6B" },
  { table: "omnidrop_quotes", column: "used_order_ids", block: "Bloque 4C" },
  { table: "omnidrop_users", column: "rider_device_id", block: "Bloque 7C" },
  { table: "omnidrop_users", column: "rider_device_linked_at", block: "Bloque 7C" },
  { table: "omnidrop_users", column: "rider_shift", block: "Bloque 7D" },
  { table: "omnidrop_users", column: "rider_device_seen_at", block: "Bloque 7D" },
  { table: "omnidrop_users", column: "session_valid_after", block: "R10" },
];

/** R6: SQL functions, called with ids that do not exist (they change nothing). */
const FUNCTIONS: readonly { name: string; args: Record<string, string>; block: string }[] = [
  { name: "omnidrop_custody_attempt", args: { p_order_id: "omnidrop-health-check", p_kind: "pickup" }, block: "Bloque 3" },
  {
    name: "omnidrop_quote_use",
    args: { p_quote_id: "omnidrop-health-check", p_order_id: "omnidrop-health-check", p_store_id: "omnidrop-health-check" },
    block: "R3",
  },
];

type Probe = { state: TableState; code?: string };

function failure(error: { code?: string } | null, status: number, missing: (code: string) => boolean): Probe {
  if (!error) return { state: "ok" };
  // status 0 = no HTTP answer (DNS, network or timeout).
  const code = error.code || (status === 0 ? "NETWORK" : `HTTP_${status}`);
  return { state: missing(code) ? "missing" : "error", code };
}

export async function GET(request: Request) {
  const env = getSupabaseEnvStatus();
  const headers = { "Cache-Control": "no-store" };
  const client = getSupabaseAdminClient();
  // R6: the shared key (demo_local only) or a Pi session with role admin.
  if (request.headers.has(SYNC_TOKEN_HEADER)) {
    const rejected = rejectWithoutSyncToken(request);
    if (rejected) return rejected;
  } else if (!client) {
    // Without Supabase no session can be checked: nothing else is told.
    return NextResponse.json({ ok: false, reason: "supabase_not_configured" }, { status: 503, headers });
  } else {
    const auth = await resolveActor(request, client);
    if ("response" in auth) return auth.response;
    if (auth.actor.kind !== "pi" || auth.actor.role !== "admin") {
      return NextResponse.json({ ok: false, reason: "role_forbidden" }, { status: 403, headers });
    }
  }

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

  // R6: later columns (only of tables that exist) and SQL functions.
  const present = (table: string) => (tables as Record<string, TableReport>)[table]?.state === "ok";
  const columnProbes = await Promise.all(
    LATER_COLUMNS.filter((item) => present(item.table)).map(async (item) => {
      try {
        const { error, status } = await client
          .from(item.table)
          .select(item.column)
          .limit(0)
          .abortSignal(AbortSignal.timeout(TIMEOUT_MS));
        return { ...item, ...failure(error, status, isMissingColumn) };
      } catch {
        return { ...item, state: "error" as const, code: "NETWORK" };
      }
    }),
  );
  const functionProbes = await Promise.all(
    FUNCTIONS.map(async (item) => {
      try {
        const { error, status } = await client.rpc(item.name, item.args).abortSignal(AbortSignal.timeout(TIMEOUT_MS));
        return { name: item.name, block: item.block, ...failure(error, status, (code) => MISSING_FUNCTION_CODES.has(code)) };
      } catch {
        return { name: item.name, block: item.block, state: "error" as const, code: "NETWORK" };
      }
    }),
  );
  const missingColumns = columnProbes.filter((item) => item.state === "missing");
  const missingFunctions = functionProbes.filter((item) => item.state === "missing");
  const failedChecks = [...columnProbes, ...functionProbes].filter((item) => item.state === "error");
  const allColumnsReady = allTablesReady && columnProbes.every((item) => item.state === "ok");
  const allFunctionsReady = functionProbes.every((item) => item.state === "ok");

  const missingTables = entries.filter(([, report]) => report.state === "missing").map(([table]) => table);
  const lines = [
    ...missingTables.map((table) => `Falta la tabla ${table}.`),
    ...missingColumns.map((item) => `Falta el SQL del ${item.block}: columna ${item.column} en ${item.table}.`),
    ...missingFunctions.map((item) => `Falta el SQL del ${item.block}: función ${item.name}.`),
    ...failedChecks.map((item) =>
      "column" in item
        ? `No se pudo revisar la columna ${item.column} de ${item.table} (${item.code}).`
        : `No se pudo revisar la función ${item.name} (${item.code}).`,
    ),
  ];
  const ready = connected && allTablesReady && allColumnsReady && allFunctionsReady;

  return NextResponse.json(
    {
      ok: ready,
      env,
      connected,
      allTablesReady,
      allColumnsReady,
      allFunctionsReady,
      tables,
      columns: columnProbes.map(({ table, column, block, state, code }) => ({ table, column, block, state, code })),
      functions: functionProbes,
      manualChecks: ["Índice único omnidrop_payments_live_quote_idx (R3): no se ve desde la API, revisarlo a mano."],
      missing: lines,
      message: !connected
        ? "No se pudo conectar con Supabase (revisar URL, clave o red)."
        : ready
          ? "Conexión correcta: tablas, columnas y funciones al día."
          : "Conexión correcta, pero falta SQL: ejecutar supabase/schema.sql completo en el SQL Editor de Supabase.",
    },
    { status: connected ? 200 : 502, headers },
  );
}
