/**
 * Real, COMBINED Liguey user journeys — not isolated per-feature fixtures.
 *
 * Unlike scripts/verify-liguey-local-ui.mjs (which pre-seeds fixed-UUID
 * identities and injects a signed-in session cookie directly), this harness
 * drives the actual /signup and /login forms through real supabase-js calls
 * against a loopback Auth/REST fixture, so a brand-new applicant and a
 * brand-new employer are created by the product's own real sign-up flow,
 * not fabricated. It then chains the real actions a person would do back to
 * back in one sitting: sign up -> browse -> filter -> apply -> log out ->
 * log back in -> see application status (journey 1), and a second real
 * signed-up employer -> real business -> real job post -> real employer
 * dashboard -> sees journey 1's real application -> AI insight -> reviews a
 * second fixture applicant -> marks reviewed -> schedules a real interview
 * (journey 2).
 *
 * Real local Postgres (PGlite) running the actual migration SQL verbatim
 * (not reimplemented) for: worker profiles, job listings/applications,
 * applicant insight, company reviews, builtin app installs, employer
 * safety review, workspace items, rooms/space chat, and Liguey interviews.
 * Real `next dev` + real Chromium via Playwright. No hosted Supabase, no
 * live AI/provider network — same convention as the repo's other
 * verify-*-local-ui.mjs scripts, extended to span journeys instead of one
 * isolated feature.
 *
 * The browser's CSP (`connect-src 'self' https:`) means a real client-side
 * supabase.auth.signUp()/signInWithPassword() call can only ever reach the
 * page's own origin — so, same technique as verify-login-session-local-ui.mjs,
 * this fixture IS the app's origin: one edge server answers /auth/v1 and
 * /rest/v1 itself and reverse-proxies every other request (including the
 * HMR websocket upgrade) to the real `next dev` process on an internal port.
 */
