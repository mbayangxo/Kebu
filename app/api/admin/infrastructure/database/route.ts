import { NextResponse } from "next/server";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { createServiceClient } from "@/lib/opportunity/admin";
import { assertAdminCookie } from "@/lib/admin/assert-admin-cookie";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

/**
 * Database and Services — honest status of the connected Supabase project
 * this app instance is running against, plus real migration-file counts from
 * the repo. Does NOT attempt to reach JOKKO's or Kebu-QA's Supabase projects
 * directly (JOKKO payment code is explicitly out of scope for this console;
 * Kebu-QA is paused per owner instruction and its credentials are not
 * expected to be configured here) — those are reported as documented facts
 * from docs/audits/KEBU_QA_ENVIRONMENT_REQUIREMENTS.md and
 * docs/decisions/2026-12-16-joko-live-activation-plan.md, not live-probed.
 */

const CORE_TABLES = [
  "businesses",
  "projects",
  "deployments",
  "site_domains",
  "business_members",
  "project_members",
  "shop_orders",
  "help_requests",
  "platform_cron_runs",
  "security_events",
] as const;

function countMigrations(): { canonical: number; archived: number } {
  let canonical = 0;
  let archived = 0;
  try {
    canonical = readdirSync(join(process.cwd(), "supabase", "migrations")).filter((f) => f.endsWith(".sql")).length;
  } catch {
    canonical = 0;
  }
  try {
    archived = readdirSync(join(process.cwd(), "supabase", "migrations_archive", "legacy")).filter((f) =>
      f.endsWith(".sql"),
    ).length;
  } catch {
    archived = 0;
  }
  return { canonical, archived };
}

export async function GET(req: Request) {
  if (!(await assertAdminCookie(req))) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const supabase = createServiceClient();
  const migrations = countMigrations();

  const tableStatus: Record<string, { reachable: boolean; approxCount: number | null; error?: string }> = {};
  if (supabase) {
    await Promise.all(
      CORE_TABLES.map(async (table) => {
        const { count, error } = await supabase.from(table).select("id", { count: "exact", head: true });
        tableStatus[table] = {
          reachable: !error,
          approxCount: error ? null : (count ?? 0),
          error: error ? sanitizeApiError(error.message) : undefined,
        };
      }),
    );
  }

  return NextResponse.json({
    generatedAt: new Date().toISOString(),
    connectedProject: {
      configured: Boolean(supabase),
      url: process.env.NEXT_PUBLIC_SUPABASE_URL ? process.env.NEXT_PUBLIC_SUPABASE_URL.replace(/^https?:\/\//, "") : null,
      note: supabase
        ? "This is the Supabase project this running app instance is actually connected to (NEXT_PUBLIC_SUPABASE_URL) — read live below, not assumed."
        : "SUPABASE_SERVICE_ROLE_KEY / NEXT_PUBLIC_SUPABASE_URL not configured in this environment — nothing below is live.",
    },
    migrations,
    coreTables: tableStatus,
    hostedProjectRoster: {
      kebuProduction: { role: "production", status: "active", note: "Serves the live app; this console does not probe it directly for JOKKO/payment safety reasons." },
      jokkoSandbox: { role: "payment sandbox (JOKKO)", status: "active", note: "Must remain active per owner instruction — this console never touches JOKKO payment code or credentials (lib/shop/*, app/api/webhooks/* are explicitly out of scope)." },
      kebuQa: { role: "QA / hosted acceptance", status: "paused", note: "Paused because the current Supabase allowance supports only two active hosted projects at once (production + JOKKO sandbox). See docs/audits/KEBU_QA_ENVIRONMENT_REQUIREMENTS.md for exactly which env vars/migrations it needs once resumed." },
    },
    notes: [
      `Canonical migrations: ${migrations.canonical} files in supabase/migrations/. Archived/legacy: ${migrations.archived} files in supabase/migrations_archive/legacy/ (already-applied base schema, kept for history/replay, not re-applied).`,
      "coreTables counts come from a live `select(count: exact, head: true)` against the connected project's service-role client — real numbers, or an honest reachable:false with the real Postgres error if a table/migration is missing.",
      "This console intentionally does not attempt to open a second Supabase client for Kebu-QA or JOKKO — doing so would require their service-role credentials here, which this session was not given and should not request for a read-only ops dashboard.",
    ],
  });
}
