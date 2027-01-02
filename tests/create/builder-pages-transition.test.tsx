// @vitest-environment jsdom
/**
 * Production Pages panel mounts the existing page-transition control and
 * forwards the real updatePage payload. Persistence is covered separately
 * against the disposable stack.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BuilderPagesPanel } from "@/app/components/create/builder-pages-panel";
import type { KcdPage, PageId, PageTransition } from "@/lib/creative-core";

afterEach(cleanup);

const page: KcdPage = {
  id: "bbbbbbbb-0000-4000-8000-000000000001" as PageId,
  slug: "home",
  title: "Home",
  orderKey: "V",
  deviceLayout: {},
  layoutVersion: 1,
};

function renderPanel(submit = vi.fn()) {
  render(
    <BuilderPagesPanel
      projectId="project-1"
      pages={[{ id: page.id, slug: page.slug, title: page.title, sort_order: 0 }]}
      editPageId={page.id}
      previewPageSlug={page.slug}
      onSelectPage={() => {}}
      onRefresh={async () => {}}
      onPagesChange={() => {}}
      onError={() => {}}
      pageOperations={{
        add: async () => page.id,
        update: async () => {},
        remove: async () => {},
        reorder: async () => {},
      }}
      pageTransition={{ page, submit }}
    />,
  );
  return { submit };
}

describe("Builder Pages panel page transitions", () => {
  it("lets the editor set a page transition on the selected native page", async () => {
    const user = userEvent.setup();
    const { submit } = renderPanel();
    await user.click(screen.getByText("Page transition"));
    await user.selectOptions(screen.getByLabelText("How this page arrives / leaves"), "fade");
    expect(submit).toHaveBeenCalledWith("Change page transition", { version: 1, kind: "fade", durationMs: 400 });
  });

  it("does not show the control when the draft is not on the native document path", () => {
    render(
      <BuilderPagesPanel
        projectId="project-1"
        pages={[{ id: page.id, slug: page.slug, title: page.title, sort_order: 0 }]}
        editPageId={page.id}
        previewPageSlug={page.slug}
        onSelectPage={() => {}}
        onRefresh={async () => {}}
        onPagesChange={() => {}}
        onError={() => {}}
      />,
    );
    expect(screen.queryByText("Page transition")).toBeNull();
  });

  it("surfaces a save failure instead of pretending the transition was stored", async () => {
    const user = userEvent.setup();
    const onError = vi.fn();
    const submit = vi.fn(async () => {
      throw new Error("Save failed");
    });
    render(
      <BuilderPagesPanel
        projectId="project-1"
        pages={[{ id: page.id, slug: page.slug, title: page.title, sort_order: 0 }]}
        editPageId={page.id}
        previewPageSlug={page.slug}
        onSelectPage={() => {}}
        onRefresh={async () => {}}
        onPagesChange={() => {}}
        onError={onError}
        pageTransition={{ page, submit: submit as (label: string, pageTransition: PageTransition | null) => Promise<void> }}
      />,
    );
    await user.click(screen.getByText("Page transition"));
    await user.selectOptions(screen.getByLabelText("How this page arrives / leaves"), "dissolve");
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith("Save failed"));
  });
});
