// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useProjectAutosave } from "@/app/create/[id]/use-project-autosave";
import { enqueueSaveSection, listOfflineQueue } from "@/lib/create/offline-queue";

const projectId = "builder-project";
const noop = () => {};

function editor() {
  return renderHook(() => useProjectAutosave({
    projectId,
    sections: [],
    setSections: noop,
    pushHistory: noop,
    siteChrome: null,
    setSiteChrome: noop,
    setPublishState: noop,
    setError: noop,
  }));
}

function queueSection(project = projectId) {
  enqueueSaveSection({ projectId: project, sectionId: "section", props: { headline: "Offline edit" } });
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Builder offline draft save status", () => {
  it("keeps a recovered draft queued after a failed retry and acknowledges a successful retry", async () => {
    queueSection();
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json({ error: "Temporarily unavailable" }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ ok: true })));

    const { result } = editor();
    expect(result.current.saveState).toBe("queued");
    await act(() => result.current.saveDraftNow());
    expect(result.current.saveState).toBe("queued");
    expect(result.current.canPublishNow().ok).toBe(false);

    await act(() => result.current.saveDraftNow());
    expect(result.current.saveState).toBe("saved");
    expect(result.current.canPublishNow().ok).toBe(true);
  });

  it("keeps a recovered draft queued when Save draft is used while offline", async () => {
    queueSection();
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);

    const { result } = editor();
    await act(() => result.current.saveDraftNow());
    expect(result.current.saveState).toBe("queued");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("acknowledges this draft even while a different project still has a queued write", async () => {
    queueSection();
    queueSection("other-project");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.includes("other-project")
      ? Response.json({ error: "Temporarily unavailable" }, { status: 503 })
      : Response.json({ ok: true })));

    const { result } = editor();
    await act(() => result.current.saveDraftNow());
    expect(result.current.saveState).toBe("saved");
    expect(listOfflineQueue()).toHaveLength(1);
  });
});
