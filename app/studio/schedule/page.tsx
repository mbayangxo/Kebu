import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loadActiveWorkspaceScope } from "@/lib/account/server-workspace";
import { AppShell } from "@/app/components/app-shell";
import { KEBU } from "@/lib/kebu-brand";
import { StudioSchedulePanel } from "@/app/components/studio/studio-schedule-panel";
import { StudioContentBoard } from "@/app/components/studio/studio-content-board";

export default async function StudioSchedulePage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/studio/schedule");

  const workspace = await loadActiveWorkspaceScope(supabase, user.id);

  let designQuery = supabase
    .from("create_designs")
    .select("id, title, design_type")
    .eq("owner_id", user.id)
    .order("updated_at", { ascending: false })
    .limit(60);
  designQuery = workspace.activeBusinessId ? designQuery.eq("business_id", workspace.activeBusinessId) : designQuery.is("business_id", null);

  let videoQuery = supabase.from("studio_video_projects").select("id, title").order("updated_at", { ascending: false }).limit(60);
  videoQuery = workspace.activeBusinessId ? videoQuery.eq("business_id", workspace.activeBusinessId) : videoQuery.is("business_id", null);

  let campaignQuery = supabase.from("studio_campaign_projects").select("id, title").order("updated_at", { ascending: false }).limit(60);
  campaignQuery = workspace.activeBusinessId ? campaignQuery.eq("business_id", workspace.activeBusinessId) : campaignQuery.is("business_id", null);

  let postsQuery = supabase
    .from("scheduled_posts")
    .select("id, studio_design_id, studio_video_project_id, campaign_id, caption, platforms, scheduled_at, status, platform_results, error, last_attempt_at")
    .order("scheduled_at", { ascending: false })
    .limit(100);
  postsQuery = workspace.activeBusinessId ? postsQuery.eq("business_id", workspace.activeBusinessId) : postsQuery.is("business_id", null);

  const [designsResult, videosResult, campaignsResult, postsResult] = await Promise.all([
    designQuery,
    videoQuery,
    campaignQuery.then((r) => r, () => ({ data: null })),
    postsQuery.then((r) => r, () => ({ data: null })),
  ]);

  const designs = designsResult.data ?? [];
  const videos = videosResult.data ?? [];
  const campaigns = campaignsResult.data ?? [];
  const posts = (postsResult.data ?? []) as {
    id: string;
    studio_design_id: string | null;
    studio_video_project_id: string | null;
    campaign_id: string | null;
    caption: string;
    platforms: string[];
    scheduled_at: string;
    status: string;
    platform_results: Record<string, { status: string; error?: string }>;
    error: string | null;
    last_attempt_at: string | null;
  }[];

  return (
    <AppShell title="Studio — Schedule">
      <div className="min-h-screen bg-[#FFFCF8]">
        <nav
          className="sticky top-0 z-40 flex h-12 items-center gap-4 border-b bg-[#FFFCF8]/95 px-4 backdrop-blur sm:px-6"
          style={{ borderColor: KEBU.border }}
        >
          <Link href="/dashboard" className="text-[9px] font-semibold text-black/55">← Kebu</Link>
          <span className="text-black/15">|</span>
          <Link href="/studio" className="text-[9px] font-semibold text-black/45">Studio</Link>
          <Link href="/studio/campaigns" className="hidden text-[9px] text-black/45 sm:block">Campaigns</Link>
          <Link href="/studio/schedule" className="hidden text-[10px] font-semibold sm:block">Schedule</Link>
        </nav>
        <main className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
          <h1 className="mb-4 text-xl font-bold" style={{ color: KEBU.black }}>Content schedule</h1>
          <StudioContentBoard designs={designs} videos={videos} />
          <details className="mt-8 rounded-xl border p-4">
          <summary className="cursor-pointer font-semibold">Existing scheduled posts</summary>
          <p className="mt-1 text-sm" style={{ color: KEBU.muted }}>
            Queue a Studio design or video to post at a future time. Posting actually reaches Instagram, Facebook
            or TikTok only once a real connected account for that platform exists — until then every attempt is
            logged honestly as &ldquo;no connected account&rdquo;, never faked.
          </p>
          <StudioSchedulePanel
            designs={designs.map((d) => ({ id: d.id, title: d.title, type: d.design_type }))}
            videos={videos.map((v) => ({ id: v.id, title: v.title }))}
            campaigns={campaigns.map((c) => ({ id: c.id, title: c.title }))}
            initialPosts={posts.map((p) => ({
              id: p.id,
              studioDesignId: p.studio_design_id,
              studioVideoProjectId: p.studio_video_project_id,
              campaignId: p.campaign_id,
              caption: p.caption,
              platforms: p.platforms as ("instagram" | "facebook" | "tiktok")[],
              scheduledAt: p.scheduled_at,
              status: p.status as never,
              platformResults: p.platform_results,
              error: p.error,
              lastAttemptAt: p.last_attempt_at,
            }))}
          />
          </details>
        </main>
      </div>
    </AppShell>
  );
}
