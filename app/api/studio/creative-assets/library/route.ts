import { NextResponse } from "next/server";
import { requireUser } from "@/lib/create/auth";
import { listMyCreativeAssetLibrary } from "@/lib/studio/creative-assets-marketplace";

export const dynamic = "force-dynamic";

/** My acquired (free, owned) creative assets — the ones usable right now in Studio. */
export async function GET() {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;

  const result = await listMyCreativeAssetLibrary(auth.supabase, auth.user.id);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

  return NextResponse.json({
    items: result.items
      .filter((i) => i.asset)
      .map((i) => ({
        id: i.id,
        acquiredAt: i.created_at,
        // The real license terms as they read when this was acquired (see
        // lib/studio/creative-asset-license.ts) — never the listing's possibly-since-edited
        // current note. A row acquired before this snapshot existed falls back to the live
        // note, honestly flagged, rather than silently presenting it as if it were captured.
        license: i.license_terms
          ? { noteAtAcquisition: i.license_terms.noteAtAcquisition, capturedAt: i.license_terms.capturedAt, isSnapshot: true }
          : { noteAtAcquisition: i.asset!.license_note, capturedAt: null, isSnapshot: false },
        asset: {
          id: i.asset!.id,
          kind: i.asset!.kind,
          name: i.asset!.name,
          fileUrl: i.asset!.file_url,
          previewUrl: i.asset!.preview_url,
          licenseNote: i.asset!.license_note,
        },
      })),
  });
}
