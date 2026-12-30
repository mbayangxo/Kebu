// @vitest-environment jsdom
/**
 * Real, rendered-DOM coverage for the Visual Reference Intelligence UI
 * control added to GenerationWorkbench (queue item #10's "most
 * customer-visible next piece"): uploading a reference screenshot, seeing
 * it as a thumbnail, having its URL actually sent in the start-request
 * body, seeing server-reported reference warnings, and the control
 * respecting the same 4-image cap the server enforces.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { GenerationWorkbench } from "@/app/components/generation/generation-workbench";

afterEach(cleanup);

const targetId = "33333333-3333-4333-8333-333333333333";
const endpoint = `/api/generation/builder/${targetId}`;

function mockFetch(overrides: { uploadedUrls?: string[]; referenceWarnings?: string[] } = {}) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const transport = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, init });
    if (url === endpoint && (!init || init.method === undefined)) {
      return new Response(JSON.stringify({ runs: [], configured: true }), { status: 200 });
    }
    if (url === "/api/create/draft-photos") {
      return new Response(JSON.stringify({ photoUrls: overrides.uploadedUrls ?? ["https://project-ref.supabase.co/storage/v1/object/public/site-assets/ref.png"] }), { status: 200 });
    }
    if (url === endpoint && init?.method === "POST") {
      return new Response(JSON.stringify({
        run: { id: "run-1", target_kind: "builder", target_id: targetId, state: "awaiting_approval", phase: "generating", revision: 1, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), data: { brief: JSON.parse(init.body as string).brief, direction: null, report: null, error: undefined, repairs: 0, calls: 1, maxCalls: 5, hasCandidate: false, pages: [], previousReports: [] } },
        ...(overrides.referenceWarnings ? { referenceWarnings: overrides.referenceWarnings } : {}),
      }), { status: 202 });
    }
    throw new Error(`Unexpected fetch in test: ${url}`);
  });
  vi.stubGlobal("fetch", transport);
  return { transport, calls };
}

describe("GenerationWorkbench — Visual Reference Intelligence upload control", () => {
  it("uploads a reference screenshot, shows it as a thumbnail, and sends its URL in the start-request body", async () => {
    const { calls } = mockFetch();
    const user = userEvent.setup();
    const { container } = render(<GenerationWorkbench kind="builder" targetId={targetId} />);
    await screen.findByText("Reference screenshots (optional)");
    const fileInput = screen.getByLabelText(/JPG or PNG.*up to 4/i, { selector: "input[type=file]" }) as HTMLInputElement;
    const file = new File(["fixture-bytes"], "reference.png", { type: "image/png" });
    await user.upload(fileInput, file);
    // Thumbnails use alt="" (decorative — a visible remove button carries the
    // label), so they are intentionally excluded from the accessibility
    // tree; query the real rendered DOM directly instead of by ARIA role.
    const thumbnail = await waitFor(() => { const img = container.querySelector("img"); if (!img) throw new Error("no thumbnail yet"); return img; });
    expect(thumbnail).toHaveAttribute("src", "https://project-ref.supabase.co/storage/v1/object/public/site-assets/ref.png");
    await user.type(screen.getByLabelText("What are we making?"), "Build a launch page for a new product");
    await user.click(screen.getByRole("button", { name: "Start request" }));
    await waitFor(() => expect(calls.some(call => call.url === endpoint && call.init?.method === "POST")).toBe(true));
    const started = calls.find(call => call.url === endpoint && call.init?.method === "POST")!;
    const body = JSON.parse(started.init!.body as string);
    expect(body.referenceImageUrls).toEqual(["https://project-ref.supabase.co/storage/v1/object/public/site-assets/ref.png"]);
  });

  it("surfaces server-reported reference warnings after a start request, rather than silently dropping them", async () => {
    mockFetch({ referenceWarnings: ["https://unknown.invalid/a.png: not a trusted media host."] });
    const user = userEvent.setup();
    render(<GenerationWorkbench kind="builder" targetId={targetId} />);
    await screen.findByText("Reference screenshots (optional)");
    await user.type(screen.getByLabelText("What are we making?"), "Build a launch page for a new product");
    await user.click(screen.getByRole("button", { name: "Start request" }));
    await screen.findByText("Some reference screenshots were not used:");
    expect(await screen.findByText(/not a trusted media host/)).toBeTruthy();
  });

  it("shows the model's own disclosed reference-limitation warnings for a saved run, rather than hiding a real capability gap", async () => {
    const run = {
      id: "run-1", target_kind: "builder", target_id: targetId, state: "ready", phase: "checking", revision: 1,
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      data: { brief: { prompt: "Build a launch page", direction: "", output: "website", mode: "generate", preserveText: false, pageLimit: 3, maxRepairs: 1 }, direction: null, report: null, error: undefined, repairs: 0, calls: 1, maxCalls: 5, hasCandidate: true, pages: [{ id: "home", name: "Home" }], candidateWarnings: ["Could not represent the reference's 3D product carousel natively; used a static image row instead."], previousReports: [] },
    };
    const transport = vi.fn(async (input: string | URL | Request) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url === endpoint) return new Response(JSON.stringify({ runs: [run], configured: true }), { status: 200 });
      throw new Error(`Unexpected fetch in test: ${url}`);
    });
    vi.stubGlobal("fetch", transport);
    render(<GenerationWorkbench kind="builder" targetId={targetId} />);
    await screen.findByText("Reference limitations");
    expect(await screen.findByText(/3D product carousel/)).toBeTruthy();
  });

  it("caps the upload control at 4 reference images, matching the server's own real cap", async () => {
    mockFetch({ uploadedUrls: Array.from({ length: 4 }, (_, i) => `https://project-ref.supabase.co/a/${i}.png`) });
    const user = userEvent.setup();
    const { container } = render(<GenerationWorkbench kind="builder" targetId={targetId} />);
    await screen.findByText("Reference screenshots (optional)");
    const fileInput = screen.getByLabelText(/JPG or PNG.*up to 4/i, { selector: "input[type=file]" }) as HTMLInputElement;
    const files = Array.from({ length: 4 }, (_, i) => new File([`fixture-${i}`], `reference-${i}.png`, { type: "image/png" }));
    await user.upload(fileInput, files);
    await waitFor(() => expect(container.querySelectorAll("img").length).toBe(4));
    expect(fileInput.disabled).toBe(true);
  });
});

it("opens the shared cutout editor and cancel keeps the original reference", async () => {
  const { calls } = mockFetch();
  const user = userEvent.setup();
  const { container } = render(<GenerationWorkbench kind="builder" targetId={targetId} />);
  const input = screen.getByLabelText(/JPG or PNG.*up to 4/i, { selector: "input[type=file]" });
  await user.upload(input, new File(["fixture-bytes"], "reference.png", { type: "image/png" }));
  await user.type(screen.getByLabelText("What are we making?"), "Build a product page from the reference");
  await user.click(await screen.findByRole("button", { name: "Refine cutout" }));
  expect(await screen.findByRole("dialog")).toBeVisible();
  expect(screen.getByRole("button", { name: "Start request" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: /^Cancel$/ }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(container.querySelector("img")).toHaveAttribute("src",
    "https://project-ref.supabase.co/storage/v1/object/public/site-assets/ref.png");
  expect(calls.filter(call => call.url === "/api/create/draft-photos")).toHaveLength(1);
  expect(screen.getByRole("button", { name: "Start request" })).toBeEnabled();
});

describe("GenerationWorkbench — website-URL-as-reference control (materially different from the upload control above, per the spec's own audit note)", () => {
  it("sends a typed reference website URL as referenceWebsiteUrl in the real start-request body", async () => {
    const { calls } = mockFetch();
    const user = userEvent.setup();
    render(<GenerationWorkbench kind="builder" targetId={targetId} />);
    await screen.findByText("Reference website URL (optional)");
    await user.type(screen.getByPlaceholderText("https://example.com"), "https://a-real-design-reference.example/");
    await user.type(screen.getByLabelText("What are we making?"), "Build a launch page for a new product");
    await user.click(screen.getByRole("button", { name: "Start request" }));
    await waitFor(() => expect(calls.some(call => call.url === endpoint && call.init?.method === "POST")).toBe(true));
    const started = calls.find(call => call.url === endpoint && call.init?.method === "POST")!;
    const body = JSON.parse(started.init!.body as string);
    expect(body.referenceWebsiteUrl).toBe("https://a-real-design-reference.example/");
    expect(body.referenceImageUrls).toBeUndefined();
  });

  it("never sends referenceWebsiteUrl when the field is left empty — zero behavior change for every existing request", async () => {
    const { calls } = mockFetch();
    const user = userEvent.setup();
    render(<GenerationWorkbench kind="builder" targetId={targetId} />);
    await screen.findByText("Reference website URL (optional)");
    await user.type(screen.getByLabelText("What are we making?"), "Build a launch page for a new product");
    await user.click(screen.getByRole("button", { name: "Start request" }));
    await waitFor(() => expect(calls.some(call => call.url === endpoint && call.init?.method === "POST")).toBe(true));
    const started = calls.find(call => call.url === endpoint && call.init?.method === "POST")!;
    expect(JSON.parse(started.init!.body as string)).not.toHaveProperty("referenceWebsiteUrl");
  });
});

describe("GenerationWorkbench — video reference upload control (real extracted frames, never a performed motion reconstruction)", () => {
  const uploadEndpoint = `/api/projects/${targetId}/assets/upload`;

  function mockFetchWithVideoUpload(overrides: { uploadedUrl?: string; waitForUpload?: Promise<void> } = {}) {
    const calls: { url: string; init?: RequestInit }[] = [];
    const transport = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      calls.push({ url, init });
      if (url === endpoint && (!init || init.method === undefined)) return new Response(JSON.stringify({ runs: [], configured: true }), { status: 200 });
      if (url === uploadEndpoint) {
        await overrides.waitForUpload;
        return new Response(JSON.stringify({ url: overrides.uploadedUrl ?? "https://project-ref.supabase.co/storage/v1/object/public/site-assets/owner/project/video-1.mp4", kind: "video" }), { status: 200 });
      }
      if (url === endpoint && init?.method === "POST") {
        return new Response(JSON.stringify({ run: { id: "run-1", target_kind: "builder", target_id: targetId, state: "awaiting_approval", phase: "generating", revision: 1, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), data: { brief: JSON.parse(init.body as string).brief, direction: null, report: null, error: undefined, repairs: 0, calls: 1, maxCalls: 5, hasCandidate: false, pages: [], previousReports: [] } } }), { status: 202 });
      }
      throw new Error(`Unexpected fetch in test: ${url}`);
    });
    vi.stubGlobal("fetch", transport);
    return { transport, calls };
  }

  it("uploads a reference video through the real project asset-upload endpoint and sends its URL as referenceVideoUrl", async () => {
    const upload = Promise.withResolvers<void>();
    const { calls } = mockFetchWithVideoUpload({ waitForUpload: upload.promise });
    const user = userEvent.setup();
    render(<GenerationWorkbench kind="builder" targetId={targetId} />);
    await screen.findByText("Reference video (optional)");
    const fileInput = screen.getByLabelText(/screen recording or clip/i, { selector: "input[type=file]" }) as HTMLInputElement;
    const file = new File(["fixture-video-bytes"], "clip.mp4", { type: "video/mp4" });
    await user.type(screen.getByLabelText("What are we making?"), "Build a launch page for a new product");
    await user.upload(fileInput, file);
    expect(screen.getByRole("button", { name: "Start request" })).toBeDisabled();
    upload.resolve();
    await screen.findByText("Attached.");

    const uploadCall = calls.find(call => call.url === uploadEndpoint)!;
    expect(uploadCall).toBeTruthy();
    const form = uploadCall.init!.body as FormData;
    expect(form.get("kind")).toBe("video");

    await user.click(screen.getByRole("button", { name: "Start request" }));
    await waitFor(() => expect(calls.some(call => call.url === endpoint && call.init?.method === "POST")).toBe(true));
    const started = calls.find(call => call.url === endpoint && call.init?.method === "POST")!;
    const body = JSON.parse(started.init!.body as string);
    expect(body.referenceVideoUrl).toBe("https://project-ref.supabase.co/storage/v1/object/public/site-assets/owner/project/video-1.mp4");
  });

  it("never sends referenceVideoUrl when no video was attached — zero behavior change for every existing request", async () => {
    const { calls } = mockFetchWithVideoUpload();
    const user = userEvent.setup();
    render(<GenerationWorkbench kind="builder" targetId={targetId} />);
    await screen.findByText("Reference video (optional)");
    await user.type(screen.getByLabelText("What are we making?"), "Build a launch page for a new product");
    await user.click(screen.getByRole("button", { name: "Start request" }));
    await waitFor(() => expect(calls.some(call => call.url === endpoint && call.init?.method === "POST")).toBe(true));
    const started = calls.find(call => call.url === endpoint && call.init?.method === "POST")!;
    expect(JSON.parse(started.init!.body as string)).not.toHaveProperty("referenceVideoUrl");
  });
});
