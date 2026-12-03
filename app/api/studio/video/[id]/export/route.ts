import { NextResponse } from "next/server";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { createServiceClient } from "@/lib/opportunity/admin";
import { loadActiveWorkspaceScope } from "@/lib/account/server-workspace";
import { parseStudioComposition, type CompositionClip } from "@/lib/studio/composition";
import { resolveTrustedStudioMedia } from "@/lib/studio/trusted-media";
import { renderCompositionToVideoFile, withTempDir } from "@/lib/studio/video-render";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";
// 300s is not just this route's chosen limit — it is Vercel Hobby's absolute
// ceiling (default *and* maximum on Hobby; Pro/Enterprise can go to 800s, or
// 1800s beta). Raising this number does nothing on Hobby. A long/complex
// composition (many clips — each clip's source media is fetched serially
// before encoding — plus a heavier filter_complex graph: overlays, drawtext,
// per-clip audio mixing) can still exceed 300s of real wall-clock time even
// with the ffmpeg binary itself now fixed, and Vercel kills the function with
// a 504 (FUNCTION_INVOCATION_TIMEOUT) when it does — that is a platform
// ceiling this route cannot work around on the current plan, not a bug here.
export const maxDuration = 300;

type Params = { params: Promise<{ id: string }> };

/**
 * Real server-side NLE render: cuts/concatenates/overlays the project's actual
 * timeline (trim/speed/volume/fades/captions/text+rect graphics/soundtrack) with a
 * real `ffmpeg` process and uploads a real, playable MP4 — distinct from the
 * client-side canvas "Export video" (quick WebM preview) already on this page.
 */
