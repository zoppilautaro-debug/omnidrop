// In-memory stand-in for "@/lib/supabase/server" (verification only): the
// subset of the supabase-js query builder the OmniDrop API routes use.

// The standard hours of the pilot close the stores at night: every simulation
// starts at 13:00 of this same day in Mar del Plata (UTC-3), when all are open.
// Time still runs. performance.now() keeps the real clock.
const RealDate = globalThis.Date;
const realNow = RealDate.now();
const START = Math.floor((realNow - 3 * 3_600_000) / 86_400_000) * 86_400_000 + 16 * 3_600_000;
const clockShift = START - realNow;
globalThis.Date = class Date extends RealDate {
  constructor(...args) {
    if (args.length > 0) super(...args);
    else super(RealDate.now() + clockShift);
  }
  static now() {
    return RealDate.now() + clockShift;
  }
};

const PK = {
  omnidrop_users: "pi_uid",
  omnidrop_quotes: "id",
  omnidrop_payments: "payment_id",
  omnidrop_orders: "id",
  omnidrop_order_secrets: "order_id",
  omnidrop_ledger: "id",
  omnidrop_shared_state: "key",
  omnidrop_rider_locations: "rider_id",
  omnidrop_checkout_intents: "id",
};
/** Etapa 2B: the unique indexes and the checks of omnidrop_checkout_intents. */
function intentError(table, row) {
  const live = (item) => item.status === "open" || item.status === "claimed";
  if (live(row) !== (row.payload != null) || (row.status === "done" && !row.quote_id)) return { code: "23514" };
  const taken = table.some((other) => other.id !== row.id &&
    ((live(row) && live(other) && other.customer_uid === row.customer_uid) || (row.quote_id && other.quote_id === row.quote_id)));
  return taken ? { code: "23505" } : null;
}
export const db = Object.fromEntries(Object.keys(PK).map((table) => [table, []]));
let tick = 0;
// R3 test controls: inject temporary failures, simulate a missing SQL function, run code before an insert.
// R6: missingColumns ("table.column") and missingFunctions simulate SQL not run yet.
// latency: a function giving how many ticks each query takes, to cross two calls in every order.
export const controls = { fail: [], rpcMissing: false, beforeInsert: null, missingColumns: new Set(), missingFunctions: new Set(), latency: null };
// R10: real clock (the limits count rows by creation time).
const stamp = () => new Date(Date.now() + (tick++ % 1)).toISOString();
const clone = (value) => JSON.parse(JSON.stringify(value));
/** Supabase answers times as "+00:00" and compares them as times: here both spellings are one text. */
const plain = (value) => String(value).replace(/\+00:00$/, "Z");
/** A column, or a text inside a JSON column ("value->>actorId"). */
function read(row, column) {
  const [name, inner] = column.split("->>");
  return inner === undefined ? row[name] : row[name]?.[inner] ?? null;
}

function splitTop(text) {
  const parts = [];
  let depth = 0, start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === "(") depth += 1;
    else if (text[i] === ")") depth -= 1;
    else if (text[i] === "," && depth === 0) { parts.push(text.slice(start, i)); start = i + 1; }
  }
  parts.push(text.slice(start));
  return parts;
}
function term(text) {
  if (text.startsWith("and(")) {
    const inner = splitTop(text.slice(4, -1)).map(term);
    return (row) => inner.every((check) => check(row));
  }
  const [column, op, ...rest] = text.split(".");
  const value = plain(rest.join("."));
  if (op === "eq") return (row) => plain(row[column]) === value;
  if (op === "is") return (row) => (value === "null" ? row[column] == null : String(row[column]) === value);
  if (op === "gte") return (row) => plain(row[column]) >= value;
  if (op === "lt") return (row) => plain(row[column]) < value;
  if (op === "in") { const list = value.slice(1, -1).split(","); return (row) => list.includes(String(row[column])); }
  throw new Error("fake or: unsupported " + text);
}
function orFilter(expression) {
  const terms = splitTop(expression).map(term);
  return (row) => terms.some((check) => check(row));
}

