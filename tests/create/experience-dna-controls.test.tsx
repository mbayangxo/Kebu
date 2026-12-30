// @vitest-environment jsdom
/**
 * Real, rendered-DOM coverage for ExperienceDnaControls' "Ask Yandé" flow — mirrors
 * tests/create/interaction-action-controls.test.tsx's own shape, adapted to this component's
 * real load-then-draft lifecycle (the panel only fetches the real record once its <details>
 * is opened).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ExperienceDnaControls } from "@/app/components/create/kcd/experience-dna-controls";

afterEach(cleanup);

const projectId = "11111111-1111-4111-8111-111111111111";
const record = {
  projectId,
  revision: 3,
  dna: {
    version: 1 as const,
    goal: "Launch awareness for the new collection",
    audience: "Returning customers aged 25-45",
    visitorAction: "Join the waitlist",
    experience: "",
    references: [],
    pages: [{ slug: "home", title: "Home", purpose: "Introduce the collection" }],
  },
};

async function openPanel() {
  const user = userEvent.setup();
  render(<ExperienceDnaControls projectId={projectId} disabled={false} />);
  await user.click(screen.getByText("Site direction · Experience DNA"));
  await screen.findByText(`Saved direction · v${record.revision}`);
  return user;
}

describe("ExperienceDnaControls — Ask Yandé", () => {
  it("applies the server's already-merged-and-validated draft directly via the real change() path, never persisting on its own", async () => {
    const updated = { ...record.dna, goal: "A clearer, sharper goal statement" };
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === `/api/projects/${projectId}/experience-dna`) return new Response(JSON.stringify({ record }), { status: 200 });
      if (url === "/api/create/experience-dna-edit-suggestion") {
        const body = JSON.parse(init!.body as string);
        expect(body.instruction).toBe("make the goal clearer");
        expect(body.dna).toEqual(record.dna);
        return new Response(JSON.stringify({ dna: updated }), { status: 200 });
      }
      throw new Error("unexpected fetch: " + url);
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = await openPanel();
    await user.type(screen.getByLabelText("Ask Yandé to edit this site direction"), "make the goal clearer");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText("Applied Yande's suggestion. Save site direction when you're ready.");
    // Never persisted on its own — only the real, separate "Save site direction" click does.
    expect(fetchMock.mock.calls.some(([u]) => u === `/api/projects/${projectId}/experience-dna` && fetchMock.mock.calls.some(c => c[1]?.method === "PUT"))).toBe(false);
    await waitFor(() => expect(screen.getByDisplayValue("A clearer, sharper goal statement")).toBeVisible());
    vi.unstubAllGlobals();
  });

  it("shows the honest 'wasn't sure' message when the merged draft equals the current one", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url === `/api/projects/${projectId}/experience-dna`) return new Response(JSON.stringify({ record }), { status: 200 });
      return new Response(JSON.stringify({ dna: record.dna }), { status: 200 });
    }));
    const user = await openPanel();
    await user.type(screen.getByLabelText("Ask Yandé to edit this site direction"), "do nothing in particular");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText("Yande wasn't sure what to change — try being more specific.");
    vi.unstubAllGlobals();
  });

  it("surfaces the server's specific error (a hallucinated page slug) rather than a generic message", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url === `/api/projects/${projectId}/experience-dna`) return new Response(JSON.stringify({ record }), { status: 200 });
      return new Response(JSON.stringify({ error: "Yandé tried to edit a page (\"pricing\") that doesn't exist in this site's real plan." }), { status: 422 });
    }));
    const user = await openPanel();
    await user.type(screen.getByLabelText("Ask Yandé to edit this site direction"), "edit the pricing page");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText("Yandé tried to edit a page (\"pricing\") that doesn't exist in this site's real plan.");
    vi.unstubAllGlobals();
  });
});
