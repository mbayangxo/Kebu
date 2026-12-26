// @vitest-environment jsdom
/**
 * Real, rendered-DOM coverage for Kebu Code's new style-reference upload
 * control (the "Visual reference uploads... are separate future slices"
 * gap docs/product/KEBU-CODE.md named): uploading a reference screenshot,
 * seeing it as a thumbnail, and having its URL actually sent as
 * `imageUrls` in the real propose request body. Mirrors the
 * `generation-workbench-reference-images.test.tsx` /
 * `create-new-style-reference.test.tsx` convention for the two sibling
 * controls. This proves the mechanism wires through correctly; it is not
 * a live-AI-provider verification (no ANTHROPIC_API_KEY in this sandbox).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import CodeWorkspaceView from "@/app/code/workspace";

afterEach(cleanup);

const workspace = {
  id: "11111111-1111-4111-8111-111111111111", title: "My app", revision: 1,
  files: { "index.html": "<main>Hi</main>", "styles.css": "", "app.js": "" },
  history: [], updated_at: new Date().toISOString(),
};

function mockFetch() {
  const calls: { url: string; init?: RequestInit }[] = [];
  const transport = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, init });
    if (url === "/api/code" && init?.method === undefined) {
      return new Response(JSON.stringify({ assistantAvailable: true, workspaces: [] }), { status: 200 });
    }
    if (url === "/api/code" && init?.method === "POST") {
      const body = JSON.parse(init.body as string);
      if (body.action === "create") return new Response(JSON.stringify({ workspace }), { status: 201 });
      if (body.action === "propose") {
        return new Response(JSON.stringify({ base: 1, summary: "Styled per your reference.", files: workspace.files }), { status: 200 });
      }
    }
    if (url === "/api/create/draft-photos") {
      return new Response(JSON.stringify({ photoUrls: ["https://project-ref.supabase.co/storage/v1/object/public/site-assets/style.png"] }), { status: 200 });
    }
    throw new Error(`Unexpected fetch in test: ${url}`);
  });
  vi.stubGlobal("fetch", transport);
  return { calls };
}

describe("Kebu Code — style reference upload control", () => {
  it("uploads a style reference, shows a thumbnail, and sends its URL as imageUrls in the real propose request", async () => {
    const { calls } = mockFetch();
    const user = userEvent.setup();
    const { container } = render(<CodeWorkspaceView />);

    await user.type(await screen.findByLabelText("Project name"), "My app");
    await user.click(screen.getByRole("button", { name: "Create project" }));
    await screen.findByText("My app");

    const fileInput = screen.getByLabelText("Upload a style reference image") as HTMLInputElement;
    const file = new File(["fixture-bytes"], "style.png", { type: "image/png" });
    await user.upload(fileInput, file);
    const thumbnail = await waitFor(() => { const img = container.querySelector("img"); if (!img) throw new Error("no thumbnail yet"); return img; });
    expect(thumbnail).toHaveAttribute("src", "https://project-ref.supabase.co/storage/v1/object/public/site-assets/style.png");

    await user.type(screen.getByLabelText("Describe the change"), "Add a hero section");
    await user.click(screen.getByRole("button", { name: "Propose changes" }));

    await waitFor(() => expect(calls.some(call => {
      if (call.url !== "/api/code" || call.init?.method !== "POST") return false;
      const body = JSON.parse(call.init.body as string);
      return body.action === "propose";
    })).toBe(true));
    const proposeCall = calls.find(call => call.url === "/api/code" && call.init?.method === "POST" && JSON.parse(call.init.body as string).action === "propose")!;
    const body = JSON.parse(proposeCall.init!.body as string);
    expect(body.imageUrls).toEqual(["https://project-ref.supabase.co/storage/v1/object/public/site-assets/style.png"]);

    await screen.findByText("Styled per your reference.");
  });
});
