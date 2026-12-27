// @vitest-environment jsdom
/**
 * Real, rendered-DOM coverage for Build It For Me's new style-reference
 * upload control on the actual /create/new wizard (not a mocked stand-in):
 * uploading a reference screenshot, seeing it as a thumbnail, and having
 * its URL actually sent as `styleReferenceUrls` in the real
 * /api/projects/create-website request body — mirroring the existing
 * `generation-workbench-reference-images.test.tsx` convention for the
 * sibling screenshot-to-website control. This proves the mechanism wires
 * through correctly; it is not a live-AI-provider verification (no
 * ANTHROPIC_API_KEY in this sandbox) — that distinction is stated here,
 * not left implicit, per the project's own standing disclosure rule.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => new URLSearchParams("mode=ai"),
}));

afterEach(() => {
  cleanup();
  replace.mockReset();
});

function mockFetch(overrides: { uploadedUrls?: string[] } = {}) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const transport = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, init });
    if (url === "/api/businesses") return new Response(JSON.stringify({ businesses: [] }), { status: 200 });
    if (url === "/api/templates") return new Response(JSON.stringify({ templates: [] }), { status: 200 });
    if (url === "/api/create/draft-photos") {
      return new Response(JSON.stringify({ photoUrls: overrides.uploadedUrls ?? ["https://project-ref.supabase.co/storage/v1/object/public/site-assets/style.png"] }), { status: 200 });
    }
    if (url === "/api/projects/create-website" && init?.method === "POST") {
      return new Response(JSON.stringify({ project: { id: "11111111-1111-4111-8111-111111111111" }, usedAi: true }), { status: 201 });
    }
    throw new Error(`Unexpected fetch in test: ${url}`);
  });
  vi.stubGlobal("fetch", transport);
  return { transport, calls };
}

describe("Build It For Me's new-project wizard — style reference upload control", () => {
  it("uploads a style reference, shows it as a thumbnail, and sends its URL as styleReferenceUrls — distinct from content photoUrls", async () => {
    const { calls } = mockFetch();
    const user = userEvent.setup();
    const { default: CreateWebsiteWizard } = await import("@/app/create/new/page");
    const { container } = render(<CreateWebsiteWizard />);
    await screen.findByText("Style reference (optional)");
    const fileInput = screen.getByLabelText("Upload a style reference image") as HTMLInputElement;
    const file = new File(["fixture-bytes"], "style.png", { type: "image/png" });
    await user.upload(fileInput, file);
    const thumbnail = await waitFor(() => { const img = container.querySelector("img"); if (!img) throw new Error("no thumbnail yet"); return img; });
    expect(thumbnail).toHaveAttribute("src", "https://project-ref.supabase.co/storage/v1/object/public/site-assets/style.png");

    await user.type(screen.getByLabelText("Site name"), "Test studio");
    await user.type(screen.getByLabelText("Describe your site for Yande"), "A creative studio that needs a premium portfolio site.");
    await user.type(screen.getByLabelText(/site address/i), "test-studio-style-ref");
    await user.click(screen.getByRole("button", { name: /create with yande/i }));

    await waitFor(() => expect(calls.some(call => call.url === "/api/projects/create-website" && call.init?.method === "POST")).toBe(true));
    const started = calls.find(call => call.url === "/api/projects/create-website" && call.init?.method === "POST")!;
    const body = JSON.parse(started.init!.body as string);
    expect(body.styleReferenceUrls).toEqual(["https://project-ref.supabase.co/storage/v1/object/public/site-assets/style.png"]);
    expect(body.photoUrls).toBeUndefined();
  });

  it("caps the style-reference control at 4 images", async () => {
    mockFetch({ uploadedUrls: Array.from({ length: 4 }, (_, i) => `https://project-ref.supabase.co/a/${i}.png`) });
    const user = userEvent.setup();
    const { default: CreateWebsiteWizard } = await import("@/app/create/new/page");
    const { container } = render(<CreateWebsiteWizard />);
    await screen.findByText("Style reference (optional)");
    const fileInput = screen.getByLabelText("Upload a style reference image") as HTMLInputElement;
    const files = Array.from({ length: 4 }, (_, i) => new File([`fixture-${i}`], `style-${i}.png`, { type: "image/png" }));
    await user.upload(fileInput, files);
    await waitFor(() => expect(container.querySelectorAll("img").length).toBe(4));
    expect(fileInput.disabled).toBe(true);
  });

  it("never renders the style-reference control outside AI mode", async () => {
    mockFetch();
    vi.doMock("next/navigation", () => ({
      useRouter: () => ({ replace }),
      useSearchParams: () => new URLSearchParams("mode=blank"),
    }));
    vi.resetModules();
    const { default: CreateWebsiteWizard } = await import("@/app/create/new/page");
    render(<CreateWebsiteWizard />);
    await screen.findByText("Kebu Builder");
    expect(screen.queryByText("Style reference (optional)")).toBeNull();
    vi.doUnmock("next/navigation");
  });
});