class Query {
  constructor(table) {
    this.table = table;
    this.op = "select";
    this.filters = [];
    this.columns = "*";
    this.returning = false;
    this.mode = "many";
    this.from = 0;
    this.max = Infinity;
    this.sorts = [];
    this.payload = null;
    this.opts = {};
  }
  select(columns = "*") {
    if (this.op === "select") this.columns = columns;
    else {
      this.returning = true;
      this.columns = columns;
    }
    return this;
  }
  insert(payload) { this.op = "insert"; this.payload = payload; return this; }
  upsert(payload, opts = {}) { this.op = "upsert"; this.payload = payload; this.opts = opts; return this; }
  update(payload) { this.op = "update"; this.payload = payload; return this; }
  delete() { this.op = "delete"; return this; }
  eq(column, value) { this.filters.push((row) => read(row, column) === value); return this; }
  neq(column, value) { this.filters.push((row) => read(row, column) !== value); return this; }
  in(column, values) { this.filters.push((row) => values.includes(row[column])); return this; }
  contains(column, values) {
    this.filters.push((row) => Array.isArray(row[column]) && values.every((value) => row[column].includes(value)));
    return this;
  }
  is(column, value) { this.filters.push((row) => (value === null ? row[column] == null : row[column] === value)); return this; }
  gte(column, value) { this.filters.push((row) => plain(row[column]) >= plain(value)); return this; }
  lt(column, value) { this.filters.push((row) => plain(row[column]) < plain(value)); return this; }
  // Prefix pattern only ("text%"), as /api/admin/operator-requests uses it.
  like(column, pattern) {
    if (!/^[^%]*%$/.test(pattern)) throw new Error("fake like: unsupported " + pattern);
    this.filters.push((row) => String(row[column]).startsWith(pattern.slice(0, -1)));
    return this;
  }
  not(column, op, value) {
    if (op === "is" && value === null) this.filters.push((row) => row[column] != null);
    return this;
  }
  // R7: PostgREST or=(...) with eq, is.null, in.(...), gte, lt and nested and(...).
  or(expression) { this.filters.push(orFilter(expression)); return this; }
  order(column, { ascending = true } = {}) { this.sorts.push([column, ascending ? 1 : -1]); return this; }
  abortSignal() { return this; }
  limit(count) { this.max = count; return this; }
  range(from, to) { this.from = from; this.max = to - from + 1; return this; }
  maybeSingle() { this.mode = "maybe"; return this; }
  single() { this.mode = "single"; return this; }
  project(row) {
    if (!this.columns || this.columns === "*") return clone(row);
    const out = {};
    for (const column of this.columns.split(",").map((item) => item.trim())) out[column] = row[column] ?? null;
    return clone(out);
  }
  finish(rows, status = 200) {
    const data = rows.map((row) => this.project(row));
    if (this.mode === "maybe") {
      if (data.length > 1) return { data: null, error: { code: "PGRST116" }, status: 406 };
      return { data: data[0] ?? null, error: null, status };
    }
    if (this.mode === "single") {
      if (data.length !== 1) return { data: null, error: { code: "PGRST116" }, status: 406 };
      return { data: data[0], error: null, status };
    }
    return { data, error: null, status };
  }
  run() {
    const injected = controls.fail.findIndex((f) => f.table === this.table && (!f.op || f.op === this.op));
    if (injected >= 0) {
      controls.fail.splice(injected, 1);
      return { data: null, error: { code: "XX000" }, status: 503 };
    }
    const table = db[this.table];
    if (!table) return { data: null, error: { code: "42P01" }, status: 404 };
    if (this.op === "select" && this.columns && this.columns !== "*" &&
        this.columns.split(",").some((column) => controls.missingColumns.has(`${this.table}.${column.trim()}`))) {
      return { data: null, error: { code: "42703" }, status: 400 };
    }
    // R10: a write (insert, update, upsert) to a column not created yet.
    if (this.op !== "select" && (Array.isArray(this.payload) ? this.payload : [this.payload ?? {}]).some((item) =>
      Object.keys(item).some((column) => controls.missingColumns.has(`${this.table}.${column}`)))) {
      return { data: null, error: { code: "PGRST204" }, status: 400 };
    }
    const key = PK[this.table];
    const match = (row) => this.filters.every((filter) => filter(row));
    if (this.op === "select") {
      const rows = table.filter(match);
      rows.sort((a, b) => {
        for (const [column, way] of this.sorts) {
          if (a[column] === b[column] || a[column] == null || b[column] == null) continue;
          return a[column] < b[column] ? -way : way;
        }
        return 0;
      });
      return this.finish(rows.slice(this.from, this.from + this.max));
    }
    const items = Array.isArray(this.payload) ? this.payload : [this.payload];
    if (this.op === "insert") {
      if (controls.beforeInsert) {
        const hook = controls.beforeInsert;
        controls.beforeInsert = null;
        hook(this.table);
      }
      // R3: partial unique index omnidrop_payments_live_quote_idx.
      const live = (row) => row.status === "approved" || row.status === "completed";
      if (
        this.table === "omnidrop_payments" &&
        items.some((item) => live({ status: item.status ?? "approved" }) && table.some((row) => live(row) && row.quote_id === item.quote_id))
      ) {
        return { data: null, error: { code: "23505" }, status: 409 };
      }
      if (items.some((item) => table.some((row) => row[key] === item[key]))) {
        return { data: null, error: { code: "23505" }, status: 409 };
      }
      if (this.table === "omnidrop_checkout_intents") {
        const error = intentError(table, items[0]);
        if (error) return { data: null, error, status: 409 };
      }
      // Column defaults of schema.sql that the routes rely on.
      const defaults = this.table === "omnidrop_payments" ? { status: "approved", order_status: "pending" }
        : this.table === "omnidrop_checkout_intents" ? { quote_id: null, quote_expires_at: null, previous_quote_ids: [] } : {};
      const added = items.map((item) => ({ created_at: stamp(), ...defaults, ...clone(item), updated_at: stamp() }));
      table.push(...added);
      return this.returning ? this.finish(added, 201) : { data: null, error: null, status: 201 };
    }
    if (this.op === "upsert") {
      const out = [];
      for (const item of items) {
        const existing = table.find((row) => row[key] === item[key]);
        if (existing) {
          if (this.opts.ignoreDuplicates) continue;
          Object.assign(existing, clone(item), { updated_at: stamp() });
          out.push(existing);
        } else {
          const row = { created_at: stamp(), ...clone(item), updated_at: stamp() };
          table.push(row);
          out.push(row);
        }
      }
      return this.returning ? this.finish(out, 201) : { data: null, error: null, status: 201 };
    }
    if (this.op === "update") {
      const rows = table.filter(match);
      if (this.table === "omnidrop_checkout_intents") {
        const error = rows.map((row) => intentError(table, { ...row, ...this.payload })).find(Boolean);
        if (error) return { data: null, error, status: 409 };
      }
      for (const row of rows) Object.assign(row, clone(this.payload), { updated_at: stamp() });
      return this.returning ? this.finish(rows) : { data: null, error: null, status: 204 };
    }
    for (let index = table.length - 1; index >= 0; index -= 1) if (match(table[index])) table.splice(index, 1);
    return { data: null, error: null, status: 204 };
  }
  then(resolve, reject) {
    let ticks = controls.latency?.() ?? 0;
    const step = () => {
      if (ticks-- > 0) return void Promise.resolve().then(step);
      try {
        resolve(this.run());
      } catch (error) {
        reject(error);
      }
    };
    step();
  }
}