export async function POST(req: Request, { params }: Params) {
  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId } = await params;
  const workspace = await loadActiveWorkspaceScope(supabase, user.id);

  let projectQuery = supabase
    .from("studio_video_projects")
    .select("id, title, composition, owner_id, business_id")
    .eq("id", projectId);
  projectQuery = workspace.activeBusinessId
    ? projectQuery.eq("business_id", workspace.activeBusinessId)
    : projectQuery.is("business_id", null);
  const { data: project, error } = await projectQuery.maybeSingle();

  if (error || !project) {
    return NextResponse.json(
      { error: error?.message?.includes("does not exist") ? "Video projects missing. Apply migration 075." : "Project not found." },
      { status: error?.message?.includes("does not exist") ? 503 : 404 },
    );
  }

  let composition;
  try {
    composition = parseStudioComposition(project.composition);
  } catch {
    return NextResponse.json({ error: "Project composition is corrupt." }, { status: 500 });
  }

  const businessId: string | null = project.business_id ?? null;
  const ownerId: string = project.owner_id;

  // Create the tracking row with the user's own session (RLS-scoped) before rendering,
  // so a crash mid-render still leaves an honest "rendering" (never silently missing) row.
  const { data: exportRow, error: insertErr } = await supabase
    .from("studio_video_exports")
    .insert({ project_id: projectId, owner_id: ownerId, business_id: businessId, requested_by: user.id, status: "rendering" })
    .select("id")
    .single();
  if (insertErr || !exportRow) {
    return NextResponse.json(
      {
        error: insertErr?.message?.includes("does not exist")
          ? "Video render tracking missing. Apply the latest migration (studio_video_exports)."
          : "Could not start the render.",
      },
      { status: insertErr?.message?.includes("does not exist") ? 503 : 500 },
    );
  }
  const exportId = exportRow.id as string;

  const markFailed = async (message: string) => {
    // Sanitize before it ever reaches the DB: this `error` column is read back
    // raw by GET below, so a raw ffmpeg stderr line or filesystem path stored
    // here would leak straight through to the owner's render-history view.
    await supabase
      .from("studio_video_exports")
      .update({ status: "failed", error: sanitizeApiError(message, "Render failed.").slice(0, 2000), completed_at: new Date().toISOString() })
      .eq("id", exportId);
  };

  // Every clip's sourceUrl must be a real, already-uploaded-to-this-workspace Studio
  // media file before the server fetches it — never fetch an arbitrary caller-supplied URL.
  const untrusted = new Set<string>();
  const resolveSource = async (clip: CompositionClip) => {
    if (!clip.sourceUrl) return { error: "Clip has no media." };
    const trusted = await resolveTrustedStudioMedia(supabase, clip.sourceUrl, businessId, ownerId);
    if (!trusted) {
      untrusted.add(clip.sourceUrl);
      return { error: "Render only uses media already uploaded to this Kebu workspace." };
    }
    const res = await fetch(trusted);
    if (!res.ok) return { error: `Could not fetch "${clip.name || clip.id}" media for render.` };
    const bytes = new Uint8Array(await res.arrayBuffer());
    const ext = trusted.split("?")[0]!.split(".").pop()?.slice(0, 8) || "bin";
    return { path: await writeTemp(bytes, ext) };
  };

  let tempFiles: string[] = [];
  async function writeTemp(bytes: Uint8Array, ext: string): Promise<string> {
    // scratchDir is always an OS temp dir from mkdtemp(tmpdir()) (see withTempDir
    // below) — never anything under the project tree — but Turbopack's build-time
    // tracer can't prove that for a plain local variable, and its own diagnostic
    // confirms it falls back to tracing (and bundling into this function) the
    // entire project when it can't: "Dynamic filesystem access causes tracing of
    // the whole project". turbopackIgnore tells it this call is provably outside
    // the project and safe to skip tracing for.
    const path = join(/*turbopackIgnore: true*/ scratchDir, `${crypto.randomUUID()}.${ext}`);
    await writeFile(path, bytes);
    tempFiles.push(path);
    return path;
  }

  let scratchDir = "";
  try {
    const outcome = await withTempDir("kebu-studio-render-", async (dir) => {
      scratchDir = dir;
      tempFiles = [];
      return renderCompositionToVideoFile(composition, {
        outputDir: dir,
        outputName: exportId,
        resolveSource,
      });
    });

    if (!outcome.ok) {
      // outcome.error can be a raw ffmpeg stderr tail (lib/studio/video-render.ts),
      // which can include the render's scratch-directory path — never show that
      // to the client raw.
      const safeError = sanitizeApiError(outcome.error, "Render failed.");
      await markFailed(safeError);
      return NextResponse.json({ error: safeError }, { status: 400 });
    }

    const { readFile } = await import("node:fs/promises");
    const videoBytes = await readFile(outcome.outputPath);

    let uploadClient = supabase;
    try {
      const service = createServiceClient();
      if (service) uploadClient = service;
    } catch {
      /* fall back to the user's own client */
    }

    const storagePath = `${ownerId}/studio/video-exports/${projectId}/${exportId}.mp4`;
    const { error: upErr } = await uploadClient.storage.from("site-assets").upload(storagePath, videoBytes, {
      contentType: "video/mp4",
      upsert: true,
    });
    if (upErr) {
      await markFailed(`Render succeeded but upload failed: ${sanitizeApiError(upErr.message)}`);
      return NextResponse.json({ error: "Render succeeded but the file could not be stored." }, { status: 500 });
    }

    const { data: pub } = uploadClient.storage.from("site-assets").getPublicUrl(storagePath);
    const outputUrl = pub.publicUrl;

    const { data: updated, error: updateErr } = await supabase
      .from("studio_video_exports")
      .update({
        status: "completed",
        output_url: outputUrl,
        duration_ms: outcome.durationMs,
        width: outcome.width,
        height: outcome.height,
        warnings: outcome.warnings,
        completed_at: new Date().toISOString(),
      })
      .eq("id", exportId)
      .select("id, status, output_url, duration_ms, width, height, warnings")
      .single();
    if (updateErr || !updated) {
      return NextResponse.json({ error: "Render completed but the record could not be saved." }, { status: 500 });
    }

    return NextResponse.json({
      export: {
        id: updated.id,
        status: updated.status,
        downloadUrl: updated.output_url,
        durationMs: updated.duration_ms,
        width: updated.width,
        height: updated.height,
        warnings: updated.warnings,
      },
    });
  } catch (err) {
    const message = untrusted.size
      ? "Render only uses media already uploaded to this Kebu workspace."
      : sanitizeApiError(err instanceof Error ? err.message : undefined, "Render failed unexpectedly.");
    await markFailed(message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function GET(_req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase } = auth;
  const { id: projectId } = await params;

  const { data, error } = await supabase
    .from("studio_video_exports")
    .select("id, status, output_url, duration_ms, width, height, warnings, error, created_at, completed_at")
    .eq("project_id", projectId)
    .order("created_at", { ascending: false })
    .limit(20);

  if (error) {
    return NextResponse.json(
      { error: error.message.includes("does not exist") ? "Video render tracking missing. Apply the latest migration." : sanitizeApiError(error.message) },
      { status: error.message.includes("does not exist") ? 503 : 500 },
    );
  }

  return NextResponse.json({
    exports: (data ?? []).map((row) => ({
      id: row.id,
      status: row.status,
      downloadUrl: row.output_url,
      durationMs: row.duration_ms,
      width: row.width,
      height: row.height,
      warnings: row.warnings,
      error: row.error,
      createdAt: row.created_at,
      completedAt: row.completed_at,
    })),
  });
}
