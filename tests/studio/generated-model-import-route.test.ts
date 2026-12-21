import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  projectAccess: vi.fn(), createService: vi.fn(), download: vi.fn(), enabled: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/create/auth", () => ({ requireUser: async () => ({ user: { id: "owner" }, supabase: {} }) }));
vi.mock("@/lib/create/project-access", () => ({ assertProjectEditorAccess: mocks.projectAccess }));
vi.mock("@/lib/create/site-asset-upload", () => ({ modelUploadsEnabled: mocks.enabled }));
vi.mock("@/lib/opportunity/admin", () => ({ createServiceClient: mocks.createService }));
vi.mock("@/lib/studio/generated-model-import", () => ({
  downloadGeneratedModel: mocks.download,
  generatedModelAssetId: () => "11111111-1111-8111-8111-111111111111",
}));

import { POST } from "@/app/api/projects/[id]/assets/import-generated-model/route";

const projectId = "22222222-2222-4222-8222-222222222222";
const jobId = "33333333-3333-4333-8333-333333333333";
const provider = "https://fal.media/files/result.glb";
const destination = "https://cdn.example/site-assets/generated.glb";
const run = () => POST(new Request("https://kebu.example/api/import", {
  method: "POST", headers: { host: "kebu.example", origin: "https://kebu.example" },
  body: JSON.stringify({ jobId }),
}), { params: Promise.resolve({ id: projectId }) });

function setup({ found = true, existing = false } = {}) {
  const job = { eq: vi.fn(), maybeSingle: async () => ({ data: found ? { result_url: provider } : null }) };
  job.eq.mockReturnValue(job);
  const asset = { eq: vi.fn(), maybeSingle: async () => ({ data: existing ? { id: jobId } : null }) };
  asset.eq.mockReturnValue(asset);
  const upsert = vi.fn().mockResolvedValue({ error: null });
  const upload = vi.fn().mockResolvedValue({ error: null });
  mocks.createService.mockReturnValue({
    from: (table: string) => table === "studio_ai_media_jobs" ? { select: () => job } : { select: () => asset, upsert },
    storage: { from: () => ({ upload, getPublicUrl: () => ({ data: { publicUrl: destination } }) }) },
  });
  return { job, upload, upsert };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.enabled.mockReturnValue(true);
  mocks.projectAccess.mockResolvedValue({ project: { owner_id: "project-owner" } });
});

it("checks project editor access before using the service client", async () => {
  mocks.projectAccess.mockResolvedValue(null);
  expect((await run()).status).toBe(404);
  expect(mocks.createService).not.toHaveBeenCalled();
});

it("does not download another person's generated job", async () => {
  const { job } = setup({ found: false });
  expect((await run()).status).toBe(404);
  expect(job.eq).toHaveBeenCalledWith("owner_id", "owner");
  expect(mocks.download).not.toHaveBeenCalled();
});

it("stores the validated asset under the project and reuses an existing import", async () => {
  let services = setup();
  const bytes = Buffer.from("validated model");
  mocks.download.mockResolvedValue(bytes);
  const response = await run();
  expect(response.status).toBe(201);
  expect(await response.json()).toEqual({ url: destination });
  expect(services.upload).toHaveBeenCalledWith(expect.stringContaining(projectId), bytes,
    expect.objectContaining({ contentType: "model/gltf-binary" }));
  expect(services.upsert).toHaveBeenCalledWith(expect.objectContaining({ project_id: projectId, url: destination }), { onConflict: "id", ignoreDuplicates: true });
  mocks.download.mockClear();
  services = setup({ existing: true });
  expect((await run()).status).toBe(200);
  expect(mocks.download).not.toHaveBeenCalled();
  expect(services.upload).not.toHaveBeenCalled();
});
