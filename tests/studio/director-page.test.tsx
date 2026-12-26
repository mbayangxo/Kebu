// @vitest-environment jsdom
import { expect, it, vi, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import CreativeDirector from "@/app/studio/director/page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it("creates, appends and reopens the same board and preserves input after a rejected save", async () => {
  const board = { title: "", id: "board-one", items: [] as unknown[] };
  let conflict = true;
  vi.stubGlobal("fetch", vi.fn(async (_url, opts) => {
    if (opts.method === "GET") return Response.json({ boards: board.title ? [board] : [] });
    const data = JSON.parse(opts.body);
    if (opts.method === "POST") board.title = data.title;
    else if (conflict) {
      conflict = false;
      return Response.json({ error: "Retry this edit" }, { status: 409 });
    } else board.items.push(data.appendItem);
    return Response.json({ board });
  }));
  const user = userEvent.setup();
  const view = render(<CreativeDirector />);
  await user.type(await screen.findByLabelText("Board name"), "Dakar");
  await user.click(screen.getByText("Create board"));
  await user.type(await screen.findByLabelText("Description"), "First light");
  await user.click(screen.getByText("Add to board"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Retry this edit");
  expect(screen.getByLabelText("Description")).toHaveValue("First light");
  await user.click(screen.getByText("Add to board"));
  expect(await screen.findByText("First light")).toBeVisible();
  view.unmount();
  render(<CreativeDirector />);
  expect(await screen.findByText("First light")).toBeVisible();
});
