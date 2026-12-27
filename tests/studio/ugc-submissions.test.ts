import { describe, expect, it, vi } from "vitest";
import {
  createUgcSubmission,
  listMyUgcSubmissions,
  listUgcSubmissionsForCampaign,
  reviewUgcSubmission,
  ugcSubmissionInputSchema,
  UGC_CONSENT_STATEMENT,
} from "@/lib/studio/ugc-submissions";

const ownerId = "11111111-1111-4111-8111-111111111111";
const submitterId = "22222222-2222-4222-8222-222222222222";
const campaignId = "33333333-3333-4333-8333-333333333333";
const submissionId = "44444444-4444-4444-8444-444444444444";

function makeSupabase(responses: Record<string, Array<{ data: unknown; error: unknown }>>) {
  const cursors: Record<string, number> = {};
  function chainFor(table: string) {
    const builder: Record<string, unknown> = {};
    const self = () => builder;
    builder.select = vi.fn(self);
    builder.eq = vi.fn(self);
    builder.order = vi.fn(self);
    builder.insert = vi.fn(self);
    builder.update = vi.fn(self);
    const resolve = () => {
      const queue = responses[table] ?? [];
      const i = cursors[table] ?? 0;
      cursors[table] = i + 1;
      return queue[i] ?? { data: null, error: null };
    };
    builder.maybeSingle = vi.fn(() => Promise.resolve(resolve()));
    builder.single = vi.fn(() => Promise.resolve(resolve()));
    // The query builder itself is awaitable in real supabase-js when no .single()/.maybeSingle()
    // follows (a plain list query) — make this mock thenable too, or `await supabase.from(...)...`
    // resolves to the builder object itself instead of the queued response.
    builder.then = (resolveFn: (v: { data: unknown; error: unknown }) => unknown) => Promise.resolve(resolve()).then(resolveFn);
    return builder;
  }
  return { from: vi.fn((table: string) => chainFor(table)) } as unknown as import("@supabase/supabase-js").SupabaseClient;
}

describe("ugcSubmissionInputSchema", () => {
  it("requires real consent text — not optional, not defaulted", () => {
    expect(
      ugcSubmissionInputSchema.safeParse({
        campaignId,
        mediaUrl: "https://example.com/a.jpg",
        mediaKind: "image",
        consentText: "",
      }).success,
    ).toBe(false);
    expect(
      ugcSubmissionInputSchema.safeParse({
        campaignId,
        mediaUrl: "https://example.com/a.jpg",
        mediaKind: "image",
        consentText: UGC_CONSENT_STATEMENT,
      }).success,
    ).toBe(true);
  });

  it("rejects an unsafe (non-https) media URL", () => {
    expect(
      ugcSubmissionInputSchema.safeParse({
        campaignId,
        mediaUrl: "javascript:alert(1)",
        mediaKind: "image",
        consentText: UGC_CONSENT_STATEMENT,
      }).success,
    ).toBe(false);
  });
});

describe("createUgcSubmission", () => {
  it("looks up the real campaign's owner/business, never trusting a caller-supplied ownership claim", async () => {
    const supabase = makeSupabase({
      studio_campaign_projects: [{ data: { id: campaignId, owner_id: ownerId, business_id: null }, error: null }],
      studio_ugc_submissions: [{ data: { id: submissionId, owner_id: ownerId, campaign_id: campaignId, submitter_user_id: submitterId, status: "pending" }, error: null }],
    });
    const result = await createUgcSubmission(supabase, submitterId, {
      campaignId,
      submitterName: "Aïssatou",
      submitterContact: "",
      mediaUrl: "https://example.com/a.jpg",
      mediaKind: "image",
      consentText: UGC_CONSENT_STATEMENT,
    });
    expect(result.ok).toBe(true);
  });

  it("refuses a business submitting its own content as UGC (submitter === owner)", async () => {
    const supabase = makeSupabase({
      studio_campaign_projects: [{ data: { id: campaignId, owner_id: ownerId, business_id: null }, error: null }],
    });
    const result = await createUgcSubmission(supabase, ownerId, {
      campaignId,
      submitterName: "",
      submitterContact: "",
      mediaUrl: "https://example.com/a.jpg",
      mediaKind: "image",
      consentText: UGC_CONSENT_STATEMENT,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(400);
  });

  it("returns 404 for a campaign that doesn't exist", async () => {
    const supabase = makeSupabase({ studio_campaign_projects: [{ data: null, error: null }] });
    const result = await createUgcSubmission(supabase, submitterId, {
      campaignId,
      submitterName: "",
      submitterContact: "",
      mediaUrl: "https://example.com/a.jpg",
      mediaKind: "image",
      consentText: UGC_CONSENT_STATEMENT,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(404);
  });
});

describe("reviewUgcSubmission", () => {
  it("approves a submission the reviewer genuinely owns", async () => {
    const supabase = makeSupabase({
      studio_ugc_submissions: [
        { data: { id: submissionId, owner_id: ownerId, campaign_id: campaignId, status: "pending" }, error: null },
        { data: { id: submissionId, owner_id: ownerId, campaign_id: campaignId, status: "approved" }, error: null },
      ],
    });
    const result = await reviewUgcSubmission(supabase, ownerId, submissionId, "approve");
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.item.status).toBe("approved");
  });

  it("refuses to review a submission the caller doesn't own — never trusts a client-supplied ownership claim", async () => {
    const supabase = makeSupabase({
      studio_ugc_submissions: [{ data: { id: submissionId, owner_id: ownerId, campaign_id: campaignId, status: "pending" }, error: null }],
    });
    const result = await reviewUgcSubmission(supabase, "55555555-5555-4555-8555-555555555555", submissionId, "approve");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(403);
  });

  it("refuses when the submission doesn't belong to the expected campaign (URL/body mismatch)", async () => {
    const supabase = makeSupabase({
      studio_ugc_submissions: [{ data: { id: submissionId, owner_id: ownerId, campaign_id: campaignId, status: "pending" }, error: null }],
    });
    const result = await reviewUgcSubmission(supabase, ownerId, submissionId, "approve", undefined, "66666666-6666-4666-8666-666666666666");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(404);
  });

  it("returns 404 for a submission that doesn't exist", async () => {
    const supabase = makeSupabase({ studio_ugc_submissions: [{ data: null, error: null }] });
    const result = await reviewUgcSubmission(supabase, ownerId, submissionId, "reject");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(404);
  });
});

describe("listUgcSubmissionsForCampaign / listMyUgcSubmissions", () => {
  it("both return a real items array shaped for their own caller", async () => {
    const supabase = makeSupabase({ studio_ugc_submissions: [{ data: [{ id: submissionId }], error: null }] });
    const forCampaign = await listUgcSubmissionsForCampaign(supabase, campaignId);
    expect(forCampaign.ok).toBe(true);
    if (forCampaign.ok) expect(forCampaign.items).toHaveLength(1);

    const supabase2 = makeSupabase({ studio_ugc_submissions: [{ data: [{ id: submissionId }], error: null }] });
    const mine = await listMyUgcSubmissions(supabase2, submitterId);
    expect(mine.ok).toBe(true);
    if (mine.ok) expect(mine.items).toHaveLength(1);
  });
});
