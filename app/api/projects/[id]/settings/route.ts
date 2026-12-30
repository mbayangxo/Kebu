import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, logCreate } from "@/lib/create/auth";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { mergeSiteCommerce } from "@/lib/create/site-commerce";
import { siteSeoSchema, validateCustomCss } from "@/lib/create/site-seo";
import { themeSchema } from "@/lib/create/website-schema";
import { SITE_VISIBILITY_MODES } from "@/lib/create/site-visibility";
import { builderRateLimit } from "@/lib/api-guard";
import { recalculateReadinessForProject } from "@/lib/kebu-id/recalculate-hooks";
import { hashSitePassword, sitePasswordSecret } from "@/lib/create/site-password";
import {
  assertProjectEditorAccess,
  dbForProjectAccess,
} from "@/lib/create/project-access";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const settingsSchema = z.object({
  subdomain: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .min(3)
    .max(48)
    .optional(),
  seo: siteSeoSchema.partial().optional(),
  theme: themeSchema.partial().optional(),
  /** Set a site password (empty string = remove password). */
  sitePassword: z.string().max(128).optional(),
  /** Toggle password gate on/off without changing the stored hash. */
  sitePasswordEnabled: z.boolean().optional(),
  visibility: z.object({
    mode: z.enum(SITE_VISIBILITY_MODES),
    launchAt: z.iso.datetime().nullable(),
    message: z.string().trim().max(240).nullable(),
  }).optional(),
  /** Yande Customer Agent — live toggle, takes effect immediately, no re-publish needed. */
  yandeCustomerAgentEnabled: z.boolean().optional(),
  /**
   * AI Independence — project-level toggle. FALSE turns off every Yande/AI
   * request for this project, regardless of the owner's account-level
   * setting (see lib/yande/ai-independence.ts). Live immediately, like the
   * Yande Customer Agent toggle above; never requires re-publishing, and
   * never blocks manual editing, rendering, export or publishing.
   */
  aiEnabled: z.boolean().optional(),
});

