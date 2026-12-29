// @vitest-environment jsdom
import { expect, it, vi, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import CreativeDirector from "@/app/studio/director/page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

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

it("reviews and edits a Yandé proposal, keeps edits after rejection, then saves a new board", async () => {
  const user = userEvent.setup();
  const draft = {title:"Blue",items:[{kind:"concept",title:"Blue",description:"Clay"},
    {kind:"palette",colors:["#284877"]},{kind:"shot",description:"Front"}]};
  const api = vi.fn().mockResolvedValueOnce(Response.json({boards:[]}))
    .mockResolvedValueOnce(Response.json({draft,creator:"person",workspace:null}))
    .mockResolvedValueOnce(Response.json({error:"Try again"},{status:409}))
    .mockResolvedValueOnce(Response.json({board:{...draft,id:"new",items:[{kind:"shot",description:"Front view"}]}}));
  vi.stubGlobal("fetch",api);
  render(<CreativeDirector />);
  await user.click(screen.getByText("Plan with Yandé"));
  await user.type(screen.getByLabelText("Creative brief"),"Blue pottery");
  await user.click(screen.getByText("Draft a board"));
  await user.type(await screen.findByLabelText("Draft title")," glaze");
  const shot = screen.getByLabelText("Shot 1");
  await user.clear(shot);
  expect(screen.getByText("Save as new board")).toBeDisabled();
  await user.type(shot,"Front view");
  expect(api).toHaveBeenCalledTimes(2);
  await user.click(screen.getByText("Save as new board"));
  expect(await screen.findByRole("alert")).toHaveTextContent("Try again");
  expect(screen.getByLabelText("Shot 1")).toHaveValue("Front view");
  await user.click(screen.getByText("Save as new board"));
  await screen.findByText("Front view");
  expect(api.mock.calls[3][0]).toBe("/api/studio/creative-director/boards");
  expect(JSON.parse(api.mock.calls[3][1].body)).toMatchObject({
    review:{creator:"person",workspace:null}, title:"Blue glaze", items:[{...draft.items[0],title:"Blue glaze"},draft.items[1],{kind:"shot",description:"Front view"}],
  });
});
