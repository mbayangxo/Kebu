// @vitest-environment jsdom
/**
 * Real, rendered-DOM regression for the "Ask-Yandé-FAB-ignores-ai_enabled" bug
 * (D76/D79/D80 ledger). The Builder's per-element inspector renders its own
 * "Ask Yande" AI entry point unconditionally — this proves the fix: when the
 * caller passes aiEnabled={false} (the project's own ai_enabled flag read
 * false), the button must not render at all, not render disabled. Default
 * (aiEnabled omitted) must keep today's behavior for every existing caller.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { BuilderElementInspector } from "@/app/components/create/builder-element-inspector";
import type { BuilderElementSelection } from "@/lib/create/builder-selection";

afterEach(cleanup);

const selection: BuilderElementSelection = {
  sectionId: "section-1",
  elementId: "control-1",
  kind: "control",
  label: "Test control",
};

function renderInspector(aiEnabled?: boolean) {
  return render(
    <BuilderElementInspector
      selection={selection}
      sectionProps={{}}
      onPatch={vi.fn()}
      onEditSection={vi.fn()}
      projectId="11111111-1111-4111-8111-111111111111"
      device="desktop"
      responsiveOverrideActive={false}
      onResetResponsive={vi.fn()}
      onAskAi={vi.fn()}
      {...(aiEnabled === undefined ? {} : { aiEnabled })}
    />,
  );
}

describe("BuilderElementInspector AI Independence gating", () => {
  it("shows the Ask Yande entry point by default (aiEnabled omitted)", () => {
    renderInspector();
    expect(screen.getByText("Ask Yande")).toBeInTheDocument();
  });

  it("shows the Ask Yande entry point when aiEnabled is explicitly true", () => {
    renderInspector(true);
    expect(screen.getByText("Ask Yande")).toBeInTheDocument();
  });

  it("hides the Ask Yande entry point entirely when aiEnabled is false", () => {
    renderInspector(false);
    expect(screen.queryByText("Ask Yande")).not.toBeInTheDocument();
    // The non-AI "Edit section" action must remain available — AI off never
    // removes manual capability.
    expect(screen.getByText("Edit section")).toBeInTheDocument();
  });
});
