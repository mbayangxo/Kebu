import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireUser, logCreate } from "@/lib/create/auth";
import { aiRateLimit } from "@/lib/api-guard";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { buildSnapshotFromDb } from "@/lib/create/persist-site";
import { aiImproveBriefSchema } from "@/lib/create/website-schema";
import { assertAiGenerationAllowance } from "@/lib/billing/ai-metering";
import { assertProjectEditorAccess, dbForProjectAccess } from "@/lib/create/project-access";

type AuthUser = { id: string };

export async function guardAiImproveRequest(
  req: NextRequest,
  projectId: string,
): Promise<
  | { ok: false; response: NextResponse }
  | {
      ok: true;
      supabase: SupabaseClient;
      user: AuthUser;
      brief: ReturnType<typeof aiImproveBriefSchema.parse>;
      current: NonNullable<Awaited<ReturnType<typeof buildSnapshotFromDb>>>;
      project: { id: string; owner_id: string; title: string };
    }
> {
  const originError = assertSameOriginMutation(req);
  if (originError) return { ok: false, response: originError };
  const limited = aiRateLimit(req);
  if (limited) return { ok: false, response: limited as NextResponse };

  const auth = await requireUser();
  if ("error" in auth) return { ok: false, response: auth.error as NextResponse };
  const { supabase, user } = auth;

  if (!projectId || !/^[0-9a-f-]{36}$/i.test(projectId)) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Invalid project id." }, { status: 400 }),
    };
  }

  let body: unknown = {};
  try {
    const text = await req.text();
    if (text.trim()) body = JSON.parse(text);
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: "Invalid JSON body." }, { status: 400 }),
    };
  }

  const parsed = aiImproveBriefSchema.safeParse(body);
  if (!parsed.success) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Invalid input.", issues: parsed.error.flatten() },
        { status: 400 },
      ),
    };
  }

  const access = await assertProjectEditorAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId,
    select: "id, owner_id, title",
    action: "ai-improve",
  });
  if (!access) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Project not found." }, { status: 404 }),
    };
  }
  const project = access.project as { id: string; owner_id: string; title: string };
  const db = dbForProjectAccess(supabase, access.via);

  const current = await buildSnapshotFromDb(db, projectId);
  if (!current) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Could not load current site." }, { status: 500 }),
    };
  }

  if (!process.env.ANTHROPIC_API_KEY?.trim()) {
    return { ok: false, response: NextResponse.json({ error: "Yande improvements are unavailable. Your saved site is kept. Try again later or keep editing by hand." }, { status: 503 }) };
  }
  const meter = await assertAiGenerationAllowance(supabase, user.id,
    { action: "website_ai_improve", projectId });
  if (!meter.ok) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: meter.error,
          upgradeHint: meter.upgradeHint,
          aiUsage: meter.meter
            ? { used: meter.meter.used, limit: meter.meter.limit, remaining: meter.meter.remaining }
            : undefined,
        },
        { status: meter.status },
      ),
    };
  }

  return {
    ok: true,
    supabase,
    user,
    brief: parsed.data,
    current,
    project,
  };
}

export function logAiImproveFailure(
  event: string,
  userId: string,
  projectId: string,
  error: string,
) {
  logCreate(event, { userId, projectId, error });
}

/** Auth + ownership only — for apply after client-side preview. */
export async function guardAiImproveProject(projectId: string): Promise<
  | { ok: false; response: NextResponse }
  | {
      ok: true;
      supabase: SupabaseClient;
      user: AuthUser;
      project: { id: string; owner_id: string; title: string };
    }
> {
  const auth = await requireUser();
  if ("error" in auth) return { ok: false, response: auth.error as NextResponse };
  const { supabase, user } = auth;

  if (!projectId || !/^[0-9a-f-]{36}$/i.test(projectId)) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Invalid project id." }, { status: 400 }),
    };
  }

  const access = await assertProjectEditorAccess(supabase, {
    userId: user.id,
    email: (user as { email?: string | null }).email,
    projectId,
    select: "id, owner_id, title",
    action: "ai-improve-apply",
  });
  if (!access) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Project not found." }, { status: 404 }),
    };
  }
  const project = access.project as { id: string; owner_id: string; title: string };
  const db = dbForProjectAccess(supabase, access.via);

  return { ok: true, supabase: db, user, project };
}
