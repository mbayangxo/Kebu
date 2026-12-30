import { expect, it, vi } from "vitest";
import fixture from "../fixtures/studio-two-clip-composition.json";
import { studioCompositionSchema } from "@/lib/studio/composition";
import { mergeTimeline, timelineContext, timelinePatch } from "@/lib/yande/timeline-edit";
import { POST } from "@/app/api/studio/timeline-edit-suggestion/route";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  auth: vi.fn((): unknown => ({ user: { id: "owner" } })),
  ai: vi.fn(), configured: vi.fn(() => true), limit: vi.fn(),
}));
vi.mock("@/lib/create/auth", () => ({ requireUser: mocks.auth }));
vi.mock("@/lib/api-guard", () => ({ builderRateLimit: mocks.limit }));
vi.mock("@/lib/yande/gateway", () => ({ yandeStructured: mocks.ai, yandeConfigured: mocks.configured }));

const comp = studioCompositionSchema.parse(fixture);
const id = comp.clips[0]!.id;
const state = timelineContext(comp, id);
const frame = { property: "scale", timeMs: 0, value: 1, easing: "linear" };
const patch = { frames: [frame, { ...frame, timeMs: 1000, value: 2 }] };
function post(body: unknown = { instruction: "zoom in", state }) {
  return POST(new Request("http://localhost/", { method: "POST", body: JSON.stringify(body) }));
}

it("uses provider-compatible JSON schema and confines edits to the selected clip", async () => {
  const { z } = await import("zod");
  expect(z.toJSONSchema(timelinePatch).additionalProperties).toBe(false);
  expect(JSON.stringify(state)).not.toMatch(/mp4|http|clipId/);
  mocks.ai.mockResolvedValueOnce({ output: patch });
  const response = await post();
  expect(response.status).toBe(200);
  const next = studioCompositionSchema.parse(mergeTimeline(comp, id, await response.json()));
  expect(next.keyframes.map(k => k.clipId)).toEqual([id, id]);
  const update = studioCompositionSchema.parse(mergeTimeline(next, id, { frames: [{ ...frame, value: 3 }] }));
  expect(update.keyframes[0]).toEqual({ ...next.keyframes[0], value: 3 });
  expect(update.keyframes[1]).toEqual(next.keyframes[1]);
  expect(comp.keyframes).toEqual([]);
});

it("enforces rate limits, configuration, authentication and strict input before inference", async () => {
  mocks.ai.mockClear();
  mocks.limit.mockReturnValueOnce(new Response(null, { status: 429 }));
  expect((await post()).status).toBe(429);
  mocks.configured.mockReturnValueOnce(false);
  expect((await post()).status).toBe(503);
  mocks.auth.mockReturnValueOnce({ error: new Response(null, { status: 401 }) });
  expect((await post()).status).toBe(401);
  expect((await post({ state: { ...state, sourceUrl: "private" }, instruction: "zoom" })).status).toBe(400);
  expect(mocks.ai).not.toHaveBeenCalled();
});

it("rejects invalid suggestions and handles provider errors", async () => {
  mocks.ai.mockResolvedValueOnce({ output: { frames: [frame, frame] } });
  expect((await post()).status).toBe(422);
  mocks.ai.mockRejectedValueOnce(new Error("offline"));
  expect((await post()).status).toBe(502);
});

it.each([{ timeMs: 3001 }, { timeMs: -1 }, { value: 0 }, { property: "volume", value: 3 },
  { property: "opacity", value: 2 }, { clipId: "other" }, { easing: "unknown" }, {}])(
  "rejects the entire patch with invalid or duplicate frame %j", change => {
    expect(mergeTimeline(comp, id, { frames: [frame, { ...frame, ...change }] })).toHaveProperty("error");
    expect(comp.keyframes).toHaveLength(0);
  });

it("blocks locked tracks, missing clips and silent truncation", () => {
  expect(mergeTimeline(comp, "unknown", patch)).toHaveProperty("error");
  expect(mergeTimeline({ ...comp, tracks: comp.tracks.map(t => ({ ...t, locked: true })) }, id, patch)).toHaveProperty("error");
  const full = Array.from({ length: 1999 }, (_, i) => ({ ...frame, property: "x" as const, easing: "linear" as const, clipId: id, id: String(i), timeMs: i }));
  expect(mergeTimeline({ ...comp, keyframes: full }, id, patch)).toHaveProperty("error");
  expect(full).toHaveLength(1999);
});
