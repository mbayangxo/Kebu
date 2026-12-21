import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

const { submit, poll, result, upload } = vi.hoisted(() => ({
  submit: vi.fn(), poll: vi.fn(), result: vi.fn(), upload: vi.fn(),
}));
vi.mock("@fal-ai/client", () => ({
  createFalClient: () => ({ queue: { submit, status: poll, result }, storage: { upload } }),
}));

import { pollStudioMedia, studioMediaConfig, studioResultUrl, studioSourceImage, submitStudioMedia } from "@/lib/studio/fal-media";

afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

describe("Studio AI media provider", () => {
  it("requires a server key, an approved account and a bounded daily limit", () => {
    vi.stubEnv("FAL_KEY", "test");
    vi.stubEnv("KEBU_AI_MEDIA_OWNER_IDS", "approved");
    vi.stubEnv("KEBU_AI_MEDIA_DAILY_LIMIT", "3");
    expect(studioMediaConfig("approved")?.limit).toBe(3);
    expect(studioMediaConfig("other")).toBeNull();
    vi.stubEnv("KEBU_AI_MEDIA_DAILY_LIMIT", "31");
    expect(studioMediaConfig("approved")).toBeNull();
  });

  it("uses the configured video model and disables provider retry", async () => {
    const id = "11111111-1111-4111-8111-111111111111";
    submit.mockResolvedValue({ request_id: id });
    await expect(submitStudioMedia("test", "video", "Cabin fly-through")).resolves.toBe(id);
    expect(submit).toHaveBeenCalledWith("fal-ai/minimax/video-01", expect.objectContaining({
      input: { prompt: "Cabin fly-through" }, headers: { "X-Fal-No-Retry": "1" },
    }));
  });

  it("only sends an uploaded reference image to the 3D model", async () => {
    const image = studioSourceImage("data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==");
    upload.mockResolvedValue("https://v3b.fal.media/files/reference.png");
    submit.mockResolvedValue({ request_id: "11111111-1111-4111-8111-111111111111" });
    await submitStudioMedia("test", "model", "", image);
    expect(upload).toHaveBeenCalledWith(image);
    expect(submit).toHaveBeenCalledWith("fal-ai/trellis-2", expect.objectContaining({
      input: expect.objectContaining({ image_url: "https://v3b.fal.media/files/reference.png", resolution: 512 }),
    }));
    expect(() => studioSourceImage("data:image/jpeg;base64,iVBORw0KGgoAAAANSUhEUg==")).toThrow();
  });

  it("uses the provider result only after completion and rejects foreign media URLs", async () => {
    poll.mockResolvedValueOnce({ status: "IN_PROGRESS" }).mockResolvedValueOnce({ status: "COMPLETED" });
    result.mockResolvedValue({ data: { video: { url: "https://fal.media/files/look.mp4" } } });
    await expect(pollStudioMedia("test", "video", "mock")).resolves.toEqual({ state: "running" });
    expect(result).not.toHaveBeenCalled();
    await expect(pollStudioMedia("test", "video", "mock")).resolves.toEqual({
      state: "succeeded", result_url: "https://fal.media/files/look.mp4",
    });
    expect(() => studioResultUrl("model", { model_glb: { url: "https://fal.media.example.test/model.glb" } })).toThrow();
    expect(() => studioResultUrl("image", { images: [{ url: "http://fal.media/sample.jpg" }] })).toThrow();
  });
});
