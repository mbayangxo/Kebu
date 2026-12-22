import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { getCountryModule } from "@/lib/kebu-id/countries";
import { businessCategorySchema, AFRICAN_COUNTRY_CODES } from "@/lib/kebu-id/schemas";
import { createRegisteredBusiness } from "@/lib/kebu-id/create-registration";
import { buildStructuredSiteFromBrief, suggestSubdomain } from "@/lib/create/ai-generate";
import { validateWebsiteDefinition, type CreateWebsiteBrief } from "@/lib/create/website-schema";
import { persistWebsiteDefinition } from "@/lib/create/persist-site";
import { insertProjectProduct, projectProductSchema } from "@/lib/create/project-products";
import { withShopOpened } from "@/lib/create/site-shop";
import { goLiveWebsiteProject } from "@/lib/create/go-live";
import { projectHasLiveHosting, ensureFreeHostingEntitlement } from "@/lib/billing/subscriptions";
import { assertProjectPlanLimit } from "@/lib/billing/enforce-limits";

/**
 * "Bring your existing store onto Kebu" — a fast-track for a physical store
 * that already operates, has no Kebu presence yet, and wants a working
 * Kebu POS the same day. Every step below calls the SAME real functions the
 * existing, separate flows use (business registration, the Builder's
 * create-website pipeline, the single "add a product" write path, publish,
 * and "open shop") — this module only sequences them for one persona. It
 * creates nothing a merchant could not also create by hand, through
 * /business/register, /create/new, the products API, Publish, and
 * "Open shop", one screen at a time.
 */

export const storeOnboardingProductSchema = z.object({
  name: z.string().trim().min(1).max(120),
  priceXof: z.number().int().min(0).max(50_000_000).nullable().optional(),
  stockQty: z.number().int().min(0).max(1_000_000).nullable().optional(),
});

export const storeOnboardingSchema = z.object({
  storeName: z.string().trim().min(1).max(160),
  category: businessCategorySchema,
  countryCode: z
    .string()
    .trim()
    .toUpperCase()
    .default("SN")
    .refine((c) => (AFRICAN_COUNTRY_CODES as readonly string[]).includes(c), {
      message: "Country must be a supported African country code",
    }),
  region: z.string().trim().min(1).max(120),
  businessEmail: z.string().trim().email().max(254),
  businessPhone: z.string().trim().min(5).max(40),
  founderName: z.string().trim().min(1).max(160),
  // At least one product so the register is never opened empty — up to 40 to
  // stay comfortably under the Free plan's 50-product ceiling even after a
  // merchant adds more by hand later the same day.
  products: z.array(storeOnboardingProductSchema).min(1).max(40),
});

export type StoreOnboardingInput = z.infer<typeof storeOnboardingSchema>;

export type StoreOnboardingResult = {
  ok: true;
  business: { id: string; publicKebuId: string };
  project: { id: string; subdomain: string };
  productsAdded: number;
  productsFailed: { name: string; error: string }[];
  published: boolean;
  publishError: string | null;
  shopOpened: boolean;
  shopOpenError: string | null;
  posAdminUrl: string;
  storeUrl: string;
  browseUrl: string;
};

export type StoreOnboardingFailure =
  | { ok: false; step: "country"; status: 400; error: string }
  | { ok: false; step: "business"; status: number; error: string; detail?: string }
  | { ok: false; step: "project"; status: number; error: string; detail?: string; business: { id: string; publicKebuId: string } };

/** Pick a legal-structure default fit for an operating-but-unregistered store. */
function defaultLegalStructure(countryCode: string): string | null {
  const mod = getCountryModule(countryCode);
  if (!mod) return null;
  const informal = mod.legalStructures.find((s) => s.code === "informal_unregistered");
  return informal?.code ?? mod.legalStructures[0]?.code ?? null;
}

