import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { loadActiveWorkspaceScope } from "@/lib/account/server-workspace";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { requireUser } from "@/lib/create/auth";
import { createAdminClient } from "@/lib/supabase/admin";

const bucket = "creative-references";
const limit = 20 * 1024 * 1024;
const fields = "id,board_id,creator_id,kind,notes,filename,bytes,digest,created_at";
const headers = { "Cache-Control": "private, no-store" };
const fail = (error: string, status = 400) => Response.json({ error }, { status, headers });
const digest = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const kinds = z.enum(["original","frame","moodboard","approved","rejected","instruction","decision"]);

async function archive(req: Request) {
  const blocked = assertSameOriginMutation(req) ?? builderRateLimit(req);
  if (blocked) return blocked;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const params = new URL(req.url).searchParams;
  const board = params.get("board");
  const id = params.get("id");
  if (!board || !z.uuid().safeParse(board).success || (id !== null && !z.uuid().safeParse(id).success))
    return fail("Invalid board or reference.");
  const scope = await loadActiveWorkspaceScope(supabase, user.id);
  const { data: parent, error } = await supabase.from("studio_creative_director_boards")
    .select("owner_id,business_id").eq("id", board).maybeSingle();
  if (error || !parent || parent.business_id !== scope.activeBusinessId ||
      (!parent.business_id && parent.owner_id !== user.id)) return fail("Board unavailable.", 404);
  const canEdit = !parent.business_id || ["founder","administrator","developer","designer"].includes(scope.role ?? "");
  if (req.method !== "GET" && !canEdit)
    return fail("Board edit permission required.", 403);

  const query = supabase.from("creative_references").select(fields).eq("board_id", board);
  if (req.method === "GET" && !id) {
    const offset = Number(params.get("offset") ?? 0);
    if (!Number.isSafeInteger(offset) || offset < 0) return fail("Invalid offset.");
    const kind = kinds.optional().safeParse(params.get("kind") ?? undefined);
    if (!kind.success) return fail("Invalid record type.");
    const filtered = kind.data ? query.eq("kind", kind.data) : query;
    const result = await filtered.order("created_at", { ascending: false }).order("id").range(offset,offset+50);
    if (result.error) return fail("Archive unavailable.", 503);
    return Response.json({ items: result.data.slice(0,50), hasMore: result.data.length > 50, canEdit }, { headers });
  }

  const admin = createAdminClient();
  const files = admin.storage.from(bucket);
  if (req.method === "POST") {
    const size = Number(req.headers.get("content-length"));
    if (!size || size > limit + 65536) return fail("Upload one file of up to 20 MB.", 413);
    const body = await req.formData().catch(() => null);
    const kind = kinds.safeParse(body?.get("kind"));
    const notes = String(body?.get("notes") ?? "").trim();
    const file = body?.get("file");
    if (!kind.success || notes.length > 4000 || (!notes && !file)) return fail("Add a file or note.");
    if (file && (!(file instanceof File) || !file.size || file.size > limit || !file.name || file.name.length > 200))
      return fail("Invalid file or filename.");
    const key = randomUUID();
    const data = file instanceof File ? Buffer.from(await file.arrayBuffer()) : null;
    const path = board + "/" + key;
    if (data) {
      const uploaded = await files.upload(path, data, { contentType: "application/octet-stream", upsert: false });
      if (uploaded.error) return fail("Original could not be stored.", 503);
    }
    const result = await admin.from("creative_references").insert({ id:key, board_id:board,
      creator_id:user.id, kind:kind.data, notes, filename:file instanceof File ? file.name : null,
      bytes:data?.length ?? null, digest:data ? digest(data) : null });
    if (result.error) {
      if (data && (await files.remove([path])).error) console.error("Archive cleanup required",key);
      return fail("Reference could not be saved.", 503);
    }
    return Response.json({ id:key }, { status:201, headers });
  }

  if (!id) return fail("Choose a reference.");
  const { data: row, error: missing } = await query.eq("id", id).maybeSingle();
  if (missing || !row) return fail("Reference unavailable.", 404);
  const path = row.board_id + "/" + row.id;
  if (req.method === "DELETE") {
    if (row.creator_id !== user.id && !["administrator","founder"].includes(scope.role ?? ""))
      return fail("Only the creator or a workspace administrator can remove this.",403);
    if (row.filename && (await files.remove([path])).error) return fail("File removal failed. Retry.",503);
    const removed = await admin.from("creative_references").delete().eq("board_id",board).eq("id",id);
    if (removed.error) return fail("Archive record removal failed. Retry.",503);
    return new Response(null, { status:204, headers });
  }
  if (!row.filename) return fail("This entry has no file.",404);
  const original = await files.download(path);
  if (!original.data || original.error) return fail("Original unavailable.",503);
  const bytes = Buffer.from(await original.data.arrayBuffer());
  if (bytes.length !== row.bytes || digest(bytes) !== row.digest) return fail("File integrity check failed.",502);
  return new Response(new Uint8Array(bytes), { headers: { ...headers,
    "X-Content-Type-Options":"nosniff", "Content-Type":"application/octet-stream",
    "Content-Disposition":"attachment; filename*=UTF-8''" + encodeURIComponent(row.filename) } });
}

export { archive as GET, archive as POST, archive as DELETE };
