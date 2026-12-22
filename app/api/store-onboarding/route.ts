import { NextRequest, NextResponse } from "next/server";
import { requireUser, logCreate } from "@/lib/create/auth";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { aiRateLimit } from "@/lib/api-guard";
import { onboardExistingStore, storeOnboardingSchema } from "@/lib/business/store-onboarding";

export const dynamic = "force-dynamic";

/**
 * Bring an already-operating physical store onto Kebu, fast: real business
 * (Kebu ID), real Shop project, real first products, published, Shop opened —
 * chaining the same functions /business/register, /create/new, "Add
 * product", Publish and "Open shop" each use on their own. See
 * lib/business/store-onboarding.ts for the step-by-step reuse.
 */
export async function POST(req: NextRequest) {
  const csrf = assertSameOriginMutation(req);
  if (csrf) return csrf;

  const limited = aiRateLimit(req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;

  const idempotencyKey = req.headers.get("idempotency-key")?.trim() ?? "";
  if (idempotencyKey.length < 8 || idempotencyKey.length > 128) {
    return NextResponse.json({ error: "Idempotency-Key header required (8–128 characters)." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = storeOnboardingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input.", issues: parsed.error.flatten() }, { status: 400 });
  }

  const result = await onboardExistingStore({ supabase, user, input: parsed.data, idempotencyKey });

  if (!result.ok) {
    logCreate("store_onboarding.failed", { userId: user.id, step: result.step, error: result.error });
    return NextResponse.json(result, { status: "status" in result ? result.status : 500 });
  }

  logCreate("store_onboarding.completed", {
    userId: user.id,
    businessId: result.business.id,
    projectId: result.project.id,
    productsAdded: result.productsAdded,
    productsFailed: result.productsFailed.length,
    published: result.published,
    shopOpened: result.shopOpened,
  });

  return NextResponse.json(result, { status: 201 });
}