async function uniqueSubdomain(
  supabase: SupabaseClient,
  base: string,
): Promise<string> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const candidate = attempt === 0 ? base : `${base}-${Math.random().toString(36).slice(2, 6)}`;
    const { data } = await supabase.from("projects").select("id").eq("subdomain", candidate).maybeSingle();
    if (!data) return candidate;
  }
  return `${base}-${Date.now().toString(36)}`;
}

export async function onboardExistingStore(opts: {
  supabase: SupabaseClient;
  user: { id: string; email?: string };
  input: StoreOnboardingInput;
  idempotencyKey: string;
}): Promise<StoreOnboardingResult | StoreOnboardingFailure> {
  const { supabase, user, input, idempotencyKey } = opts;

  const legalStructure = defaultLegalStructure(input.countryCode);
  if (!legalStructure) {
    return {
      ok: false,
      step: "country",
      status: 400,
      error: "Business registration is not available for this country yet. Senegal (SN) is supported in this slice.",
    };
  }

  // 1. Real business creation — same function /api/businesses uses, so the
  // result is a genuine Kebu ID with founder membership, not a lookalike.
  const businessResult = await createRegisteredBusiness({
    supabase,
    user,
    idempotencyKey,
    input: {
      legalName: input.storeName,
      tradingName: undefined,
      countryCode: input.countryCode,
      region: input.region,
      category: input.category,
      description: `Existing physical store onboarded to Kebu POS: ${input.storeName}.`,
      businessEmail: input.businessEmail,
      businessPhone: input.businessPhone,
      website: undefined,
      legalStructure,
      founderName: input.founderName,
      founderEmail: user.email ?? input.businessEmail,
      ownershipPercent: 100,
    },
  });

  if (!businessResult.ok) {
    return { ok: false, step: "business", status: businessResult.status, error: businessResult.error, detail: businessResult.detail };
  }

  const business = {
    id: String(businessResult.business.id),
    publicKebuId: String(businessResult.business.public_kebu_id),
  };

  // A replayed Idempotency-Key (double submit, retried network blip) resolves
  // to the SAME business row above — but createRegisteredBusiness's own
  // idempotency only covers step 1. Without this check, every replay would
  // still fall through and create a second Shop project for that same real
  // business. If onboarding already produced a project here, this is a
  // replay of a completed (or partially completed) run: report that project
  // back instead of minting a duplicate one.
  if (businessResult.idempotent) {
    const { data: existingProject } = await supabase
      .from("projects")
      .select("id, subdomain")
      .eq("business_id", business.id)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (existingProject) {
      const existingProjectId = String(existingProject.id);
      const { count: existingProductCount } = await supabase
        .from("project_products")
        .select("id", { count: "exact", head: true })
        .eq("project_id", existingProjectId);
      const { data: existingSite } = await supabase
        .from("projects")
        .select("status, seo")
        .eq("id", existingProjectId)
        .maybeSingle();
      return {
        ok: true,
        business,
        project: { id: existingProjectId, subdomain: String(existingProject.subdomain ?? "") },
        productsAdded: existingProductCount ?? 0,
        productsFailed: [],
        published: existingSite?.status === "published",
        publishError: null,
        shopOpened: Boolean((existingSite?.seo as { commerce?: { shopOpened?: boolean } } | null)?.commerce?.shopOpened),
        shopOpenError: null,
        posAdminUrl: `/business/${business.id}/pos`,
        storeUrl: `/sites/${String(existingProject.subdomain ?? "")}`,
        browseUrl: "/shop/browse",
      };
    }
  }

  // 2. Real website/Shop project — same "blank" pipeline /create/new uses,
  // linked to the business so POS and /shop/browse both recognize it.
  const subdomain = await uniqueSubdomain(supabase, suggestSubdomain(input.storeName));
  const brief: CreateWebsiteBrief = {
    mode: "blank",
    businessId: business.id,
    businessName: input.storeName,
    category: input.category,
    description: `${input.storeName} — real store, now on Kebu.`,
    countryCode: input.countryCode,
    locale: "en",
    desiredPages: ["home"],
  };
  const definition = buildStructuredSiteFromBrief(brief);
  const validated = validateWebsiteDefinition(definition);
  if (!validated.ok) {
    return { ok: false, step: "project", status: 500, error: "Could not build the store's site draft.", business };
  }

  const projectResult = await persistWebsiteDefinition({
    supabase,
    user,
    businessId: business.id,
    definition: validated.data,
    meta: {
      source: "blank",
      category: input.category,
      description: brief.description,
      countryCode: input.countryCode,
      locale: "en",
      subdomain,
    },
  });
  if (!projectResult.ok) {
    return { ok: false, step: "project", status: projectResult.status, error: projectResult.error, detail: projectResult.detail, business };
  }

  const projectId = String(projectResult.project.id);

  // 3. Real products — the exact write path "Add product" uses, one call per
  // row. Best-effort: a row that fails (e.g. a duplicate SKU in the pasted
  // list) does not roll back the real business and project already created;
  // it is reported so the merchant can fix just that row from the dashboard.
  let productsAdded = 0;
  const productsFailed: { name: string; error: string }[] = [];
  for (const row of input.products) {
    const planGate = await assertProjectPlanLimit(supabase, projectId, user.id, "maxProducts");
    if (!planGate.ok) {
      productsFailed.push({ name: row.name, error: planGate.error });
      continue;
    }
    const parsedProduct = projectProductSchema.safeParse({
      name: row.name,
      priceXof: row.priceXof ?? null,
      trackStock: row.stockQty != null,
      stockQty: row.stockQty ?? null,
    });
    if (!parsedProduct.success) {
      productsFailed.push({ name: row.name, error: "Invalid product." });
      continue;
    }
    const inserted = await insertProjectProduct(supabase, {
      projectId,
      businessId: business.id,
      input: parsedProduct.data,
    });
    if (inserted.ok) {
      productsAdded += 1;
    } else {
      productsFailed.push({ name: row.name, error: inserted.error });
    }
  }

  // 4. Publish — same free-hosting-entitlement + go-live path the dashboard's
  // "Publish" button uses. If it cannot complete (e.g. hosting entitlement
  // write fails), the project stays a real, editable draft; the merchant can
  // press Publish from /business/{id} themselves — nothing here is faked.
  let published = false;
  let publishError: string | null = null;
  const hostingActive = await projectHasLiveHosting(supabase, projectId, user.id, user.email ?? null);
  const hostingReady = hostingActive || Boolean(await ensureFreeHostingEntitlement(supabase, projectId, user.id));
  if (!hostingReady) {
    publishError = "Could not activate hosting for this store yet. Publish it from the business dashboard.";
  } else {
    const liveResult = await goLiveWebsiteProject({ supabase, userId: user.id, projectId, subdomain, businessId: business.id });
    if (liveResult.ok) {
      published = true;
    } else {
      publishError = liveResult.error;
    }
  }

  // 5. Open Shop — same seo.commerce.shopOpened flag /shop/browse filters on.
  let shopOpened = false;
  let shopOpenError: string | null = null;
  const { data: seoRow, error: seoReadError } = await supabase
    .from("projects")
    .select("seo")
    .eq("id", projectId)
    .maybeSingle();
  if (seoReadError) {
    shopOpenError = "Could not open Shop for this store yet. Open it from the business dashboard.";
  } else {
    const nextSeo = withShopOpened(seoRow?.seo ?? null, input.storeName);
    const { error: seoWriteError } = await supabase
      .from("projects")
      .update({ seo: nextSeo, updated_at: new Date().toISOString() })
      .eq("id", projectId);
    if (seoWriteError) {
      shopOpenError = "Could not open Shop for this store yet. Open it from the business dashboard.";
    } else {
      shopOpened = true;
    }
  }

  return {
    ok: true,
    business,
    project: { id: projectId, subdomain },
    productsAdded,
    productsFailed,
    published,
    publishError,
    shopOpened,
    shopOpenError,
    posAdminUrl: `/business/${business.id}/pos`,
    storeUrl: `/sites/${subdomain}`,
    browseUrl: "/shop/browse",
  };
}
