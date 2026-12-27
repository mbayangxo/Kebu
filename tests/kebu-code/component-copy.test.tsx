// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ComponentsPanel } from "@/app/code/components-panel";
import { workspaceSchema } from "@/lib/kebu-code/workspace";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("copies only the template to the current project at its current revision", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ items: [] }));
  const user = userEvent.setup();
  const project = workspaceSchema.parse({
    id: crypto.randomUUID(), title: "Destination", revision: 4, history: [], updated_at: "",
    files: { "index.html": "<main/>", "styles.css": "", "app.js": "" },
  });
  const draft = { name: "Badge", html: "<b>{{label}}</b>", css: "b{color:red}",
    props: [{ key: "label", label: "Label", type: "text" as const, default: "Fresh" }] };
  const source = { ...project, id: crypto.randomUUID(), title: "Source", components: [{ ...draft, id: "original" }] };
  const saved = { ...project, revision: 5, components: [{ ...draft, id: "copy" }] };
  const request = vi.fn().mockResolvedValueOnce({ workspace: source }).mockResolvedValueOnce({ workspace: saved });
  const updated = vi.fn();
  render(<ComponentsPanel project={project} projects={[project,source]} request={request} dirty={false} onWorkspaceUpdated={updated} />);
  await user.click(screen.getByText("Copy from another project"));
  expect(screen.queryByText("Destination")).toBeNull();
  await user.selectOptions(screen.getByLabelText("Source project"), source.id);
  expect(request).toHaveBeenCalledWith("?id=" + source.id);
  await user.click(await screen.findByText("Copy Badge"));
  expect(request).toHaveBeenLastCalledWith("", { action: "addComponent", id: project.id, base: 4, draft });
  expect(updated).toHaveBeenCalledWith(saved);
});
