import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setupKebuTodayDatabase } from "./kebu-today-fixture";
import { supabaseOverPg } from "../business/pg-supabase-shim";
import { loadKebuToday } from "@/lib/home/kebu-today";

const root = process.env.KEBU_LOCAL_PGLITE_ROOT;

type PgliteLike = {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
  exec: (sql: string) => Promise<unknown>;
  close: () => Promise<void>;
};

/**
 * Real-SQL regression for the "Kebu Today" dashboard widget
 * (lib/home/kebu-today.ts) — run against a real Postgres engine (PGlite),
 * same convention as tests/business/store-onboarding.local.test.ts. Covers
 * the three real signals and the honesty rules around them: a draft/
 * private/shop-closed project never counts as a "new store"; an unreviewed
 * employer's listing never counts as "trending"; a withdrawn application
 * never inflates a count; and an expired opportunity is excluded.
 */
describe.skipIf(!root)("Kebu Today trending widget — real cross-tenant aggregation", () => {
  let db: PgliteLike;

  beforeAll(async () => {
    const { PGlite } = await import(pathToFileURL(resolve(root!, "dist/index.js")).href);
    db = new PGlite();
    await setupKebuTodayDatabase(db);
  });

  afterAll(async () => {
    await db.close();
  });

  it("surfaces only genuinely open, published Kebu Shop storefronts", async () => {
    const admin = supabaseOverPg(db);

    await db.exec(`
      insert into public.projects(title, project_type, status, subdomain, category, site_visibility, seo, published_at)
      values
        ('Awa Fashion', 'website', 'published', 'awa-fashion', 'fashion', 'public',
          '{"commerce":{"shopOpened":true}}'::jsonb, now() - interval '1 hour'),
        ('Draft Boutique', 'website', 'draft', 'draft-boutique', 'fashion', 'public',
          '{"commerce":{"shopOpened":true}}'::jsonb, null),
        ('Private Store', 'website', 'published', 'private-store', 'retail', 'private',
          '{"commerce":{"shopOpened":true}}'::jsonb, now() - interval '2 hours'),
        ('Shop Not Opened', 'website', 'published', 'shop-not-opened', 'retail', 'public',
          '{"commerce":{"shopOpened":false}}'::jsonb, now() - interval '3 hours');
    `);

    const result = await loadKebuToday(admin);

    expect(result.shops).toHaveLength(1);
    expect(result.shops[0]!.title).toBe("Awa Fashion");
    expect(result.shops[0]!.href).toBe("/sites/awa-fashion");
  });

  it("ranks Liguey listings by real, non-withdrawn application counts — reviewed employers only", async () => {
    const admin = supabaseOverPg(db);

    const reviewed = await db.query(`insert into public.businesses(legal_name, trading_name) values ('Chez Awa SARL', 'Chez Awa') returning id`);
    const reviewedBizId = reviewed.rows[0]!.id as string;
    const unreviewed = await db.query(`insert into public.businesses(legal_name, trading_name) values ('Shady Corp', null) returning id`);
    const unreviewedBizId = unreviewed.rows[0]!.id as string;

    await db.exec(`
      insert into public.business_employer_verifications(business_id, status, registry_checked, recruiter_checked, expires_at)
      values ('${reviewedBizId}', 'approved', true, true, now() + interval '30 days');
    `);
    // unreviewedBizId deliberately has no verification row at all.

    const popular = await db.query(
      `insert into public.job_listings(business_id, public_id, title, employment_type, status) values ('${reviewedBizId}', 'job-popular', 'Popular shop assistant', 'full_time', 'published') returning id`,
    );
    const popularId = popular.rows[0]!.id as string;
    const quiet = await db.query(
      `insert into public.job_listings(business_id, public_id, title, employment_type, status) values ('${reviewedBizId}', 'job-quiet', 'Quiet role', 'full_time', 'published') returning id`,
    );
    const quietId = quiet.rows[0]!.id as string;
    await db.query(
      `insert into public.job_listings(business_id, public_id, title, employment_type, status) values ('${unreviewedBizId}', 'job-unreviewed', 'Unreviewed employer role', 'full_time', 'published')`,
    );

    const applicant = async () => (await db.query(`insert into auth.users default values returning id`)).rows[0]!.id as string;
    const a1 = await applicant();
    const a2 = await applicant();
    const a3 = await applicant();
    const a4 = await applicant();

    await db.exec(`
      insert into public.job_applications(listing_id, business_id, applicant_user_id, status) values
        ('${popularId}', '${reviewedBizId}', '${a1}', 'submitted'),
        ('${popularId}', '${reviewedBizId}', '${a2}', 'reviewed'),
        ('${popularId}', '${reviewedBizId}', '${a3}', 'withdrawn'),
        ('${quietId}', '${reviewedBizId}', '${a4}', 'submitted');
    `);

    const result = await loadKebuToday(admin);

    expect(result.jobsBasis).toBe("applications");
    expect(result.jobs.map((j) => j.publicId)).toEqual(["job-popular", "job-quiet"]);
    expect(result.jobs[0]!.applicationCount).toBe(2); // withdrawn one excluded
    expect(result.jobs[0]!.employerName).toBe("Chez Awa");
    expect(result.jobs.some((j) => j.publicId === "job-unreviewed")).toBe(false);
  });

  it("excludes expired opportunities and orders the rest by recency", async () => {
    const admin = supabaseOverPg(db);

    await db.exec(`
      insert into public.opportunities(id, title, country, type, verified_status, created_at) values
        ('opp-older-grant', 'Older grant', 'Senegal', 'Grant', 'verified', now() - interval '2 days'),
        ('opp-newer-tender', 'Newer tender', 'Ghana', 'Tender', 'needs_review', now() - interval '1 hour'),
        ('opp-expired-fellowship', 'Expired fellowship', 'Kenya', 'Fellowship', 'expired', now());
    `);

    const result = await loadKebuToday(admin);

    expect(result.opportunities.map((o) => o.title)).toEqual(["Newer tender", "Older grant"]);
  });
});
