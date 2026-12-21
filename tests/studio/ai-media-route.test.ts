import { beforeEach, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  user: vi.fn(), service: vi.fn(), config: vi.fn(), submit: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: () => ({ auth: { getUser: mocks.user } }) }));
vi.mock("@/lib/opportunity/admin", () => ({ createServiceClient: mocks.service }));
vi.mock("@/lib/studio/fal-media", async (original) => ({
  ...await original<typeof import("@/lib/studio/fal-media")>(),
  studioMediaConfig: mocks.config, submitStudioMedia: mocks.submit,
}));
import { POST } from "@/app/api/studio/media-generation/route";

const owner = "11111111-1111-4111-8111-111111111111";
const job = "22222222-2222-4222-8222-222222222222";
const post = () => new Request("https://kebu.example.test/api/studio/media-generation", {
  method: "POST",
  headers: { host: "kebu.example.test", origin: "https://kebu.example.test" },
  body: JSON.stringify({ key: job, kind: "video", prompt: "A walnut cabin in soft light" }),
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.user.mockResolvedValue({ data: { user: { id: owner } } });
  mocks.config.mockReturnValue({ credentials: "fixture", limit: 3 });
});

it("blocks requests without a signed-in account or owner activation", async () => {
  mocks.user.mockResolvedValueOnce({ data: { user: null } });
  expect((await POST(post()))?.status).toBe(401);
  mocks.config.mockReturnValueOnce(null);
  expect((await POST(post()))?.status).toBe(503);
  expect(mocks.service).not.toHaveBeenCalled();
  expect(mocks.submit).not.toHaveBeenCalled();
});

it("returns the original ID without issuing a second provider request", async () => {
  const rpc = vi.fn(() => ({ single: async () => ({ data: { job_id: job, is_new: false } }) }));
  mocks.service.mockReturnValue({ rpc });
  const response = await POST(post());
  expect(response?.status).toBe(202);
  expect(await response?.json()).toEqual({ id: job });
  expect(rpc).toHaveBeenCalledWith("reserve_studio_ai_media_job", expect.objectContaining({ p_owner: owner }));
  expect(mocks.submit).not.toHaveBeenCalled();
});

it("records an unconfirmed submission without ever issuing an automatic retry", async () => {
  const update = vi.fn(() => ({ eq: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }) }));
  mocks.service.mockReturnValue({
    rpc: () => ({ single: async () => ({ data: { job_id: job, is_new: true } }) }),
    from: () => ({ update }),
  });
  mocks.submit.mockRejectedValueOnce(new Error("provider timeout"));
  expect((await POST(post()))?.status).toBe(202);
  expect(mocks.submit).toHaveBeenCalledTimes(1);
  expect(update).toHaveBeenCalledWith({ state: "uncertain" });
});
