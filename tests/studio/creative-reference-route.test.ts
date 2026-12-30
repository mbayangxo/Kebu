import { beforeEach, expect, it, vi } from "vitest";
import { GET, POST, DELETE } from "@/app/api/studio/creative-director/references/route";

const board = crypto.randomUUID();
const business = crypto.randomUUID();
const actor = crypto.randomUUID();
let role = "designer";
let entry: Record<string, unknown> | null;
let original: Buffer | null;
const remove = vi.fn(async () => { original = null; return { error:null }; });
const constraint = vi.fn();
const page = vi.fn(async () => ({data: Array.from({length:51}, (_,id) => ({id})), error:null}));
const storage = {
  upload: vi.fn(async (_path:string, bytes:Buffer) => { original = Buffer.from(bytes); return {error:null}; }),
  download: vi.fn(async () => ({data:original && new Blob([new Uint8Array(original)])})),
  remove,
};
vi.mock("@/lib/create/auth", () => ({requireUser: async () => ({
  user:{id:actor}, supabase:{from:(table:string) => ({
    select(){return this;}, eq(key:string,value:string){constraint(key,value);return this;}, order(){return this;}, range:page,
    maybeSingle: async () => ({data:table === "creative_references" ? entry : {business_id:business,owner_id:actor}}),
  })},
})}));
vi.mock("@/lib/account/server-workspace", () => ({loadActiveWorkspaceScope:async()=>({activeBusinessId:business,role})}));
vi.mock("@/lib/supabase/admin", () => ({createAdminClient:()=>({
  storage:{from:()=>storage},
  from:()=>({
    insert:async(value:Record<string,unknown>)=>{entry=value;return {error:null};},
    delete(){return this;}, eq(){entry=null;return this;},
  }),
})}));
const url = "http://localhost/api/studio/creative-director/references?board="+board;
function upload() {
  const body = new FormData();
  body.set("file",new File(["original bytes"],"a.png"));
  body.set("kind","frame");
  return POST(new Request(url,{method:"POST",body,headers:{"content-length":"512",host:"localhost",origin:"http://localhost"}}));
}
beforeEach(() => { vi.clearAllMocks(); role="designer"; entry=null; original=null; });
it("returns an unchanged attachment, refuses corrupted storage and deletes the archived file", async () => {
  const saved = await upload();
  expect(saved.status).toBe(201);
  const {id} = await saved.json();
  const link = url+"&id="+id;
  const result = await GET(new Request(link));
  expect(result.headers.get("content-disposition")).toContain("attachment");
  expect(await result.text()).toBe("original bytes");
  original = Buffer.from("modified bytes");
  expect((await GET(new Request(link))).status).toBe(502);
  expect((await DELETE(new Request(link,{method:"DELETE"}))).status).toBe(204);
  expect(remove).toHaveBeenCalledWith([board+"/"+id]);
  expect((await GET(new Request(link))).status).toBe(404);
});
it("denies viewer uploads before any privileged storage access", async () => {
  role="viewer";
  expect((await upload()).status).toBe(403);
  expect(storage.upload).not.toHaveBeenCalled();
});

it("filters by board and record type before pagination and reports read-only access", async () => {
  role = "viewer";
  const response = await GET(new Request(url + "&kind=decision&offset=50"));
  const result = await response.json();
  expect(result.canEdit).toBe(false);
  expect(result.items).toHaveLength(50);
  expect(result.hasMore).toBe(true);
  expect(constraint).toHaveBeenCalledWith("board_id",board);
  expect(constraint).toHaveBeenCalledWith("kind","decision");
  expect(page).toHaveBeenCalledWith(50,100);
  expect((await GET(new Request(url + "&kind=unknown"))).status).toBe(400);
  expect(page).toHaveBeenCalledTimes(1);
});
