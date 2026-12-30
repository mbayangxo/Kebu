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

// D32/D45: the "Ask Yandé" entry point (lib/yande/creative-director-board-edit.ts's UI wiring).
// Complements the real browser round trip in
// tests/platform/d32-creative-director-ui-entry-point.local.spec.ts, which proves the real
// route is actually reached; these mock fetch to pin down exact component behavior: scoping,
// the disabled-when-empty guard, applying a successful response, and surfacing a server error
// verbatim rather than a generic client-side message.

it("the Ask Yandé entry point does not render before any board is selected", async () => {
  vi.stubGlobal("fetch", vi.fn(async (_url, opts) => {
    if (opts.method === "GET") return Response.json({ boards: [] });
    throw new Error("unexpected fetch in this test");
  }));
  render(<CreativeDirector />);
  await screen.findByLabelText("Board name");
  expect(screen.queryByRole("button", { name: "Ask Yandé" })).toBeNull();
});

it("Ask Yandé is disabled until typed, calls the real per-board suggest-concept route, and applies a successful response", async () => {
  const board = { title: "Existing board", id: "board-ui", items: [] as unknown[] };
  const updatedBoard = { ...board, items: [{ kind: "concept", title: "New idea", description: "A bold direction." }] };
  vi.stubGlobal("fetch", vi.fn(async (url, opts) => {
    if (opts.method === "GET") return Response.json({ boards: [board] });
    if (typeof url === "string" && url === `/api/studio/creative-director/boards/${board.id}/suggest-concept`) {
      expect(JSON.parse(opts.body)).toEqual({ instruction: "propose something bold" });
      return Response.json({ board: updatedBoard });
    }
    throw new Error("unexpected fetch: " + url);
  }));
  const user = userEvent.setup();
  render(<CreativeDirector />);
  await screen.findByRole("heading", { name: "Existing board" });
  const askButton = screen.getByRole("button", { name: "Ask Yandé" });
  expect(askButton).toBeDisabled();
  await user.type(screen.getByLabelText("Ask Yandé to propose a concept for this board"), "propose something bold");
  expect(askButton).toBeEnabled();
  await user.click(askButton);
  expect(await screen.findByText("Added Yandé's concept to the board.")).toBeVisible();
  expect(await screen.findByText(/New idea/)).toBeVisible();
});

it("surfaces the real server error verbatim when Yandé can't propose a concept, rather than claiming success", async () => {
  const board = { title: "Existing board", id: "board-ui", items: [] as unknown[] };
  vi.stubGlobal("fetch", vi.fn(async (url, opts) => {
    if (opts.method === "GET") return Response.json({ boards: [board] });
    if (typeof url === "string" && url.endsWith("/suggest-concept")) {
      return Response.json({ error: "Yande is not connected to an AI provider in this environment." }, { status: 503 });
    }
    throw new Error("unexpected fetch: " + url);
  }));
  const user = userEvent.setup();
  render(<CreativeDirector />);
  await screen.findByRole("heading", { name: "Existing board" });
  await user.type(screen.getByLabelText("Ask Yandé to propose a concept for this board"), "anything");
  await user.click(screen.getByRole("button", { name: "Ask Yandé" }));
  expect(await screen.findByText("Yande is not connected to an AI provider in this environment.")).toBeVisible();
});

// D32/D45 second item kind, same pattern: the "Annotate with Yandé" entry point
// (lib/yande/creative-director-board-edit.ts's creative_director_annotation capability's UI
// wiring). Complements the real browser round trip in
// tests/platform/d32-creative-director-annotation-ui-entry-point.local.spec.ts.

it("Annotate with Yandé does not render on a board with no real items yet", async () => {
  const board = { title: "Empty board", id: "board-empty", items: [] as unknown[] };
  vi.stubGlobal("fetch", vi.fn(async (_url, opts) => {
    if (opts.method === "GET") return Response.json({ boards: [board] });
    throw new Error("unexpected fetch in this test");
  }));
  render(<CreativeDirector />);
  await screen.findByRole("heading", { name: "Empty board" });
  expect(screen.queryByRole("button", { name: "Annotate with Yandé" })).toBeNull();
});

it("Annotate with Yandé is disabled until typed, calls the real per-board suggest-annotation route, and applies a successful response", async () => {
  const board = { title: "Existing board", id: "board-ui", items: [{ kind: "note", text: "Seed note." }] as unknown[] };
  const updatedBoard = { ...board, items: [...board.items, { kind: "annotation", targetItemId: "0", text: "This clashes with the palette." }] };
  vi.stubGlobal("fetch", vi.fn(async (url, opts) => {
    if (opts.method === "GET") return Response.json({ boards: [board] });
    if (typeof url === "string" && url === `/api/studio/creative-director/boards/${board.id}/suggest-annotation`) {
      expect(JSON.parse(opts.body)).toEqual({ instruction: "point out anything that clashes" });
      return Response.json({ board: updatedBoard });
    }
    throw new Error("unexpected fetch: " + url);
  }));
  const user = userEvent.setup();
  render(<CreativeDirector />);
  await screen.findByRole("heading", { name: "Existing board" });
  const annotateButton = screen.getByRole("button", { name: "Annotate with Yandé" });
  expect(annotateButton).toBeDisabled();
  await user.type(screen.getByLabelText("Ask Yandé to annotate an existing item on this board"), "point out anything that clashes");
  expect(annotateButton).toBeEnabled();
  await user.click(annotateButton);
  expect(await screen.findByText("Added Yandé's annotation to the board.")).toBeVisible();
  expect(await screen.findByText("This clashes with the palette.")).toBeVisible();
});

it("surfaces the real server error verbatim when Yandé can't propose an annotation, rather than claiming success", async () => {
  const board = { title: "Existing board", id: "board-ui", items: [{ kind: "note", text: "Seed note." }] as unknown[] };
  vi.stubGlobal("fetch", vi.fn(async (url, opts) => {
    if (opts.method === "GET") return Response.json({ boards: [board] });
    if (typeof url === "string" && url.endsWith("/suggest-annotation")) {
      return Response.json({ error: "Yande is not connected to an AI provider in this environment." }, { status: 503 });
    }
    throw new Error("unexpected fetch: " + url);
  }));
  const user = userEvent.setup();
  render(<CreativeDirector />);
  await screen.findByRole("heading", { name: "Existing board" });
  await user.type(screen.getByLabelText("Ask Yandé to annotate an existing item on this board"), "anything");
  await user.click(screen.getByRole("button", { name: "Annotate with Yandé" }));
  expect(await screen.findByText("Yande is not connected to an AI provider in this environment.")).toBeVisible();
});