/** omnidrop_custody_attempt: attempt number (1..5), 0 when locked, -1 without secrets. */
function rpc(name, args) {
  return {
    abortSignal() { return this; },
    then(resolve) {
      if (controls.missingFunctions.has(name)) return resolve({ data: null, error: { code: "PGRST202" }, status: 404 });
      if (name === "omnidrop_quote_use") {
        if (controls.rpcMissing) return resolve({ data: null, error: { code: "PGRST202" } });
        const quote = db.omnidrop_quotes.find((q) => q.id === args.p_quote_id);
        if (!quote) return resolve({ data: false, error: null });
        const uses = quote.used_order_ids ?? [];
        const same = (u) => u.orderId === args.p_order_id && u.storeId === args.p_store_id;
        if (!uses.some((u) => u.storeId === args.p_store_id || u.orderId === args.p_order_id)) {
          quote.used_order_ids = [...uses, { orderId: args.p_order_id, storeId: args.p_store_id }];
          return resolve({ data: true, error: null });
        }
        return resolve({ data: uses.some(same), error: null });
      }
      if (name !== "omnidrop_custody_attempt") return resolve({ data: null, error: { code: "42883" } });
      const row = db.omnidrop_order_secrets.find((item) => item.order_id === args.p_order_id);
      if (!row) return resolve({ data: -1, error: null });
      const key = args.p_kind === "pickup" ? "pickup_attempts" : "delivery_attempts";
      row[key] = (row[key] ?? 0) + 1;
      return resolve({ data: row[key] > 5 ? 0 : row[key], error: null });
    },
  };
}

export function getSupabaseAdminClient() {
  return { from: (table) => new Query(table), rpc };
}
export function getSupabaseEnvStatus() {
  return {};
}
export const OMNIDROP_TABLES = [];
