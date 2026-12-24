// @vitest-environment jsdom
/**
 * Real rendered-DOM coverage for the two new Builder/Studio <-> Kebu Code
 * integration panels: picking a project to embed (StudioCodeEmbedPanel),
 * and the inspector's live preview of an embedded snapshot
 * (StudioCodeEmbedInspector). Fetch is mocked at the network boundary only
 * — the components' own rendering, state and the exact `/api/code` calls
 * they make are exercised for real.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StudioCodeEmbedPanel } from "@/app/components/studio/studio-code-embed-panel";
import { StudioCodeEmbedInspector } from "@/app/components/studio/studio-code-embed-inspector";
import { canvasLayerSchema } from "@/lib/studio/canvas-document";

afterEach(cleanup);

describe("StudioCodeEmbedPanel", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  it("lists the owner's own Kebu Code projects from /api/code, never a project-specific endpoint", async () => {
    (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        workspaces: [{ id: "11111111-1111-4111-8111-111111111111", title: "My app", revision: 2, updated_at: "2026-01-01" }],
      }),
    });
    render(<StudioCodeEmbedPanel onEmbed={() => {}} />);
    expect(fetch).toHaveBeenCalledWith("/api/code", expect.objectContaining({ credentials: "include" }));
    expect(await screen.findByText("My app")).toBeTruthy();
    expect(screen.getByText("rev 2")).toBeTruthy();
  });

  it("shows an honest empty state rather than fabricating a project", async () => {
    (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ ok: true, json: async () => ({ workspaces: [] }) });
    render(<StudioCodeEmbedPanel onEmbed={() => {}} />);
    expect(await screen.findByText(/No Kebu Code projects yet/)).toBeTruthy();
  });

  it("fetches the full project by id and hands the real files to onEmbed when picked", async () => {
    const onEmbed = vi.fn();
    const files = { "index.html": "<html></html>", "styles.css": "", "app.js": "" };
    (fetch as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          workspaces: [{ id: "11111111-1111-4111-8111-111111111111", title: "My app", revision: 2, updated_at: "2026-01-01" }],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ workspace: { id: "11111111-1111-4111-8111-111111111111", title: "My app", revision: 2, files } }),
      });
    render(<StudioCodeEmbedPanel onEmbed={onEmbed} />);
    fireEvent.click(await screen.findByText("My app"));
    await waitFor(() => expect(onEmbed).toHaveBeenCalledWith({
      projectId: "11111111-1111-4111-8111-111111111111",
      title: "My app",
      revision: 2,
      files,
    }));
    expect(fetch).toHaveBeenLastCalledWith("/api/code?id=11111111-1111-4111-8111-111111111111", expect.objectContaining({ credentials: "include" }));
  });

  it("surfaces a real failure instead of silently embedding nothing", async () => {
    (fetch as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ workspaces: [{ id: "11111111-1111-4111-8111-111111111111", title: "My app", revision: 1, updated_at: "x" }] }),
      })
      .mockResolvedValueOnce({ ok: false, json: async () => ({ error: "Workspace not found." }) });
    render(<StudioCodeEmbedPanel onEmbed={() => {}} />);
    fireEvent.click(await screen.findByText("My app"));
    expect(await screen.findByText("Workspace not found.")).toBeTruthy();
  });

  it("disables picking while readOnly", async () => {
    (fetch as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ workspaces: [{ id: "11111111-1111-4111-8111-111111111111", title: "My app", revision: 1, updated_at: "x" }] }),
    });
    render(<StudioCodeEmbedPanel onEmbed={() => {}} readOnly />);
    const button = (await screen.findByText("My app")).closest("button")!;
    expect(button).toBeDisabled();
  });
});

describe("StudioCodeEmbedInspector", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  const embedLayer = canvasLayerSchema.parse({
    id: "ly_embed",
    type: "embed",
    name: "Kebu Code",
    x: 0, y: 0, width: 320, height: 240,
    embedKind: "kebu_code",
    embedProjectId: "22222222-2222-4222-8222-222222222222",
    embedProjectTitle: "My storefront app",
    embedRevision: 4,
    embedSnapshot: { "index.html": "<html><body><h1>Hi</h1></body></html>", "styles.css": "", "app.js": "" },
  });

  it("runs the real sandboxed preview of the captured snapshot on demand, not automatically", () => {
    render(<StudioCodeEmbedInspector layer={embedLayer} />);
    expect(screen.queryByTitle("Embedded Kebu Code preview")).toBeNull();
    fireEvent.click(screen.getByText("Run preview"));
    const frame = screen.getByTitle("Embedded Kebu Code preview") as HTMLIFrameElement;
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
    expect(frame.getAttribute("srcdoc")).toContain("<h1>Hi</h1>");
  });

  it("names the exact embedded project and its captured revision, never implying a live link", () => {
    render(<StudioCodeEmbedInspector layer={embedLayer} />);
    expect(screen.getByText(/rev 4/)).toBeTruthy();
    expect(screen.getByText(/My storefront app/)).toBeTruthy();
    expect(screen.getByText(/won.t change on its own/)).toBeTruthy();
  });

  it("offers re-sync only when writable and a resync handler is given", () => {
    const onResync = vi.fn();
    const { rerender } = render(<StudioCodeEmbedInspector layer={embedLayer} onResync={onResync} />);
    fireEvent.click(screen.getByText("Re-embed latest save"));
    expect(onResync).toHaveBeenCalledTimes(1);

    rerender(<StudioCodeEmbedInspector layer={embedLayer} onResync={onResync} readOnly />);
    expect(screen.queryByText("Re-embed latest save")).toBeNull();
  });

  it("handles an embed with no captured snapshot honestly instead of crashing", () => {
    const empty = canvasLayerSchema.parse({ id: "ly_empty", type: "embed", name: "Kebu Code", x: 0, y: 0, width: 100, height: 100 });
    render(<StudioCodeEmbedInspector layer={empty} />);
    expect(screen.getByText(/no saved source to preview/)).toBeTruthy();
  });
});