import { spawn } from "node:child_process";
import { createServer, request as httpRequest } from "node:http";
import { connect as netConnect } from "node:net";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, createWriteStream, writeFileSync, readFileSync, rmSync } from "node:fs";
import { resolve, join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { tmpdir } from "node:os";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const chromium = process.env.KEBU_CHROMIUM_EXECUTABLE_PATH;
const modulePath = process.env.KEBU_PGLITE_MODULE_PATH;
if (!chromium || !modulePath) throw Error("Set local Chromium and PGlite module paths. No hosted fallback.");
const { PGlite } = await import(pathToFileURL(modulePath).href);
const { pgcrypto } = await import(pathToFileURL(join(dirname(modulePath), "contrib/pgcrypto.js")).href);
const db = new PGlite({ extensions: { pgcrypto } });

const EDGE_PORT = 38480;
const NEXT_PORT = 38481;
const edgeOrigin = `http://127.0.0.1:${EDGE_PORT}`;
const serviceRoleKey = "fixture-e2e-service-role";

// A second, pre-seeded (fixture) applicant for journey 2's "review a second
// applicant" step — matching the task's own wording ("a second (fixture)
// applicant"), not a full real sign-up, same scoping convention
// verify-liguey-local-ui.mjs already uses for identities not under test.
const fixtureApplicant = "66666666-6666-4666-8666-666666666666";

const read = (path) => readFileSync(join(root, path), "utf8");
const output = process.env.KEBU_E2E_UI_OUTPUT_DIR ?? mkdtempSync(join(tmpdir(), "kebu-e2e-journeys-"));
mkdirSync(output, { recursive: true });

await db.exec(`
  create extension if not exists pgcrypto;
  create schema auth;
  create schema private;
  create table auth.users(id uuid primary key, email text, created_at timestamptz default now());
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  create role authenticated; create role anon; create role service_role bypassrls;
  alter default privileges in schema public grant all on tables to authenticated,anon,service_role;
  grant usage on schema public, auth, private to authenticated, anon, service_role;
  grant execute on all functions in schema auth to authenticated, anon, service_role;
  create or replace function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at = now(); return new; end$$;
  create table public.businesses(
    id uuid primary key default gen_random_uuid(), created_by uuid not null references auth.users(id),
    legal_name text not null default 'Fixture Business', trading_name text, description text not null default '',
    website text, category text, lifecycle_status text not null default 'active',
    public_kebu_id text unique, country_code text, region text, business_email text, business_phone text,
    legal_structure text, registration_status text not null default 'draft', logo_url text, verification_level integer not null default 1,
    created_at timestamptz not null default clock_timestamp(), updated_at timestamptz not null default clock_timestamp()
  );
  create table public.business_create_idempotency(
    user_id uuid not null references auth.users(id), idempotency_key text not null, business_id uuid not null references public.businesses(id),
    created_at timestamptz not null default clock_timestamp(), primary key (user_id, idempotency_key)
  );
  create table public.kebu_ids(business_id uuid primary key references public.businesses(id), public_kebu_id text not null, created_at timestamptz not null default clock_timestamp());
  create table public.business_owners(
    id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id),
    full_name text not null, email text not null, ownership_percent numeric not null, is_primary_founder boolean not null default false,
    user_id uuid references auth.users(id), created_at timestamptz not null default clock_timestamp()
  );
  create table public.business_status_history(
    id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id),
    from_status text, to_status text not null, actor_user_id uuid references auth.users(id), note text,
    created_at timestamptz not null default clock_timestamp()
  );
  create table public.registration_progress(
    business_id uuid not null references public.businesses(id), step_key text not null, label text not null,
    sort_order integer not null default 0, is_complete boolean not null default false, completed_at timestamptz,
    primary key (business_id, step_key)
  );
  create table public.business_readiness_scores(
    id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id),
    score_value numeric, score_band text, confidence_level text, model_version text, explanation text,
    missing_items jsonb default '[]'::jsonb, helping_factors jsonb default '[]'::jsonb, limiting_factors jsonb default '[]'::jsonb,
    previous_score_id uuid, created_at timestamptz not null default clock_timestamp()
  );
  create table public.afrique_ids(
    user_id uuid primary key references auth.users(id), public_afrique_id text unique not null,
    country_code text not null default 'SN', eligibility_status text not null default 'unverified',
    identity_type text not null default 'visitor', verified_at timestamptz, created_at timestamptz not null default clock_timestamp()
  );
  create table public.user_profiles(
    id uuid primary key references auth.users(id), name text, email text, avatar_url text,
    residence_country text, business_stage text, onboarding_complete boolean not null default false
  );
  create table public.projects(id uuid primary key default gen_random_uuid(), business_id uuid references public.businesses(id), seo jsonb default '{}'::jsonb, status text default 'draft');
  create table public.project_products(id uuid primary key default gen_random_uuid(), project_id uuid references public.projects(id));
  create table public.create_designs(id uuid primary key default gen_random_uuid(), business_id uuid references public.businesses(id));
  create table public.business_members(
    id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    role text not null check (role in ('founder','cofounder','beneficial_owner','director','administrator','finance_manager','store_manager','developer','designer','employee','accountant','legal_representative','viewer')),
    status text not null default 'active' check (status in ('pending','active','removed')), unique(business_id,user_id)
  );
  alter table public.business_members enable row level security;
  create policy "members select own" on public.business_members for select using (user_id = auth.uid());
  create policy "members insert own" on public.business_members for insert with check (user_id = auth.uid());
  create table public.business_audit_logs(
    id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id) on delete cascade,
    actor_user_id uuid not null references auth.users(id), action text not null, metadata jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default clock_timestamp()
  );
  create table public.company_shifts(
    id uuid primary key, business_id uuid not null references public.businesses(id), user_id uuid not null references auth.users(id),
    starts_at timestamptz not null, ends_at timestamptz not null, location text not null check(char_length(trim(location)) between 1 and 300),
    status text not null default 'scheduled' check(status in ('scheduled','cancelled')), created_by uuid not null references auth.users(id),
    check(ends_at>starts_at and ends_at<=starts_at+interval '24 hours')
  );
  create or replace function private.company_role(p_business uuid)
  returns text language sql stable security definer set search_path='' as $$
   select role from public.business_members where business_id=p_business and user_id=(select auth.uid()) and status='active';
  $$;
  revoke all on function private.company_role(uuid) from public,anon;
  grant execute on function private.company_role(uuid) to authenticated;
  insert into auth.users(id) values ('${fixtureApplicant}');
`);

// Real migration SQL, loaded verbatim and in real chronological order —
// the minimal real chain that the interview-scheduling RPCs actually
// depend on (confirmed empirically: each addition below was required to
// clear a genuine missing-dependency error against the real function
// bodies, not guessed up front).
for (const migration of [
  "supabase/migrations/20261016120000_library_sharing.sql",
  "supabase/migrations/20261016180000_liguey_worker_profiles.sql",
  "supabase/migrations/20261016190000_liguey_job_listings_applications.sql",
  "supabase/migrations/20261016200000_liguey_profile_visibility_for_reviewers.sql",
  "supabase/migrations/20261016210000_liguey_applicant_listing_visibility.sql",
  "supabase/migrations/20261020002000_liguey_yande_applicant_insight.sql",
  "supabase/migrations/20261020001000_yande_shared_gateway.sql",
  "supabase/migrations/20261020020000_liguey_listing_pay_photo_and_company_reviews.sql",
  "supabase/migrations/20261106074222_kebu_builtin_app_installs.sql",
  "supabase/migrations/20261116015814_liguey_optional_app_and_employer_safety.sql",
  "supabase/migrations/20261130030000_job_listings_location_industry_filters.sql",
  "supabase/migrations/20260920081000_workspace_items.sql",
  "supabase/migrations/20260920082000_space_chat.sql",
  "supabase/migrations/20260920085000_kebu_rooms.sql",
  "supabase/migrations/20261016150000_workspace_item_visibility.sql",
  "supabase/migrations/20261116022036_liguey_interviews_and_reports.sql",
]) {
  await db.exec(read(migration));
}
// The fixture (non-signed-up) second applicant — install Liguey directly,
// same convention as scripts/verify-liguey-local-ui.mjs, since the app
// install flow is its own separate real harness, not what this spec covers.
await db.exec(`insert into public.kebu_builtin_app_installs(user_id, app_key) values ('${fixtureApplicant}', 'liguey') on conflict do nothing`);

const TABLES = {
  worker_profiles: { columns: ["user_id", "headline", "bio", "skills", "languages", "experience", "location", "country_code", "remote_eligible", "availability", "is_discoverable", "verified_at", "created_at", "updated_at"], json: new Set(["experience"]) },
  worker_profile_evidence: { columns: ["id", "user_id", "library_node_id", "label", "created_at"], json: new Set() },
  job_listings: { columns: ["id", "business_id", "public_id", "title", "description", "requirements", "employment_type", "location_type", "location", "country_code", "city", "pay_label", "photo_url", "status", "created_by", "created_at", "updated_at"], json: new Set() },
  job_applications: { columns: ["id", "listing_id", "business_id", "applicant_user_id", "cover_note", "status", "decided_at", "decided_by", "created_at", "updated_at"], json: new Set() },
  businesses: { columns: ["id", "created_by", "legal_name", "trading_name", "description", "website", "category", "lifecycle_status", "public_kebu_id", "country_code", "region", "business_email", "business_phone", "legal_structure", "registration_status", "logo_url", "verification_level"], json: new Set() },
  business_members: { columns: ["id", "business_id", "user_id", "role", "status"], json: new Set() },
  business_create_idempotency: { columns: ["user_id", "idempotency_key", "business_id"], json: new Set() },
  kebu_ids: { columns: ["business_id", "public_kebu_id"], json: new Set() },
  business_owners: { columns: ["id", "business_id", "full_name", "email", "ownership_percent", "is_primary_founder", "user_id"], json: new Set() },
  business_status_history: { columns: ["id", "business_id", "from_status", "to_status", "actor_user_id", "note"], json: new Set() },
  registration_progress: { columns: ["business_id", "step_key", "label", "sort_order", "is_complete", "completed_at"], json: new Set() },
  business_readiness_scores: { columns: ["id", "business_id", "score_value", "score_band", "confidence_level", "model_version", "explanation", "missing_items", "helping_factors", "limiting_factors", "previous_score_id"], json: new Set(["missing_items", "helping_factors", "limiting_factors"]) },
  projects: { columns: ["id", "business_id", "seo", "status"], json: new Set(["seo"]) },
  project_products: { columns: ["id", "project_id"], json: new Set() },
  create_designs: { columns: ["id", "business_id"], json: new Set() },
  library_nodes: { columns: ["id", "owner_id", "parent_id", "kind", "title", "storage_path", "mime_type", "byte_size", "source_kind", "source_id", "metadata", "starred", "trashed_at", "created_at", "updated_at"], json: new Set(["metadata"]) },
  liguey_applicant_insights: { columns: ["id", "application_id", "business_id", "generated_by", "model", "summary", "strengths", "questions_to_ask", "caution", "created_at", "updated_at"], json: new Set() },
  liguey_ai_usage: { columns: ["business_id", "month_start", "generation_count", "updated_at"], json: new Set() },
  yande_interactions: { columns: ["id", "feature", "mode", "user_id", "model", "outcome", "input_tokens", "output_tokens", "error_message", "created_at"], json: new Set() },
  liguey_company_reviews: { columns: ["id", "business_id", "reviewer_user_id", "application_id", "rating", "body", "is_anonymous", "status", "created_at", "updated_at"], json: new Set() },
  kebu_builtin_app_installs: { columns: ["user_id", "app_key", "installed_at"], json: new Set() },
  business_employer_verifications: { columns: ["business_id", "country_code", "registry_authority", "registration_number", "registry_url", "recruiter_name", "office_address", "status", "registry_checked", "recruiter_checked", "office_checked", "review_note", "reviewed_at", "expires_at"], json: new Set() },
  business_audit_logs: { columns: ["id", "business_id", "actor_user_id", "action", "metadata"], json: new Set(["metadata"]) },
  afrique_ids: { columns: ["user_id", "public_afrique_id", "country_code", "eligibility_status", "identity_type", "verified_at"], json: new Set() },
  user_profiles: { columns: ["id", "name", "email", "avatar_url", "residence_country", "business_stage", "onboarding_complete"], json: new Set() },
};

async function run(uid, sql, params = []) {
  return db.transaction(async (tx) => {
    await tx.exec("set local role " + (uid === "SERVICE" ? "service_role" : "authenticated"));
    if (uid !== "SERVICE") await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [uid]);
    return tx.query(sql, params);
  });
}

