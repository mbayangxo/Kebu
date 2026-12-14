/**
 * A minimal, generic @supabase/supabase-js-compatible query builder backed by
 * a real PGlite/pg connection — same spirit and same narrow purpose as
 * tests/platform/worker-lease.local.test.ts's own hand-rolled `client()`
 * shim (only transport is adapted; every claim/insert/update/select still
 * executes as real SQL against a real Postgres engine). This version is
 * generic across tables/filters so it can drive the real, unmodified
 * lib/kebu-id/create-registration.ts, lib/create/persist-site.ts,
 * lib/create/project-products.ts, lib/create/go-live.ts and
 * lib/billing/subscriptions.ts functions end to end for
 * tests/business/store-onboarding.local.test.ts, without reimplementing
 * any of their logic.
 *
 * Supports exactly the call shapes those real functions use: .from(table)
 * .select(cols[, {count,head}]) / .insert(row|rows) / .update(patch) /
 * .delete(), chained with .eq/.gt/.is/.in, then .order/.limit, resolved with
 * .single()/.maybeSingle() or by awaiting the builder directly (thenable,
 * like a real PostgrestBuilder). It is not a PostgREST reimplementation —
 * it has no embedded-resource (nested select) support, which none of the
 * reused functions need.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export type ShimDb = {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
};

type Filter = { col: string; op: "eq" | "gt" | "gte" | "lt" | "lte" | "is" | "in"; val: unknown };

type PgError = { message: string; code?: string } | null;

function toSqlValue(value: unknown, params: unknown[]): string {
  // A real Postgres array column (e.g. text[]) needs the raw JS array as
  // the bound parameter — casting it to ::jsonb (as below) sends a JSON
  // string where the column expects a native array and Postgres rejects
  // it ("column is of type text[] but expression is of type jsonb").
  // Passing the array through untouched is also exactly right for a
  // jsonb column holding an array value: Postgres infers the bind type
  // from the target column either way, so this one branch serves both.
  if (Array.isArray(value)) {
    params.push(value);
    return `$${params.length}`;
  }
  if (value && typeof value === "object" && !(value instanceof Date)) {
    params.push(JSON.stringify(value));
    return `$${params.length}::jsonb`;
  }
  params.push(value);
  return `$${params.length}`;
}

function buildWhere(filters: Filter[], params: unknown[]): string {
  if (!filters.length) return "";
  const clauses = filters.map((f) => {
    if (f.op === "is") return `"${f.col}" is ${f.val === null ? "null" : toSqlValue(f.val, params)}`;
    if (f.op === "in") {
      const arr = f.val as unknown[];
      if (!arr.length) return "false"; // IN () matches nothing, same as Postgres semantics
      const placeholders = arr.map((v) => toSqlValue(v, params)).join(",");
      return `"${f.col}" in (${placeholders})`;
    }
    const opSql = { eq: "=", gt: ">", gte: ">=", lt: "<", lte: "<=" }[f.op];
    return `"${f.col}" ${opSql} ${toSqlValue(f.val, params)}`;
  });
  return ` where ${clauses.join(" and ")}`;
}

function shapeError(err: unknown): PgError {
  if (!err) return null;
  const e = err as { message?: string; code?: string };
  return { message: e.message ?? String(err), code: e.code };
}

class QueryBuilder implements PromiseLike<{ data: unknown; error: PgError; count?: number }> {
  private op: "select" | "insert" | "update" | "delete" | "upsert" = "select";
  private cols = "*";
  private countOpt: "exact" | null = null;
  private headOpt = false;
  private payload: Record<string, unknown> | Record<string, unknown>[] | null = null;
  private conflictCols: string[] | null = null;
  private filters: Filter[] = [];
  private orderCol: string | null = null;
  private orderAsc = true;
  private limitN: number | null = null;
  private singleMode: "single" | "maybeSingle" | null = null;

  constructor(private db: ShimDb, private table: string) {}

  select(cols?: string, opts?: { count?: "exact"; head?: boolean }): this {
    if (cols) this.cols = cols;
    if (opts?.count) this.countOpt = opts.count;
    if (opts?.head) this.headOpt = true;
    return this;
  }
  insert(row: Record<string, unknown> | Record<string, unknown>[]): this {
    this.op = "insert";
    this.payload = row;
    return this;
  }
  update(patch: Record<string, unknown>): this {
    this.op = "update";
    this.payload = patch;
    return this;
  }
  upsert(row: Record<string, unknown> | Record<string, unknown>[], opts?: { onConflict?: string }): this {
    this.op = "upsert";
    this.payload = row;
    this.conflictCols = opts?.onConflict ? opts.onConflict.split(",").map((c) => c.trim()) : null;
    return this;
  }
  delete(): this {
    this.op = "delete";
    return this;
  }
  eq(col: string, val: unknown): this {
    this.filters.push({ col, op: "eq", val });
    return this;
  }
  gt(col: string, val: unknown): this {
    this.filters.push({ col, op: "gt", val });
    return this;
  }
  gte(col: string, val: unknown): this {
    this.filters.push({ col, op: "gte", val });
    return this;
  }
  lt(col: string, val: unknown): this {
    this.filters.push({ col, op: "lt", val });
    return this;
  }
  lte(col: string, val: unknown): this {
    this.filters.push({ col, op: "lte", val });
    return this;
  }
  is(col: string, val: unknown): this {
    this.filters.push({ col, op: "is", val });
    return this;
  }
  in(col: string, val: unknown[]): this {
    this.filters.push({ col, op: "in", val });
    return this;
  }
  order(col: string, opts?: { ascending?: boolean }): this {
    this.orderCol = col;
    this.orderAsc = opts?.ascending ?? true;
    return this;
  }
  limit(n: number): this {
    this.limitN = n;
    return this;
  }
  single(): this {
    this.singleMode = "single";
    return this;
  }
  maybeSingle(): this {
    this.singleMode = "maybeSingle";
    return this;
  }

  private async execute(): Promise<{ data: unknown; error: PgError; count?: number }> {
    const params: unknown[] = [];
    try {
      if (this.op === "select" && this.countOpt && this.headOpt) {
        const where = buildWhere(this.filters, params);
        const { rows } = await this.db.query(`select count(*)::int as count from "${this.table}"${where}`, params);
        return { data: null, error: null, count: Number(rows[0]?.count ?? 0) };
      }

      if (this.op === "insert") {
        const rows = Array.isArray(this.payload) ? this.payload : [this.payload as Record<string, unknown>];
        const keys = Object.keys(rows[0] ?? {});
        const valuesSql = rows
          .map((row) => `(${keys.map((k) => toSqlValue(row[k], params)).join(",")})`)
          .join(",");
        const colsSql = keys.map((k) => `"${k}"`).join(",");
        const sql = `insert into "${this.table}" (${colsSql}) values ${valuesSql} returning ${this.returningCols()}`;
        const { rows: result } = await this.db.query(sql, params);
        return this.shapeRows(result);
      }

      if (this.op === "upsert") {
        const rows = Array.isArray(this.payload) ? this.payload : [this.payload as Record<string, unknown>];
        const keys = Object.keys(rows[0] ?? {});
        const valuesSql = rows
          .map((row) => `(${keys.map((k) => toSqlValue(row[k], params)).join(",")})`)
          .join(",");
        const colsSql = keys.map((k) => `"${k}"`).join(",");
        const conflictTarget = this.conflictCols?.length ? `(${this.conflictCols.map((c) => `"${c}"`).join(",")})` : "";
        const updateCols = keys.filter((k) => !this.conflictCols?.includes(k));
        const setSql = updateCols.length
          ? updateCols.map((k) => `"${k}" = excluded."${k}"`).join(",")
          : "nothing";
        const conflictClause = conflictTarget
          ? updateCols.length
            ? `on conflict ${conflictTarget} do update set ${setSql}`
            : `on conflict ${conflictTarget} do nothing`
          : "";
        const sql = `insert into "${this.table}" (${colsSql}) values ${valuesSql} ${conflictClause} returning ${this.returningCols()}`;
        const { rows: result } = await this.db.query(sql, params);
        return this.shapeRows(result);
      }

      if (this.op === "update") {
        const patch = this.payload as Record<string, unknown>;
        const setSql = Object.keys(patch)
          .map((k) => `"${k}" = ${toSqlValue(patch[k], params)}`)
          .join(",");
        const where = buildWhere(this.filters, params);
        const sql = `update "${this.table}" set ${setSql}${where} returning ${this.returningCols()}`;
        const { rows: result } = await this.db.query(sql, params);
        return this.shapeRows(result);
      }

      if (this.op === "delete") {
        const where = buildWhere(this.filters, params);
        const sql = `delete from "${this.table}"${where} returning ${this.returningCols()}`;
        const { rows: result } = await this.db.query(sql, params);
        return this.shapeRows(result);
      }

      // select
      const where = buildWhere(this.filters, params);
      const order = this.orderCol ? ` order by "${this.orderCol}" ${this.orderAsc ? "asc" : "desc"}` : "";
      const limit = this.limitN != null ? ` limit ${this.limitN}` : "";
      const sql = `select ${this.cols} from "${this.table}"${where}${order}${limit}`;
      const { rows: result } = await this.db.query(sql, params);
      return this.shapeRows(result);
    } catch (err) {
      return { data: this.singleMode ? null : [], error: shapeError(err) };
    }
  }

  private returningCols(): string {
    return this.cols === "*" ? "*" : this.cols;
  }

  private shapeRows(rows: Record<string, unknown>[]): { data: unknown; error: PgError } {
    if (this.singleMode === "single") {
      if (rows.length !== 1) {
        return { data: null, error: { message: `Expected exactly one row, got ${rows.length}`, code: "PGRST116" } };
      }
      return { data: rows[0], error: null };
    }
    if (this.singleMode === "maybeSingle") {
      if (rows.length > 1) {
        return { data: null, error: { message: `Expected at most one row, got ${rows.length}`, code: "PGRST116" } };
      }
      return { data: rows[0] ?? null, error: null };
    }
    return { data: rows, error: null };
  }

  then<TResult1 = { data: unknown; error: PgError; count?: number }, TResult2 = never>(
    onfulfilled?: ((value: { data: unknown; error: PgError; count?: number }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }
}

/** Build a SupabaseClient-shaped object whose .from()/.rpc() run real SQL against `db`. */
export function supabaseOverPg(db: ShimDb): SupabaseClient {
  return {
    from: (table: string) => new QueryBuilder(db, table),
  } as unknown as SupabaseClient;
}