/** Update publish subdomain + SEO/favicon settings for an owned project. */
export async function PATCH(req: Request, { params }: Params) {
  const csrf = assertSameOriginMutation(req);
  if (csrf) return csrf;

  const limited = builderRateLimit(req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id } = await params;

  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: "Invalid project id." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = settingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input.", issues: parsed.error.flatten() }, { status: 400 });
  }

  const access = await assertProjectEditorAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId: id,
    action: "settings.patch",
  });
  if (!access) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }
  const db = dbForProjectAccess(supabase, access.via);
  const isOwner = access.via === "owner";

  const { data: project } = await db
    .from("projects")
    .select("id, owner_id, title, subdomain, seo, theme, site_password_enabled, site_password_hash, site_visibility, published_at, yande_customer_agent_enabled, ai_enabled")
    .eq("id", id)
    .maybeSingle();

  if (!project) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  // Subdomain and site-password changes are owner-only (affect published URL and access control).
  if (!isOwner && (parsed.data.subdomain || parsed.data.sitePassword !== undefined || parsed.data.sitePasswordEnabled !== undefined || parsed.data.visibility)) {
    return NextResponse.json({ error: "Only the project owner can change the site address or visibility." }, { status: 403 });
  }

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };

  if (parsed.data.subdomain) {
    const { data: taken } = await supabase
      .from("projects")
      .select("id")
      .eq("subdomain", parsed.data.subdomain)
      .neq("id", id)
      .maybeSingle();

    if (taken) {
      return NextResponse.json({ error: "Subdomain already taken. Choose another." }, { status: 409 });
    }

    const { data: liveOther } = await supabase
      .from("deployments")
      .select("id, project_id")
      .eq("subdomain", parsed.data.subdomain)
      .eq("status", "live")
      .maybeSingle();

    if (liveOther && liveOther.project_id !== id) {
      return NextResponse.json({ error: "Subdomain is live on another project." }, { status: 409 });
    }

    if (project.site_password_hash && project.subdomain !== parsed.data.subdomain && !parsed.data.sitePassword) {
      return NextResponse.json({ error: "Set a new password when changing the address of a password-protected site." }, { status: 409 });
    }
    patch.subdomain = parsed.data.subdomain;
  }

  if (parsed.data.seo) {
    const currentSeo =
      project.seo && typeof project.seo === "object" ? (project.seo as Record<string, unknown>) : {};
    const nextSeo = { ...parsed.data.seo };
    if (nextSeo.commerce !== undefined) {
      nextSeo.commerce = mergeSiteCommerce(nextSeo.commerce, currentSeo.commerce);
      const mergedCommerce = nextSeo.commerce as { preferJokoCheckout?: boolean };
      const wasJoko =
        currentSeo.commerce &&
        typeof currentSeo.commerce === "object" &&
        Boolean((currentSeo.commerce as { preferJokoCheckout?: boolean }).preferJokoCheckout);
      if (mergedCommerce.preferJokoCheckout && !wasJoko) {
        const { assertProjectPlanLimit } = await import("@/lib/billing/enforce-limits");
        const planGate = await assertProjectPlanLimit(supabase, id, user.id, "store");
        if (!planGate.ok) {
          return NextResponse.json(
            { error: planGate.error, upgradeHint: planGate.upgradeHint, tier: planGate.tier },
            { status: 402 },
          );
        }
        const { resolveSellerTrust, sellerTrustDenyJokoMessage } = await import("@/lib/shop/seller-trust");
        const trust = await resolveSellerTrust(supabase, { projectId: id, userId: user.id });
        if (!trust.canEnableJoko) {
          return NextResponse.json(
            {
              error: sellerTrustDenyJokoMessage(trust),
              sellerTrust: trust,
            },
            { status: 403 },
          );
        }
      }
    }
    const merged = siteSeoSchema.parse({ ...currentSeo, ...nextSeo });
    patch.seo = merged;
  }

  if (parsed.data.theme) {
    const currentTheme =
      project.theme && typeof project.theme === "object" ? (project.theme as Record<string, unknown>) : {};
    const merged = themeSchema.parse({ ...currentTheme, ...parsed.data.theme });
    // Security: validate custom CSS before persisting.
    if (merged.customCss) {
      const cssError = validateCustomCss(merged.customCss);
      if (cssError) {
        return NextResponse.json({ error: cssError }, { status: 400 });
      }
    }
    patch.theme = merged;
  }

  if (parsed.data.sitePassword !== undefined) {
    const effectiveSubdomain = (parsed.data.subdomain ?? project.subdomain) as string | null;
    if (parsed.data.sitePassword === "") {
      patch.site_password_hash = null;
      patch.site_password_enabled = false;
    } else if (effectiveSubdomain) {
      const secret = sitePasswordSecret();
      if (!secret) {
        return NextResponse.json(
          { error: "Site password authentication is not configured." },
          { status: 503 },
        );
      }
      patch.site_password_hash = hashSitePassword(effectiveSubdomain, parsed.data.sitePassword, secret);
      patch.site_password_enabled = true;
    } else {
      return NextResponse.json({ error: "Choose a site address before setting a password." }, { status: 400 });
    }
  }

  if (parsed.data.sitePasswordEnabled !== undefined) {
    patch.site_password_enabled = parsed.data.sitePasswordEnabled;
  }

  if (parsed.data.yandeCustomerAgentEnabled !== undefined) {
    patch.yande_customer_agent_enabled = parsed.data.yandeCustomerAgentEnabled;
  }

  if (parsed.data.aiEnabled !== undefined) {
    patch.ai_enabled = parsed.data.aiEnabled;
  }

  const visibility = parsed.data.visibility;
  if (visibility) {
    if (visibility.launchAt && (visibility.mode !== "coming_soon" || Date.parse(visibility.launchAt) <= Date.now() || !project.published_at)) {
      return NextResponse.json({ error: "Publish an approved version first, then choose a future launch time for Coming soon." }, { status: 400 });
    }
    const hash = Object.hasOwn(patch, "site_password_hash") ? patch.site_password_hash : project.site_password_hash;
    if (visibility.mode === "private" && (!hash || !sitePasswordSecret())) {
      return NextResponse.json({ error: "An active site password is required for private preview." }, { status: 400 });
    }
    patch.site_visibility = visibility.mode;
    patch.site_launch_at = visibility.launchAt;
    patch.site_visibility_message = visibility.message;
    patch.site_password_enabled = visibility.mode === "private";
  } else if (project.site_visibility === "private" &&
      (parsed.data.sitePassword === "" || parsed.data.sitePasswordEnabled === false)) {
    return NextResponse.json({ error: "Choose a different visibility mode before disabling the password." }, { status: 409 });
  }

  const { data: updated, error } = await db
    .from("projects")
    .update(patch)
    .eq("id", id)
    .select("id, subdomain, seo, theme, updated_at, site_password_enabled, site_password_hash, site_visibility, site_launch_at, site_visibility_message, yande_customer_agent_enabled, ai_enabled")
    .single();

  if (error || !updated) {
    logCreate("website.settings_failed", { userId: user.id, projectId: id, message: error?.message });
    return NextResponse.json(
      {
        error: error?.message?.includes("does not exist")
          ? "SEO settings column missing. Apply migration 013."
          : "Could not save settings.",
        detail: sanitizeApiError(error?.message),
      },
      { status: 500 },
    );
  }

  logCreate("website.settings_saved", { userId: user.id, projectId: id });

  await recalculateReadinessForProject(supabase, id);

  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ?? "";
  const publicPath = updated.subdomain ? `/sites/${updated.subdomain}` : null;

  return NextResponse.json({
    project: {
      ...updated,
      site_password_hash: undefined, // never return the hash to the client
    },
    httpsUrl: publicPath ? (appUrl ? `${appUrl}${publicPath}` : publicPath) : null,
    publicPath,
    sitePasswordEnabled: Boolean(updated.site_password_enabled),
    sitePasswordSet: Boolean(updated.site_password_hash),
    message: visibility
      ? "Visibility updated. No draft changes were published."
      : parsed.data.yandeCustomerAgentEnabled !== undefined && parsed.data.subdomain === undefined && !parsed.data.seo && !parsed.data.theme
        ? (parsed.data.yandeCustomerAgentEnabled ? "Yande customer chat is live on your published site." : "Yande customer chat is turned off.")
        : parsed.data.aiEnabled !== undefined && parsed.data.subdomain === undefined && !parsed.data.seo && !parsed.data.theme
          ? (parsed.data.aiEnabled ? "AI is turned on for this project." : "AI is turned off for this project. Editing, rendering, export and publishing are unaffected.")
          : "Settings saved. Publish again to update your live site.",
  });
}
