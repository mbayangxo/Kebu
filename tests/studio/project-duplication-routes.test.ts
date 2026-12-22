import { beforeEach, describe, expect, it, vi } from "vitest";
const auth = vi.hoisted(() => vi.fn());
vi.mock("@/lib/create/auth", () => ({ requireUser: auth }));
const workspaceScope = vi.hoisted(() => vi.fn());
vi.mock("@/lib/account/server-workspace", () => ({ loadActiveWorkspaceScope: workspaceScope }));

import { POST as duplicateVideo } from "@/app/api/studio/video/[id]/duplicate/route";
import { POST as duplicateCampaign } from "@/app/api/studio/campaigns/[id]/duplicate/route";
import { DELETE as deleteCampaign } from "@/app/api/studio/campaigns/[id]/route";

const userId = "11111111-1111-4111-8111-111111111111";
const businessId = "22222222-2222-4222-8222-222222222222";
const videoId = "33333333-3333-4333-8333-333333333333";
const campaignId = "44444444-4444-4444-8444-444444444444";

function chain(result: { data: unknown; error: unknown }) {
  const builder: Record<string, unknown> = {};
  const self = () => builder;
  builder.select = vi.fn(self);
  builder.eq = vi.fn(self);
  builder.is = vi.fn(self);
  builder.order = vi.fn(self);
  builder.limit = vi.fn(self);
  builder.insert = vi.fn(self);
  builder.update = vi.fn(self);
  builder.delete = vi.fn(self);
  builder.maybeSingle = vi.fn().mockResolvedValue(result);
  builder.single = vi.fn().mockResolvedValue(result);
  builder.then = (resolve: (v: unknown) => unknown) => resolve(result);
  return builder;
}

function request(url: string, method = "POST") {
  return new Request(url, { method, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  vi.clearAllMocks();
  workspaceScope.mockResolvedValue({ mode: "personal", activeBusinessId: null, role: null });
});

describe("video project duplication — POST /api/studio/video/[id]/duplicate", () => {
  const sourceRow = {
    title: "Launch reel", width: 1080, height: 1920, frame_rate: 30, edit_mode: "full_timeline",
    composition: { version: 1, width: 1080, height: 1920, frameRate: 30, editMode: "full_timeline" },
    business_id: null, source_design_id: null,
  };
  const copyRow = { id: "copy-1", title: "Launch reel copy", width: 1080, height: 1920, frame_rate: 30, edit_mode: "full_timeline", business_id: null, source_design_id: null, updated_at: "2026-12-21T00:00:00Z" };

  it("copies the source composition into a new owned project", async () => {
    const from = vi.fn((table: string) => {
      if (table === "studio_video_projects") {
        return {
          ...chain({ data: sourceRow, error: null }),
          insert: vi.fn((payload: Record<string, unknown>) => {
            expect(payload.owner_id).toBe(userId);
            expect(payload.title).toBe("Launch reel copy");
            expect(payload.width).toBe(1080);
            return chain({ data: copyRow, error: null });
          }),
        };
      }
      return chain({ data: null, error: null });
    });
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await duplicateVideo(request(`https://kebu.test/api/studio/video/${videoId}/duplicate`), {
      params: Promise.resolve({ id: videoId }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.project.id).toBe("copy-1");
    expect(body.project.title).toBe("Launch reel copy");
  });

  it("404s when the source project isn't visible in the active workspace", async () => {
    const from = vi.fn(() => chain({ data: null, error: null }));
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await duplicateVideo(request(`https://kebu.test/api/studio/video/${videoId}/duplicate`), {
      params: Promise.resolve({ id: videoId }),
    });
    expect(res.status).toBe(404);
  });

  it("surfaces a clear 503 when migration 075 hasn't been applied yet", async () => {
    const from = vi.fn(() => chain({ data: null, error: { message: 'relation "studio_video_projects" does not exist' } }));
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await duplicateVideo(request(`https://kebu.test/api/studio/video/${videoId}/duplicate`), {
      params: Promise.resolve({ id: videoId }),
    });
    expect(res.status).toBe(503);
  });
});

describe("campaign duplication — POST /api/studio/campaigns/[id]/duplicate", () => {
  const sourceRow = {
    id: campaignId, owner_id: "other-owner", business_id: businessId, brand_kit_id: null,
    title: "Q1 launch", brief: "Brief", goal: "Goal", status: "launched",
    mood: { direction: "", keywords: [], moodboardNotes: "" },
    design_ids: ["d1", "d2"], video_project_ids: ["v1"],
    meta: { needsAssetRefresh: true }, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-02T00:00:00Z",
  };
  const copyRow = { ...sourceRow, id: "copy-camp", owner_id: userId, title: "Q1 launch copy", status: "draft", meta: {} };

  it("copies the brief/mood/references but resets status to draft and clears meta", async () => {
    workspaceScope.mockResolvedValue({ mode: "business", activeBusinessId: businessId, role: "creative" });
    const from = vi.fn(() => ({
      ...chain({ data: sourceRow, error: null }),
      insert: vi.fn((payload: Record<string, unknown>) => {
        expect(payload.owner_id).toBe(userId);
        expect(payload.business_id).toBe(businessId);
        expect(payload.status).toBe("draft");
        expect(payload.meta).toEqual({});
        expect(payload.design_ids).toEqual(["d1", "d2"]);
        expect(payload.video_project_ids).toEqual(["v1"]);
        return chain({ data: copyRow, error: null });
      }),
    }));
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await duplicateCampaign(request(`https://kebu.test/api/studio/campaigns/${campaignId}/duplicate`), {
      params: Promise.resolve({ id: campaignId }),
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.campaign.status).toBe("draft");
    expect(body.campaign.meta).toEqual({});
    expect(body.campaign.design_ids).toEqual(["d1", "d2"]);
  });

  it("404s when the campaign isn't visible in the active workspace", async () => {
    const from = vi.fn(() => chain({ data: null, error: null }));
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await duplicateCampaign(request(`https://kebu.test/api/studio/campaigns/${campaignId}/duplicate`), {
      params: Promise.resolve({ id: campaignId }),
    });
    expect(res.status).toBe(404);
  });
});

describe("campaign deletion — DELETE /api/studio/campaigns/[id]", () => {
  it("deletes scoped to the active workspace and relies on RLS for role enforcement", async () => {
    const builder = chain({ data: null, error: null });
    const from = vi.fn(() => builder);
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await deleteCampaign(request(`https://kebu.test/api/studio/campaigns/${campaignId}`, "DELETE"), {
      params: Promise.resolve({ id: campaignId }),
    });
    expect(res.status).toBe(200);
    expect(builder.delete).toHaveBeenCalled();
    expect(builder.is).toHaveBeenCalledWith("business_id", null);
  });

  it("surfaces a 500 when the delete itself errors", async () => {
    const from = vi.fn(() => chain({ data: null, error: { message: "boom" } }));
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await deleteCampaign(request(`https://kebu.test/api/studio/campaigns/${campaignId}`, "DELETE"), {
      params: Promise.resolve({ id: campaignId }),
    });
    expect(res.status).toBe(500);
  });
});
