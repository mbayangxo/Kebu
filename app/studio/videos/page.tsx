import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/app/components/app-shell";
import { KEBU } from "@/lib/kebu-brand";
import { createClient } from "@/lib/supabase/server";
import { loadActiveWorkspaceScope } from "@/lib/account/server-workspace";
import { StudioVideoLibrary } from "@/app/components/studio/studio-video-library";

/**
 * All Studio video projects for the active Kebu space — the full list
 * `app/studio/page.tsx`'s "Recent work" preview only ever showed the two
 * most recent of. No dedicated page existed for this before (item 15 audit:
 * the dashboard's "See all →" link for Recent work pointed at the
 * designs-only library, and video projects had no rename/duplicate/delete
 * UI anywhere even though the delete/rename API already existed).
 */
export default async function StudioVideosPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/studio/videos");

  const workspace = await loadActiveWorkspaceScope(supabase, user.id);

  let query = supabase
    .from("studio_video_projects")
    .select("id, title, width, height, edit_mode, business_id, updated_at")
    .order("updated_at", { ascending: false })
    .limit(48);
  query = workspace.activeBusinessId
    ? query.eq("business_id", workspace.activeBusinessId)
    : query.is("business_id", null);
  const { data } = await query;

  return (
    <AppShell title="Videos">
      <main className="mx-auto max-w-[1200px] px-5 py-8 sm:px-8">
        <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.22em]" style={{ color: KEBU.orange }}>
          Kebu Studio
        </p>
        <h1 className="text-3xl font-bold" style={{ fontFamily: "var(--font-fraunces)" }}>
          Video projects
        </h1>
        <p className="mt-1 text-sm" style={{ color: KEBU.muted }}>
          Timeline, captions, sound and motion — every project in the current Kebu space.
        </p>
        <Link href="/studio" className="mt-4 inline-block text-xs font-bold underline" style={{ color: KEBU.orange }}>
          ← Studio
        </Link>
        <div className="mt-6">
          <StudioVideoLibrary initial={data ?? []} />
        </div>
      </main>
    </AppShell>
  );
}
