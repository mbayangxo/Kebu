import type { SupabaseClient } from "@supabase/supabase-js";
import { ensureProjectPagesBeforePublish } from "@/lib/create/ensure-project-pages";
import { buildSnapshotFromDb } from "@/lib/create/persist-site";
import { validateWebsiteDefinition } from "@/lib/create/website-schema";
import { liveSiteUrl } from "@/lib/create/site-urls";

/**
 * Push a project's current DB snapshot to a live public deployment.
 * Used by Publish API and owner portfolio auto-go-live.
 */
export async function goLiveWebsiteProject(opts: {
  supabase: SupabaseClient;
  userId: string;
  projectId: string;
  subdomain: string;
  businessId?: string | null;
}): Promise<
  | { ok: true; publicPath: string; liveUrl: string; plannedKebuAfricaUrl: string | null }
  | { ok: false; error: string; detail?: string }
> {
  const { supabase, userId, projectId, subdomain, businessId } = opts;
  const normalized = subdomain.trim().toLowerCase();

  await ensureProjectPagesBeforePublish(supabase, projectId);

  const snapshot = await buildSnapshotFromDb(supabase, projectId);
  if (!snapshot) {
    return { ok: false, error: "Could not build site snapshot." };
  }

  const validated = validateWebsiteDefinition(snapshot);
  if (!validated.ok) {
    return { ok: false, error: "Site failed validation before go-live.", detail: validated.error };
  }

  const publicPath = `/sites/${normalized}`;
  if (typeof validated.data.seo?.showStorefrontAisles === "boolean") {
    const { data, error } = await supabase.rpc("publish_shop_snapshot", {
      p_project_id: projectId,
      p_subdomain: normalized,
      p_snapshot: validated.data,
    });
    if (error || !data) {
      return {
        ok: false,
        error: error?.code === "PT409"
          ? "Subdomain is already published or reserved by another project."
          : "Could not publish the storefront.",
      };
    }
  } else {
    const { data: existingLive } = await supabase
      .from("deployments")
      .select("id, project_id")
      .eq("subdomain", normalized)
      .eq("status", "live")
      .maybeSingle();

    if (existingLive && existingLive.project_id !== projectId) {
      return { ok: false, error: "Subdomain is already published by another project." };
    }

    if (existingLive) {
      await supabase.from("deployments").update({ status: "superseded" }).eq("id", existingLive.id);
    }

    const publishedAt = new Date().toISOString();
    const { data: deployment, error: depErr } = await supabase
      .from("deployments")
      .insert({
        project_id: projectId,
        subdomain: normalized,
        snapshot: validated.data,
        status: "live",
        published_by: userId,
        public_path: publicPath,
        published_at: publishedAt,
      })
      .select("id")
      .single();

    if (depErr || !deployment) {
      return {
        ok: false,
        error: depErr?.message?.includes("does not exist")
          ? "Deployments table missing. Apply migration 008."
          : "Could not publish.",
        detail: depErr?.message,
      };
    }

    const { error: projectErr } = await supabase
      .from("projects")
      .update({
        status: "published",
        subdomain: normalized,
        published_at: publishedAt,
        updated_at: publishedAt,
      })
      .eq("id", projectId);

    if (projectErr) {
      await supabase.from("deployments").update({ status: "failed" }).eq("id", deployment.id);
      return {
        ok: false,
        error: "Published snapshot saved but project status failed. Retry publish.",
        detail: projectErr.message,
      };
    }
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") || "";
  const liveUrl = liveSiteUrl(normalized) ?? (appUrl ? `${appUrl}${publicPath}` : publicPath);
  const plannedKebuAfricaUrl = `https://${normalized}.kebu.africa`;

  if (businessId) {
    const website = liveUrl.startsWith("http") ? liveUrl : appUrl ? `${appUrl}${publicPath}` : publicPath;
    await supabase.from("businesses").update({ website }).eq("id", businessId);
  }

  const { data: lastVer } = await supabase
    .from("website_versions")
    .select("version_number")
    .eq("project_id", projectId)
    .order("version_number", { ascending: false })
    .limit(1)
    .maybeSingle();

  const { error: versionErr } = await supabase.from("website_versions").insert({
    project_id: projectId,
    version_number: (lastVer?.version_number ?? 0) + 1,
    label: "Published",
    snapshot: validated.data,
    created_by: userId,
  });

  if (versionErr) {
    // Site is live; version history is best-effort.
  }

  return { ok: true, publicPath, liveUrl, plannedKebuAfricaUrl };
}

/** True when project was seeded as owner May Lecor / K-Direction portfolio. */
export function isOwnerPortfolioDescription(description: string | null | undefined): boolean {
  const d = description ?? "";
  return (
    d.includes("portfolio:maylecor") ||
    d.includes("portfolio:kdirection") ||
    d.includes("portfolio:dklns") ||
    d.includes("portfolio:ndaoan") ||
    d.includes("portfolio:rect") ||
    d.includes("portfolio:mayjorgood")
  );
}

export async function projectIsOwnerPortfolio(
  supabase: SupabaseClient,
  projectId: string,
): Promise<boolean> {
  const { data } = await supabase
    .from("projects")
    .select("description")
    .eq("id", projectId)
    .maybeSingle();
  return isOwnerPortfolioDescription(data?.description);
}
