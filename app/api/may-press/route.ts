import { createReadStream } from "node:fs";
import { access } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import JSZip from "jszip";
import { maylecorAboutMayBlocks } from "@/lib/create/maylecor-about-bio";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const projectId = "c11f9749-2d33-46d1-9649-8d762db4ce25";
const filenames = ["yaw-laa-taan-cover.png", "press-photoshoot.png"];
const privateHeaders = { "Cache-Control": "private, no-store" };

export async function GET() {
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();

  if (!user?.email_confirmed_at || !user.email) {
    return new Response("Sign in required", { status: 401, headers: privateHeaders });
  }
  if (user.app_metadata.may_press_email !== user.email) {
    const { data } = await db.from("projects").select("owner_id").eq("id", projectId).single();
    if (data?.owner_id !== user.id) {
      return new Response("Approval required", { status: 403, headers: privateHeaders });
    }
  }

  const assets = filenames.map((name) => ({ name, path: join(process.cwd(), "public", "templates", "maylecor", name) }));
  try {
    await Promise.all(assets.map(({ path }) => access(path)));
  } catch {
    return new Response("Artwork unavailable", { status: 503, headers: privateHeaders });
  }

  const zip = new JSZip();
  zip.file("May-Lecor.txt", maylecorAboutMayBlocks().map(({ heading, body }) => heading + "\n" + body).join("\n\n"));
  for (const { name, path } of assets) zip.file(name, createReadStream(path));
  const archive = zip.generateNodeStream({ streamFiles: true }) as Readable;
  // Node returns a native Web stream. Its declaration differs from the DOM declaration used by Response.
  const stream = Readable.toWeb(archive) as unknown as ReadableStream<Uint8Array>;
  return new Response(stream, {
    headers: {
      ...privateHeaders,
      "Content-Type": "application/zip",
      "Content-Disposition": "attachment; filename=May-Lecor-Press.zip",
    },
  });
}
