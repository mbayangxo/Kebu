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

vi.mock("@/app/components/create/cutout-studio", () => ({
  CutoutStudio: ({src,upload,onSaved}:{src:string;upload:(file:File)=>Promise<{ok:boolean;url?:string}>;onSaved:(url:string)=>void}) =>
    <button onClick={async () => {
      const saved = await upload(new File(["export"],"cutout.png",{type:"image/png"}));
      if (saved.ok) onSaved(saved.url!);
    }}>Save {src}</button>,
}));

it("opens a private image and saves a separate board frame without replacing the source", async () => {
  const source = {id:"reference-one",kind:"original",filename:"Portrait.png",notes:"Keep this",created_at:"2026-12-01"};
  const frame = {...source,id:"new-frame",kind:"frame",filename:"Cutout.png",notes:"New frame"};
  const fetcher = vi.fn()
    .mockResolvedValueOnce(Response.json({items:[source],canEdit:true}))
    .mockResolvedValueOnce(new Response(new Uint8Array([137,80,78,71,13,10,26,10])))
    .mockResolvedValueOnce(Response.json({id:frame.id},{status:201}))
    .mockResolvedValueOnce(Response.json({items:[frame,source],canEdit:true}));
  vi.stubGlobal("fetch",fetcher);
  const revoke = vi.fn();
  vi.stubGlobal("URL",class extends URL {
    static createObjectURL = () => "blob:private";
    static revokeObjectURL = revoke;
  });
  const user = userEvent.setup();
  render(<ReferenceArchive boardId="board-one" />);
  await user.click(screen.getByText("Reference archive"));
  await user.click(await screen.findByText("Edit cutout"));
  await user.click(await screen.findByText("Save blob:private"));
  await screen.findByText("New frame");
  expect(screen.getByText("Keep this")).toBeTruthy();
  expect(fetcher.mock.calls[1][0]).toContain("board=board-one&id=reference-one");
  const [url, request] = fetcher.mock.calls[2];
  expect(url).toBe("/api/studio/creative-director/references?board=board-one");
  expect(request.method).toBe("POST");
  expect(request.body.get("kind")).toBe("frame");
  expect(request.body.get("notes")).toContain("reference-one");
  expect(request.body.get("file").name).toBe("cutout.png");
  expect(revoke).toHaveBeenCalledWith("blob:private");
});