// ── Real signup/login fixture state ─────────────────────────────────────
// email -> { id, password, metadata }
const usersByEmail = new Map();
// refreshToken -> userId
const refreshTokens = new Map();

function makeToken(id, email, exp) {
  const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ sub: id, email, exp, role: "authenticated" })).toString("base64url");
  return `${header}.${payload}.fixture`;
}
function sessionBody(id, email) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const refresh = "fixture-refresh-" + randomUUID();
  refreshTokens.set(refresh, id);
  return {
    access_token: makeToken(id, email, exp),
    refresh_token: refresh,
    expires_in: 3600,
    expires_at: exp,
    token_type: "bearer",
    user: { id, email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
  };
}
function identityFromBearer(authorizationHeader) {
  const raw = (authorizationHeader ?? "").split(" ")[1] ?? "";
  if (raw === serviceRoleKey) return "SERVICE";
  try {
    const id = JSON.parse(Buffer.from(raw.split(".")[1], "base64url").toString()).sub;
    return id || null;
  } catch {
    return null;
  }
}
async function payload(req) {
  let body = "";
  for await (const bytes of req) body += bytes;
  return body ? JSON.parse(body) : {};
}

let queries = 0;
let lastAnthropicRequest = null;

function handleFixture(req, res) {
  res.setHeader("Access-Control-Allow-Origin", edgeOrigin);
  res.setHeader("Access-Control-Allow-Headers", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
  res.setHeader("Content-Type", "application/json");
  const send = (status, data) => { res.statusCode = status; res.end(JSON.stringify(data)); };
  if (req.method === "OPTIONS") { res.statusCode = 204; res.end(); return; }
  const url = new URL(req.url, edgeOrigin);

  (async () => {
    if (url.pathname === "/__qa/state") {
      const [profiles, listings, applications, insights, reviews, interviews] = await Promise.all([
        db.query("select row_to_json(w) as row from worker_profiles w"),
        db.query("select row_to_json(w) as row from job_listings w order by created_at"),
        db.query("select row_to_json(w) as row from job_applications w order by created_at"),
        db.query("select row_to_json(w) as row from liguey_applicant_insights w order by created_at"),
        db.query("select row_to_json(w) as row from liguey_company_reviews w order by created_at"),
        db.query("select row_to_json(w) as row from liguey_interviews w order by created_at"),
      ]);
      send(200, {
        profiles: profiles.rows.map((x) => x.row), listings: listings.rows.map((x) => x.row),
        applications: applications.rows.map((x) => x.row), insights: insights.rows.map((x) => x.row),
        reviews: reviews.rows.map((x) => x.row), interviews: interviews.rows.map((x) => x.row),
        lastAnthropicRequest, queries,
      });
      return;
    }
    if (url.pathname === "/__qa/install-liguey" && req.method === "POST") {
      const body = await payload(req);
      const userId = body.userId ?? usersByEmail.get((body.email ?? "").trim().toLowerCase())?.id;
      if (!userId) { send(400, { error: "Unknown fixture user" }); return; }
      await db.exec(`insert into public.kebu_builtin_app_installs(user_id, app_key) values ('${userId}','liguey') on conflict do nothing`);
      send(200, { ok: true });
      return;
    }
    // Out of scope for this harness, same as scripts/verify-liguey-local-ui.mjs:
    // the operator employer-safety review (app/admin/employer-reviews) has its
    // own separate real admin surface. This just marks a business already
    // "approved", exactly as that pre-existing convention does.
    if (url.pathname === "/__qa/approve-employer" && req.method === "POST") {
      const { businessId } = await payload(req);
      await db.exec(`
        insert into public.business_employer_verifications(
          business_id, country_code, registry_authority, registration_number, registry_url,
          recruiter_name, office_address, status, registry_checked, recruiter_checked, office_checked,
          review_note, reviewed_at, expires_at
        ) values (
          '${businessId}', 'SN', 'Fixture Registry Authority', 'REG-${businessId.slice(0, 8)}', 'https://registry.fixture.example/REG',
          'Fixture Recruiter', '12 Fixture Street, Dakar', 'approved', true, true, true,
          'Fixture: registry and recruiter verified for the combined-journey harness.', now(), now() + interval '90 days'
        ) on conflict (business_id) do update set status='approved', registry_checked=true, recruiter_checked=true, office_checked=true, expires_at=now()+interval '90 days'
      `);
      send(200, { ok: true });
      return;
    }

    if (url.pathname.startsWith("/storage/v1/object/")) {
      if (req.method === "POST" || req.method === "PUT") { send(200, { Key: url.pathname.replace("/storage/v1/object/", "") }); return; }
      if (req.method === "GET") {
        const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
        res.setHeader("Content-Type", "image/png"); res.statusCode = 200; res.end(png); return;
      }
      send(405, { error: "Unsupported fixture storage method" }); return;
    }

    if (url.pathname === "/v1/messages" && req.method === "POST") {
      const body = await payload(req);
      lastAnthropicRequest = body;
      if (body.tool_choice && body.tool_choice.type === "tool") {
        const input = {
          summary: "Fixture-generated: strong fit based on the real applicant profile.",
          strengths: ["Matches the listed language requirement", "Has relevant informal experience"],
          questionsToAsk: ["Can you describe a recent example of this work?"],
          caution: "",
        };
        send(200, { id: "msg_fixture", type: "message", role: "assistant", model: body.model, content: [{ type: "tool_use", id: "toolu_fixture", name: body.tool_choice.name, input }], stop_reason: "tool_use", usage: { input_tokens: 10, output_tokens: 10 } });
        return;
      }
      send(200, { id: "msg_fixture", type: "message", role: "assistant", model: body.model, content: [{ type: "text", text: "Fixture chat reply." }], stop_reason: "end_turn", usage: { input_tokens: 10, output_tokens: 10 } });
      return;
    }

    // ── Real sign-up / sign-in / sign-out / user ──────────────────────────
    if (url.pathname === "/auth/v1/signup" && req.method === "POST") {
      const body = await payload(req);
      const email = (body.email ?? "").trim().toLowerCase();
      if (!email || !body.password) { send(400, { error: "invalid_request", message: "Email and password required." }); return; }
      if (usersByEmail.has(email)) {
        // Real GoTrue behavior for a duplicate signup: 200 with an empty identities array.
        const existing = usersByEmail.get(email);
        send(200, { user: { id: existing.id, email, identities: [] }, session: null });
        return;
      }
      const id = randomUUID();
      usersByEmail.set(email, { id, password: body.password, metadata: body.data ?? {} });
      await db.exec(`insert into auth.users(id, email) values ('${id}', '${email.replace(/'/g, "''")}')`);
      // Real GoTrue, with email confirmation required (the product's
      // default — confirmed by the signup page's own "needsEmailConfirm"
      // branch and its confirmation-resend UI), returns the new user with
      // no session at all until the email link is followed. Modeling that
      // here (rather than auto-issuing a session) is what makes the real
      // /login form, not an already-authenticated redirect, the very next
      // real step — exactly the journey under test.
      send(200, { id, email, aud: "authenticated", role: "authenticated", identities: [{ id: randomUUID(), user_id: id }], app_metadata: {}, user_metadata: body.data ?? {}, created_at: new Date().toISOString() });
      return;
    }
    if (url.pathname === "/auth/v1/token" && req.method === "POST") {
      const grantType = url.searchParams.get("grant_type");
      const body = await payload(req);
      if (grantType === "password") {
        const email = (body.email ?? "").trim().toLowerCase();
        const record = usersByEmail.get(email);
        if (!record || record.password !== body.password) {
          send(400, { error: "invalid_grant", error_description: "Invalid login credentials" });
          return;
        }
        send(200, sessionBody(record.id, email));
        return;
      }
      if (grantType === "refresh_token") {
        const id = refreshTokens.get(body.refresh_token);
        if (!id) { send(400, { error: "invalid_grant", error_description: "Invalid refresh token" }); return; }
        const email = [...usersByEmail.entries()].find(([, v]) => v.id === id)?.[0] ?? (id + "@example.test");
        send(200, sessionBody(id, email));
        return;
      }
      send(400, { error: "unsupported_grant_type" });
      return;
    }
    if (url.pathname === "/auth/v1/logout") { res.statusCode = 204; res.end(); return; }
    if (url.pathname === "/auth/v1/user") {
      const uid = identityFromBearer(req.headers.authorization);
      if (!uid || uid === "SERVICE") { send(401, { message: "Fixture session missing" }); return; }
      const email = [...usersByEmail.entries()].find(([, v]) => v.id === uid)?.[0] ?? (uid === fixtureApplicant ? "fixture-applicant@example.test" : uid + "@example.test");
      send(200, { id: uid, email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-10-16T12:00:00Z" });
      return;
    }

    const uid = identityFromBearer(req.headers.authorization);

    if (url.pathname.startsWith("/rest/v1/rpc/")) {
      const fn = url.pathname.slice("/rest/v1/rpc/".length);
      const args = await payload(req);
      const keys = Object.keys(args);
      const placeholders = keys.map((key, index) => `${key} := $${index + 1}`);
      const values = keys.map((key) => args[key]);
      try {
        const result = await run(uid, `select ${fn}(${placeholders.join(",")}) as result`, values);
        queries++;
        send(200, result.rows[0] ? result.rows[0].result : null);
      } catch (cause) {
        send(409, { code: cause.code ?? "fixture_error", message: cause.message });
      }
      return;
    }

    if (!url.pathname.startsWith("/rest/v1/")) { send(404, { error: "Fixture endpoint missing" }); return; }
    const table = url.pathname.slice("/rest/v1/".length);
    const config = TABLES[table];
    if (!config) {
      // A GET on a table this harness never modeled behaves like "no rows"
      // (several /api/me/* chrome widgets read-and-tolerate-empty this
      // way). A write must never silently no-op as fake success — that
      // previously masked a real crash (afrique_ids) behind a confusing
      // downstream TypeError instead of a clear "fixture gap" signal.
      if (req.method === "GET") { send(200, []); return; }
      send(503, { error: "Fixture gap: table '" + table + "' is not modeled in this harness." });
      return;
    }
    if (!uid) { send(401, { code: "42501", message: "No fixture identity" }); return; }

    const values = []; const clauses = [];
    let order = null; let limit = null;
    for (const [key, value] of url.searchParams) {
      if (key === "order") { const [col, dir] = value.split("."); order = `"${col}" ${dir === "desc" ? "desc" : "asc"}`; continue; }
      if (key === "limit") { limit = Number(value); continue; }
      if (key === "select") continue;
      if (!config.columns.includes(key)) continue;
      if (value.startsWith("eq.")) { values.push(value.slice(3)); clauses.push(`"${key}"=$${values.length}`); }
      else if (value.startsWith("ilike.")) { values.push(value.slice(6).replace(/\*/g, "%")); clauses.push(`"${key}" ilike $${values.length}`); }
      else if (value === "is.null") { clauses.push(`"${key}" is null`); }
      else if (value.startsWith("in.(") && value.endsWith(")")) {
        const items = value.slice(4, -1).split(",").filter(Boolean);
        if (!items.length) { clauses.push("false"); continue; }
        const placeholders = items.map((item) => { values.push(item); return "$" + values.length; });
        clauses.push(`"${key}" in (${placeholders.join(",")})`);
      } else throw Error("Unsupported fixture filter: " + value);
    }
    const where = clauses.length ? " where " + clauses.join(" and ") : "";
    try {
      const raw = ["POST", "PATCH"].includes(req.method) ? await payload(req) : {};
      const row = Array.isArray(raw) ? raw[0] : raw;
      const bindValue = (key, value) => (config.json.has(key) ? JSON.stringify(value) : value);
      let sql;
      if (req.method === "GET") {
        sql = `select row_to_json(w) as row from ${table} w${where}${order ? " order by " + order : ""}${limit ? " limit " + limit : ""}`;
      } else if (req.method === "POST") {
        const keys = Object.keys(row);
        if (!keys.length || keys.some((key) => !config.columns.includes(key))) throw Error("Invalid fixture columns for " + table);
        const vals = keys.map((key) => { values.push(bindValue(key, row[key])); return "$" + values.length + (config.json.has(key) ? "::jsonb" : ""); });
        sql = `insert into ${table}(${keys.map((key) => '"' + key + '"').join(",")}) values(${vals.join(",")}) returning row_to_json(${table}) as row`;
      } else if (req.method === "PATCH") {
        const keys = Object.keys(row);
        if (!keys.length || keys.some((key) => !config.columns.includes(key))) throw Error("Invalid fixture columns for " + table);
        const patch = keys.map((key) => { values.push(bindValue(key, row[key])); return `"${key}"=$${values.length}${config.json.has(key) ? "::jsonb" : ""}`; });
        sql = `update ${table} set ${patch.join(",")}${where} returning row_to_json(${table}) as row`;
      } else if (req.method === "DELETE") {
        sql = `delete from ${table}${where} returning row_to_json(${table}) as row`;
      } else { send(405, { error: "Unsupported fixture method" }); return; }

      const result = await run(uid, sql, values); queries++;
      const rows = result.rows.map((x) => x.row);
      if ((req.headers.accept ?? "").includes("object+json")) {
        if (rows.length !== 1) { send(406, { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned", details: `The result contains ${rows.length} rows` }); return; }
        send(200, rows[0]); return;
      }
      send(req.method === "POST" ? 201 : 200, rows);
    } catch (cause) {
      console.error("FIXTURE_REST_ERROR", table, req.method, cause.code, cause.message);
      send(cause.code === "23505" ? 409 : cause.message?.includes("row-level security") ? 403 : 400, { code: cause.code ?? "fixture_error", message: cause.message });
    }
  })().catch((cause) => send(500, { error: String(cause?.message ?? cause) }));
}

// ── Same-origin edge server: fixture endpoints here, everything else
// proxied to the real `next dev` process (see file header for why). ──────
const edgeServer = createServer((req, res) => {
  if (/^\/(auth|rest|storage)\/v1\//.test(req.url) || /^\/v1\/messages/.test(req.url) || /^\/__qa\//.test(req.url)) {
    handleFixture(req, res);
    return;
  }
  const proxied = httpRequest(
    { host: "127.0.0.1", port: NEXT_PORT, path: req.url, method: req.method, headers: req.headers },
    (proxyRes) => { res.writeHead(proxyRes.statusCode, proxyRes.headers); proxyRes.pipe(res); },
  );
  proxied.on("error", (err) => { res.writeHead(502); res.end("Upstream unavailable: " + err.message); });
  req.pipe(proxied);
});
edgeServer.on("upgrade", (req, clientSocket, head) => {
  const upstream = netConnect(NEXT_PORT, "127.0.0.1", () => {
    upstream.write(`${req.method} ${req.url} HTTP/1.1\r\n` + Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`).join("\r\n") + "\r\n\r\n");
    upstream.write(head);
    upstream.pipe(clientSocket);
    clientSocket.pipe(upstream);
  });
  upstream.on("error", () => clientSocket.destroy());
  clientSocket.on("error", () => upstream.destroy());
});
await new Promise((done) => edgeServer.listen(EDGE_PORT, "127.0.0.1", done));

const temp = mkdtempSync(join(tmpdir(), "kebu-e2e-journeys-config-"));
const config = join(temp, "playwright.config.mjs");
const grep = process.env.KEBU_E2E_UI_GREP;
writeFileSync(config, `import{defineConfig}from${JSON.stringify(join(root, "node_modules/playwright/test.mjs"))};export default defineConfig({testDir:${JSON.stringify(join(root, "tests/platform"))},testMatch:"e2e-liguey-journeys.local.spec.ts",workers:1,retries:0,maxFailures:1,timeout:180000,expect:{timeout:20000},reporter:[["list"],["json",{outputFile:${JSON.stringify(join(output, "results.json"))}}]],outputDir:${JSON.stringify(join(output, "traces"))},use:{actionTimeout:45000,navigationTimeout:45000,baseURL:${JSON.stringify(edgeOrigin)},viewport:{width:1440,height:1000},screenshot:"on",launchOptions:{executablePath:${JSON.stringify(chromium)},args:["--no-sandbox","--disable-gpu","--disable-dev-shm-usage","--no-zygote"]}}});`);

const env = {
  ...process.env,
  NEXT_PUBLIC_SUPABASE_URL: edgeOrigin,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "isolated-local-fixture",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
  SUPABASE_SERVICE_ROLE_KEY: serviceRoleKey,
  SUPABASE_SECRET_KEY: "",
  SUPABASE_URL: "",
  DATABASE_URL: "",
  ANTHROPIC_API_KEY: "fixture-anthropic-key",
  ANTHROPIC_BASE_URL: edgeOrigin,
  NEXT_PUBLIC_APP_URL: edgeOrigin,
  VERCEL_ENV: "",
  // lib/live/app-access.ts's ligueyEnabled() gates every /liguey/* page/route
  // on this (plus a real schema-readiness check) regardless of this harness.
  KEBU_LIGUEY_QA: "true",
  KEBU_E2E_SHOT_DIR: process.env.KEBU_E2E_SHOT_DIR ?? "",
};
rmSync(join(root, ".next/dev"), { recursive: true, force: true });

async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise((done) => {
    const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
    child.once("close", () => { clearTimeout(timer); done(); });
    child.kill();
  });
}

let server, tests;
try {
  const log = createWriteStream(join(output, "server.log"));
  server = spawn(process.execPath, [join(root, "node_modules/next/dist/bin/next"), "dev", "--hostname", "127.0.0.1", "--port", String(NEXT_PORT)], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
  server.stdout.pipe(log); server.stderr.pipe(log);
  await new Promise((done, fail) => {
    const timer = setTimeout(() => fail(Error("Startup timeout")), 40000);
    server.stdout.on("data", (bytes) => { if (bytes.toString().includes("Ready")) { clearTimeout(timer); done(); } });
    server.on("exit", (code) => fail(Error("Server exit " + code)));
  });
  // Pre-compile every real route this suite visits (first touch of a Next
  // dev route is a slow cold compile that can starve a timed UI action and
  // produce flaky "element not found" failures that have nothing to do
  // with the product). Warming them up first, outside the timed test run,
  // keeps failures meaningful.
  for (const path of ["/", "/signup", "/login", "/dashboard", "/business/register", "/business/name-check", "/liguey", "/liguey/profile", "/liguey/discover", "/liguey/applications", "/liguey/interviews", "/api/businesses/country-modules?country=SN"]) {
    await new Promise((done) => {
      const req = httpRequest({ host: "127.0.0.1", port: NEXT_PORT, path, method: "GET" }, (res) => { res.resume(); res.on("end", done); });
      req.on("error", done);
      req.end();
    });
  }
  tests = spawn(process.execPath, [join(root, "node_modules/playwright/cli.js"), "test", "--config", config, ...(grep ? ["--grep", grep] : [])], { cwd: root, env, stdio: "inherit" });
  const code = await new Promise((done) => tests.on("exit", done));
  const report = JSON.parse(readFileSync(join(output, "results.json"), "utf8"));
  const receipt = { ...report.stats, sqlQueries: queries };
  writeFileSync(join(output, "verification.json"), JSON.stringify(receipt, null, 2));
  console.log("E2E_JOURNEYS_UI_RESULT", JSON.stringify(receipt));
  console.log("E2E_JOURNEYS_OUTPUT_DIR", output);
  if (code !== 0 || report.stats.unexpected) throw Error("Combined-journey browser gate failed");
} finally {
  await stopChild(tests); await stopChild(server);
  await new Promise((done) => edgeServer.close(done));
  await db.close();
  rmSync(temp, { recursive: true, force: true });
}
