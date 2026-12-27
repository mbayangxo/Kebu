// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ReferenceArchive } from "@/app/studio/director/reference-archive";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("shows authorized controls, filters the whole archive, and clears stale data on loss of access", async () => {
  const entry = {id:"one",kind:"instruction",notes:"Preserve the logo",created_at:"2026-12-01"};
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json({items:[entry],canEdit:true,hasMore:true}))
    .mockResolvedValueOnce(Response.json({items:[{...entry, kind:"approved",notes:"Approved logo"}],canEdit:false,hasMore:false}))
    .mockResolvedValueOnce(new Response(null,{status:403}));
  vi.stubGlobal("fetch",fetcher);
  const user = userEvent.setup();
  render(<ReferenceArchive boardId="board-one" />);
  await user.click(screen.getByText("Reference archive"));
  await screen.findByText("Preserve the logo");
  expect(screen.getByText("Delete record")).toBeTruthy();
  await user.selectOptions(screen.getByLabelText("Show records"),"approved");
  await screen.findByText("Approved logo");
  expect(fetcher.mock.calls[1][0]).toContain("board=board-one&offset=0&kind=approved");
  expect(screen.queryByText("Delete record")).toBeNull();
  expect(screen.queryByText("Older")).toBeNull();
  expect(screen.queryByText("Save reference or note")).toBeNull();
  await user.click(screen.getByText("Refresh"));
  await screen.findByText(/Could not load the archive/);
  expect(screen.queryByText("Approved logo")).toBeNull();
});
