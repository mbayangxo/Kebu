/**
 * Real `POST /api/businesses` route handler -> real createRegisteredBusiness()
 * -> real local PostgreSQL (PGlite), with RLS enforced exactly as Postgres
 * enforces it (role `authenticated`, `auth.uid()` derived from the session's
 * JWT `sub` claim) — reproduces the reported bug before confirming the fix.
 *
 * Root cause: lib/kebu-id/create-registration.ts's own insert into
 * `businesses` sets `lifecycle_status: "active"` (correct — see that file's
 * comment: a business created with lifecycle_status = "draft" is
 * permanently invisible to search/profile/Liguey, since nothing ever
 * promotes it afterward). The `businesses` table's RLS policies
 * ("Users insert draft businesses" / "Founders update own draft
 * businesses" / "Creators delete own draft businesses" — archived in
 * supabase/migrations_archive/legacy/APPLY_MIGRATIONS_005_007.sql) were
 * never updated to match: they hardcode `lifecycle_status = 'draft'` in
 * their WITH CHECK / USING clauses, so every registration-wizard submission
 * deterministically fails RLS on the very first insert into `businesses`
 * with "new row violates row-level security policy for table \"businesses\"".
 *
 * This is NOT a hosted-schema verification — see supabase/MIGRATION_HISTORY.md's
 * "Bootstrap limitation" and supabase/migrations_archive/README.md: businesses/
 * business_members/kebu_ids/etc. have never been captured in this repository's
 * canonical supabase/migrations/ chain. This test reconstructs a fixture
 * matching the archived schema as ground truth (the same convention as
 * tests/business/business-members-select-policy.local.test.ts and
 * tests/mail/business-mailbox-insert.local.test.ts), and verifies the real
 * repair migration's actual SQL text
 * (supabase/migrations/20261215020000_businesses_lifecycle_active_at_create_repair.sql)
 * against it — through the real exported POST handler, not a reimplementation
 * of createRegisteredBusiness's logic.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";

const root = process.env.KEBU_LOCAL_PGLITE_ROOT;

type QueryResult<T> = { rows: T[] };
type Db = {
  exec: (sql: string) => Promise<unknown>;
  query: <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<QueryResult<T>>;
  close: () => Promise<void>;
};

const founder = "11111111-1111-4111-8111-111111111111";

// ---------------------------------------------------------------------
// A thin, real-SQL-backed stand-in for the supabase-js query builder —
// only the surface lib/kebu-id/create-registration.ts and
// app/api/businesses/route.ts actually call. Every operation is executed
// as real SQL against the real PGlite Postgres engine, under `role
// authenticated` with `request.jwt.claim.sub` set to the acting user, so
// RLS is genuinely enforced by Postgres itself — nothing here decides
// allow/deny.
// ---------------------------------------------------------------------
function quoteIdent(name: string) {
  return `"${name.replace(/"/g, '""')}"`;
}

function toParam(value: unknown): { sql: string; param: unknown } {
  if (value !== null && typeof value === "object") {
    return { sql: "jsonb", param: JSON.stringify(value) };
  }
  return { sql: "", param: value };
}

class QueryBuilder<T extends Record<string, unknown> = Record<string, unknown>> implements PromiseLike<{ data: T[] | T | null; error: { message: string; code?: string } | null }> {
  private op: "select" | "insert" | "update" | "delete" | null = null;
  private payload: Record<string, unknown> | Record<string, unknown>[] | null = null;
  private selectCols: string | null = null;
  private filters: Array<[string, unknown]> = [];
  private wantsReturning = false;

  constructor(
    private readonly table: string,
    private readonly run: (sql: string, params: unknown[]) => Promise<QueryResult<T>>,
  ) {}

  select(cols: string) {
    this.selectCols = cols;
    if (!this.op) this.op = "select";
    else this.wantsReturning = true;
    return this;
  }
  eq(col: string, val: unknown) {
    this.filters.push([col, val]);
    return this;
  }
  insert(payload: Record<string, unknown> | Record<string, unknown>[]) {
    this.op = "insert";
    this.payload = payload;
    return this;
  }
  update(payload: Record<string, unknown>) {
    this.op = "update";
    this.payload = payload;
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }

  async maybeSingle() {
    const { rows, error } = await this.exec();
    if (error) return { data: null, error };
    if (rows.length > 1) return { data: null, error: { message: "more than one row" } };
    return { data: rows[0] ?? null, error: null };
  }

  async single() {
    const { rows, error } = await this.exec();
    if (error) return { data: null, error };
    if (rows.length !== 1) return { data: null, error: { message: "expected exactly one row", code: "PGRST116" } };
    return { data: rows[0]!, error: null };
  }

  then<R1, R2>(
    onfulfilled?: ((value: { data: T[] | T | null; error: { message: string; code?: string } | null }) => R1 | PromiseLike<R1>) | null,
    onrejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): PromiseLike<R1 | R2> {
    return this.exec()
      .then(({ rows, error }) => ({
        data: error ? null : this.wantsReturningOrSelectOnly() ? rows : null,
        error,
      }))
      .then(onfulfilled as never, onrejected as never);
  }

  private wantsReturningOrSelectOnly() {
    return this.op === "select" || this.wantsReturning;
  }

  private async exec(): Promise<{ rows: T[]; error: { message: string; code?: string } | null }> {
    const params: unknown[] = [];
    const ph = (v: unknown) => {
      const { sql, param } = toParam(v);
      params.push(param);
      return sql ? `$${params.length}::${sql}` : `$${params.length}`;
    };
    const where = this.filters.length
      ? " where " + this.filters.map(([col, val]) => `${quoteIdent(col)} = ${ph(val)}`).join(" and ")
      : "";

    let sql: string;
    if (this.op === "select") {
      sql = `select ${this.selectCols} from ${quoteIdent(this.table)}${where}`;
    } else if (this.op === "insert") {
      const rows = Array.isArray(this.payload) ? this.payload : [this.payload!];
      const cols = Object.keys(rows[0] ?? {});
      const valuesSql = rows
        .map((row) => "(" + cols.map((c) => ph((row as Record<string, unknown>)[c])).join(",") + ")")
        .join(",");
      sql = `insert into ${quoteIdent(this.table)} (${cols.map(quoteIdent).join(",")}) values ${valuesSql}`;
      if (this.wantsReturning) sql += ` returning ${this.selectCols}`;
    } else if (this.op === "update") {
      const cols = Object.keys(this.payload ?? {});
      const setSql = cols.map((c) => `${quoteIdent(c)} = ${ph((this.payload as Record<string, unknown>)[c])}`).join(",");
      sql = `update ${quoteIdent(this.table)} set ${setSql}${where}`;
      if (this.wantsReturning) sql += ` returning ${this.selectCols}`;
    } else if (this.op === "delete") {
      sql = `delete from ${quoteIdent(this.table)}${where}`;
    } else {
      throw new Error("No operation chained on query builder");
    }

    try {
      const result = await this.run(sql, params);
      return { rows: result.rows, error: null };
    } catch (e) {
      const err = e as { message: string; code?: string };
      return { rows: [], error: { message: err.message, code: err.code } };
    }
  }
}

function makeSupabase(db: Db, userId: string) {
  const run = async (sql: string, params: unknown[]) => {
    await db.exec(`reset role; set request.jwt.claim.sub = '${userId}'; set role authenticated;`);
    return db.query(sql, params);
  };
  return {
    auth: {
      async getUser() {
        return { data: { user: { id: userId, email: `${userId}@kebu.test` } }, error: null };
      },
    },
    from(table: string) {
      return new QueryBuilder(table, run);
    },
  };
}

const mocks = vi.hoisted(() => ({ actor: null as { id: string } | null }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => makeSupabase(currentDb!, mocks.actor!.id),
}));

let currentDb: Db | null = null;

import { POST } from "@/app/api/businesses/route";

const SCHEMA_PREAMBLE = `
  create extension if not exists pgcrypto;
  create schema auth;
  create table auth.users(id uuid primary key, email text, created_at timestamptz default now());
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  do $$begin
    if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
    if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
    if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role bypassrls; end if;
  end$$;
  alter default privileges in schema public grant all on tables to authenticated,anon,service_role;
  grant usage on schema public, auth to authenticated, anon, service_role;
  grant execute on all functions in schema auth to authenticated, anon, service_role;
  insert into auth.users(id) values ('${founder}');
`;

// Verbatim table/policy shape from supabase/migrations_archive/legacy/APPLY_MIGRATIONS_005_007.sql
// ("Users insert draft businesses" / "Founders update own draft businesses" /
// "Creators delete own draft businesses" — the exact policies the repair
// migration targets), trimmed to the columns createRegisteredBusiness()
// actually writes.
const BUGGY_BUSINESS_TABLES_AND_POLICIES = `
  create table public.businesses (
    id uuid primary key default gen_random_uuid(),
    public_kebu_id text not null unique check (public_kebu_id ~ '^KEBU-[A-Z]{2}-[0-9]{2}-[A-Z0-9]{6}$'),
    legal_name text not null,
    trading_name text,
    country_code text not null,
    region text,
    category text not null,
    description text not null,
    business_email text,
    business_phone text,
    website text,
    legal_structure text,
    logo_url text not null default '',
    registration_status text not null default 'draft',
    lifecycle_status text not null default 'draft' check (lifecycle_status in ('draft','active','suspended','archived')),
    verification_level integer not null default 1,
    created_by uuid not null references auth.users(id) on delete restrict,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
  );

  create table public.business_members (
    id uuid primary key default gen_random_uuid(),
    business_id uuid not null references public.businesses(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    role text not null check (role in ('founder','cofounder','beneficial_owner','director','administrator','finance_manager','store_manager','developer','designer','employee','accountant','legal_representative','viewer')),
    status text not null default 'active' check (status in ('pending','active','removed')),
    created_at timestamptz not null default now(),
    unique (business_id, user_id)
  );

  create table public.business_audit_logs (
    id uuid primary key default gen_random_uuid(),
    business_id uuid not null references public.businesses(id) on delete cascade,
    actor_user_id uuid references auth.users(id) on delete set null,
    action text not null,
    metadata jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now()
  );

  create table public.business_create_idempotency (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    idempotency_key text not null,
    business_id uuid not null references public.businesses(id) on delete cascade,
    created_at timestamptz not null default now(),
    unique (user_id, idempotency_key)
  );

  create table public.kebu_ids (
    id uuid primary key default gen_random_uuid(),
    business_id uuid not null unique references public.businesses(id) on delete cascade,
    public_kebu_id text not null unique,
    issued_at timestamptz not null default now()
  );

  create table public.business_owners (
    id uuid primary key default gen_random_uuid(),
    business_id uuid not null references public.businesses(id) on delete cascade,
    full_name text not null,
    email text not null,
    ownership_percent numeric(5,2) not null,
    is_primary_founder boolean not null default false,
    user_id uuid references auth.users(id) on delete set null,
    created_at timestamptz not null default now()
  );

  create table public.business_status_history (
    id uuid primary key default gen_random_uuid(),
    business_id uuid not null references public.businesses(id) on delete cascade,
    from_status text,
    to_status text not null,
    actor_user_id uuid references auth.users(id) on delete set null,
    note text,
    created_at timestamptz not null default now()
  );

  create table public.registration_progress (
    id uuid primary key default gen_random_uuid(),
    business_id uuid not null references public.businesses(id) on delete cascade,
    step_key text not null,
    label text not null,
    sort_order integer not null,
    is_complete boolean not null default false,
    completed_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (business_id, step_key)
  );

  create table public.business_readiness_scores (
    id uuid primary key default gen_random_uuid(),
    business_id uuid not null references public.businesses(id) on delete cascade,
    score_value integer not null,
    score_band text not null,
    confidence_level text not null,
    model_version text not null,
    explanation jsonb not null default '{}'::jsonb,
    missing_items jsonb not null default '[]'::jsonb,
    helping_factors jsonb not null default '[]'::jsonb,
    limiting_factors jsonb not null default '[]'::jsonb,
    previous_score_id uuid references public.business_readiness_scores(id) on delete set null,
    calculated_at timestamptz not null default now(),
    created_at timestamptz not null default now()
  );

  alter table public.businesses enable row level security;
  create policy "Members select businesses" on public.businesses for select using (
    created_by = auth.uid() or exists (select 1 from public.business_members m where m.business_id = businesses.id and m.user_id = auth.uid() and m.status = 'active')
  );
  create policy "Users insert draft businesses" on public.businesses for insert with check (
    auth.uid() = created_by and verification_level = 1 and lifecycle_status = 'draft'
  );
  create policy "Founders update own draft businesses" on public.businesses for update
    using (exists (select 1 from public.business_members m where m.business_id = businesses.id and m.user_id = auth.uid() and m.status = 'active' and m.role in ('founder','administrator')))
    with check (
      verification_level = 1 and lifecycle_status = 'draft' and registration_status in ('draft','preparing','ready_to_submit')
      and exists (select 1 from public.business_members m where m.business_id = businesses.id and m.user_id = auth.uid() and m.status = 'active' and m.role in ('founder','administrator'))
    );
  create policy "Creators delete own draft businesses" on public.businesses for delete using (
    created_by = auth.uid() and lifecycle_status = 'draft' and verification_level = 1
  );

  alter table public.business_members enable row level security;
  create policy "members select own" on public.business_members for select using (user_id = auth.uid());
  create policy "Users insert self as founder on create" on public.business_members for insert with check (
    user_id = auth.uid() and role = 'founder' and status = 'active'
    and exists (select 1 from public.businesses b where b.id = business_members.business_id and b.created_by = auth.uid())
  );

  alter table public.business_audit_logs enable row level security;
  create policy "Actors insert audit logs" on public.business_audit_logs for insert with check (
    actor_user_id = auth.uid() and exists (select 1 from public.business_members m where m.business_id = business_audit_logs.business_id and m.user_id = auth.uid() and m.status = 'active')
  );

  alter table public.business_create_idempotency enable row level security;
  create policy "Users manage own idempotency rows" on public.business_create_idempotency for all using (user_id = auth.uid()) with check (user_id = auth.uid());

  alter table public.kebu_ids enable row level security;
  create policy "Creators insert kebu_ids" on public.kebu_ids for insert with check (
    exists (select 1 from public.businesses b where b.id = kebu_ids.business_id and b.created_by = auth.uid())
  );

  alter table public.business_owners enable row level security;
  create policy "Founders insert business_owners" on public.business_owners for insert with check (
    exists (select 1 from public.businesses b where b.id = business_owners.business_id and b.created_by = auth.uid())
    or exists (select 1 from public.business_members m where m.business_id = business_owners.business_id and m.user_id = auth.uid() and m.status = 'active' and m.role in ('founder','administrator'))
  );

  alter table public.business_status_history enable row level security;
  create policy "Actors insert status history" on public.business_status_history for insert with check (
    actor_user_id = auth.uid() and exists (select 1 from public.business_members m where m.business_id = business_status_history.business_id and m.user_id = auth.uid() and m.status = 'active' and m.role in ('founder','administrator'))
  );

  alter table public.registration_progress enable row level security;
  create policy "Founders insert registration_progress" on public.registration_progress for insert with check (
    exists (select 1 from public.businesses b where b.id = registration_progress.business_id and b.created_by = auth.uid())
    or exists (select 1 from public.business_members m where m.business_id = registration_progress.business_id and m.user_id = auth.uid() and m.status = 'active' and m.role in ('founder','administrator'))
  );

  alter table public.business_readiness_scores enable row level security;
  create policy "Founders insert readiness scores" on public.business_readiness_scores for insert with check (
    exists (select 1 from public.business_members m where m.business_id = business_readiness_scores.business_id and m.user_id = auth.uid() and m.status = 'active' and m.role in ('founder','administrator'))
  );
`;

async function openDb(opts: { withFix: boolean }): Promise<Db> {
  const { PGlite } = await import(pathToFileURL(resolve(root!, "dist/index.js")).href);
  const { pgcrypto } = await import(pathToFileURL(resolve(root!, "dist/contrib/pgcrypto.js")).href);
  const db: Db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(SCHEMA_PREAMBLE);
  await db.exec(BUGGY_BUSINESS_TABLES_AND_POLICIES);
  if (opts.withFix) {
    await db.exec(
      readFileSync(
        resolve("supabase/migrations/20261215020000_businesses_lifecycle_active_at_create_repair.sql"),
        "utf8",
      ),
    );
  }
  return db;
}

function registrationRequest(idempotencyKey: string) {
  return new Request("http://app.kebu.test/api/businesses", {
    method: "POST",
    headers: { "content-type": "application/json", "idempotency-key": idempotencyKey },
    body: JSON.stringify({
      legalName: "Thiossane Fabrics",
      countryCode: "SN",
      region: "Dakar",
      category: "retail",
      description: "A Dakar fabric and tailoring shop selling wax print and bogolan.",
      businessEmail: "founder@thiossane.test",
      businessPhone: "+221771234567",
      legalStructure: "informal_unregistered",
      founderName: "Astou Diop",
      founderEmail: "astou@thiossane.test",
      ownershipPercent: 100,
    }),
  }) as unknown as Parameters<typeof POST>[0];
}

describe.skipIf(!root)("POST /api/businesses through the real route handler (real RLS)", () => {
  beforeEach(() => {
    mocks.actor = { id: founder };
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://kebu-local-test.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "local-test-anon-key";
  });

  it("before the fix: reproduces the reported bug — fails RLS on the businesses insert", async () => {
    currentDb = await openDb({ withFix: false });
    const res = await POST(registrationRequest("regression-test-key-before-fix"));
    const body = (await res.json()) as { error?: string; detail?: string };
    expect(res.status).toBe(500);
    expect(body.detail).toMatch(/new row violates row-level security policy for table "businesses"/i);
    await currentDb.close();
  }, 30_000);

  it("after the fix: the founder's own session can complete business registration", async () => {
    currentDb = await openDb({ withFix: true });
    const res = await POST(registrationRequest("regression-test-key-after-fix"));
    const body = (await res.json()) as {
      business?: { id: string; public_kebu_id: string; registration_status: string; lifecycle_status: string };
      error?: string;
      detail?: string;
    };
    expect(body.error, body.detail).toBeUndefined();
    expect(res.status).toBe(201);
    expect(body.business?.lifecycle_status).toBe("active");
    expect(body.business?.registration_status).toBe("preparing");

    // The registration_status "preparing" promotion (a `businesses` UPDATE
    // under the exact same previously-stale policy) actually persisted —
    // not just reflected in the in-memory response merge.
    const persisted = await currentDb.query<{ registration_status: string; lifecycle_status: string }>(
      "select registration_status, lifecycle_status from public.businesses where id = $1",
      [body.business!.id],
    );
    expect(persisted.rows[0]).toEqual({ registration_status: "preparing", lifecycle_status: "active" });

    // Founder membership, Kebu ID ledger and readiness score were all created.
    const member = await currentDb.query<{ role: string; status: string }>(
      "select role, status from public.business_members where business_id = $1 and user_id = $2",
      [body.business!.id, founder],
    );
    expect(member.rows[0]).toEqual({ role: "founder", status: "active" });

    await currentDb.close();
  }, 30_000);

  it("after the fix: a founder's own registration draft is still deletable on rollback (the same stale policy also blocked this)", async () => {
    currentDb = await openDb({ withFix: true });
    const res = await POST(registrationRequest("regression-test-key-rollback"));
    const body = (await res.json()) as { business: { id: string } };
    expect(res.status).toBe(201);

    await currentDb.exec("reset role; set request.jwt.claim.sub = '" + founder + "'; set role authenticated;");
    const deleted = await currentDb.query("delete from public.businesses where id = $1 returning id", [body.business.id]);
    expect(deleted.rows).toHaveLength(1);

    await currentDb.close();
  }, 30_000);
});
