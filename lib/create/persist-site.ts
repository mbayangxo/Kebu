import { builderOperationsEnabled } from "./kcd-render-flag";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sectionPropsForSave } from "./section-props-boundary";
import type { WebsiteDefinition } from "./website-schema";
import { sectionPropsSchemas, type ThemeTokens } from "./website-schema";
import {
  applySiteChromeToDefinition,
  deriveSiteChrome,
} from "./site-chrome";
import { productRowToSectionItem, type ProjectProductRow } from "./project-products";

type AuthUser = { id: string };

// Lift section extension fields out of props and onto the section object.
const _SECTION_EXT_KEYS = ["_motion", "_a11y", "_visibility", "_interaction", "_dataBinding"] as const;
const _EXT_KEY_MAP: Record<string, string> = {
  _motion: "motion", _a11y: "a11y", _visibility: "visibility",
  _interaction: "interaction", _dataBinding: "dataBinding",
};
function extractSectionExtensionsFromProps(props: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of _SECTION_EXT_KEYS) {
    if (k in props && props[k] !== undefined) out[_EXT_KEY_MAP[k]] = props[k];
  }
  return out;
}

export async function persistWebsiteDefinition(opts: {
  supabase: SupabaseClient;
  user: AuthUser;
  businessId?: string | null;
  definition: WebsiteDefinition;
  meta: {
    source: "blank" | "template" | "ai";
    category: string;
    description: string;
    countryCode: string;
    locale: string;
    visualDirection?: string;
    subdomain: string;
    templateId?: string | null;
  };
}): Promise<
  | { ok: true; project: Record<string, unknown> }
  | { ok: false; status: number; error: string; detail?: string }
> {
  const { supabase, user, businessId, definition, meta } = opts;

  // Subdomain uniqueness
  const { data: taken } = await supabase
    .from("projects")
    .select("id")
    .eq("subdomain", meta.subdomain)
    .maybeSingle();
  if (taken) {
    return { ok: false, status: 409, error: "Subdomain already taken. Choose another." };
  }

  const { data: project, error: projectError } = await supabase
    .from("projects")
    .insert({
      owner_id: user.id,
      business_id: businessId ?? null,
      title: definition.title,
      project_type: "website",
      status: "draft",
      subdomain: meta.subdomain,
      locale: meta.locale,
      country_code: meta.countryCode,
      category: meta.category,
      description: meta.description,
      visual_direction: meta.visualDirection ?? null,
      theme: definition.theme,
      source: meta.source,
      template_id: meta.templateId ?? null,
    })
    .select(
      "id, title, project_type, status, business_id, subdomain, theme, source, created_at, updated_at"
    )
    .single();

  if (projectError || !project) {
    // The pre-check above only sees subdomains the caller's own RLS grant exposes
    // (their own + shared projects), so it can't catch a collision with another
    // customer's site. The database's global unique index on subdomain still
    // rejects the insert in that case (and in the narrower same-user race) — map
    // that back to the same friendly, actionable message instead of a bare 500.
    if (projectError?.code === "23505" && projectError.message?.includes("subdomain")) {
      return { ok: false, status: 409, error: "Subdomain already taken. Choose another." };
    }
    return {
      ok: false,
      status: 500,
      error: projectError?.message?.includes("does not exist")
        ? "Website tables missing. Apply migrations 004 and 008."
        : "Could not create project.",
      detail: projectError?.message,
    };
  }

  for (let pi = 0; pi < definition.pages.length; pi++) {
    const pageDef = definition.pages[pi]!;
    const { data: page, error: pageError } = await supabase
      .from("project_pages")
      .insert({
        project_id: project.id,
        slug: pageDef.slug,
        title: pageDef.title,
        sort_order: pi,
      })
      .select("id")
      .single();

    if (pageError || !page) {
      await supabase.from("projects").delete().eq("id", project.id);
      return { ok: false, status: 500, error: "Could not create page.", detail: pageError?.message };
    }

    if (!pageDef.sections.length) continue;

    const rows = pageDef.sections.map((section, si) => {
      const schema = sectionPropsSchemas[section.type];
      const props = schema.parse(section.props);
      return {
        page_id: page.id,
        section_type: section.type,
        sort_order: si,
        props,
      };
    });

    const { error: secError } = await supabase.from("project_sections").insert(rows);
    if (secError) {
      await supabase.from("projects").delete().eq("id", project.id);
      return { ok: false, status: 500, error: "Could not create sections.", detail: secError.message };
    }
  }

  // Only initialize new blank drafts when both existing server gates are on.
  // The storage migration assigns ordering keys after all roots exist.
  if (meta.source === "blank" && builderOperationsEnabled(project.id)) {
    try {
      const {data: native, error} = await supabase.from("projects")
        .update({document_schema_version:"kcd-1"}).eq("id",project.id)
        .eq("owner_id",user.id).select("id,title,theme,document_schema_version").single();
      if (error || !native) throw Error("Native document activation failed");
      const {loadKcdDocument} = await import("./kcd-project-document");
      const {createKcdPublishedSnapshot} = await import("./kcd-published-snapshot");
      const {snapshot} = createKcdPublishedSnapshot(await loadKcdDocument(supabase,native));
      const saved = await supabase.from("website_versions").insert({
        project_id:project.id, version_number:1, label:"Initial", snapshot, created_by:user.id,
      });
      if (saved.error) throw Error("Initial native version could not be saved");
      return {ok:true,project};
    } catch (error) {
      const cleanup = await supabase.from("projects").delete().eq("id",project.id).eq("owner_id",user.id);
      return {ok:false,status:500,error:cleanup.error ? "Draft setup failed. Check your sites before retrying." : "Could not initialize the editable website.",
        detail:error instanceof Error ? error.message : undefined};
    }
  }

  // Initial version snapshot
  await supabase.from("website_versions").insert({
    project_id: project.id,
    version_number: 1,
    label: "Initial",
    snapshot: definition,
    created_by: user.id,
  });

  return { ok: true, project };
}

/**
 * Replace all pages/sections for an owned project with a validated definition.
 * Writes a new website_versions row. Does not publish (live stays old until publish).
 * On failure mid-write, returns error — caller should not claim success.
 */
export async function replaceWebsiteDefinition(opts: {
  supabase: SupabaseClient;
  user: AuthUser;
  projectId: string;
  definition: WebsiteDefinition;
  versionLabel?: string;
  /**
   * The project's real owner id, when the caller already verified access through
   * assertProjectEditorAccess (e.g. a project_members admin/editor collaborator, whose
   * `user.id` legitimately differs from the project's `owner_id`). Defaults to `user.id`
   * so an unauthenticated/unverified caller still gets the original owner-only check.
   * `user.id` is still used for `created_by` attribution below — this only changes whose
   * id the ownership check compares against.
   */
  expectedOwnerId?: string;
}): Promise<{ ok: true; versionNumber: number } | { ok: false; status: number; error: string; detail?: string }> {
  const { supabase, user, projectId, definition, versionLabel = "AI improve", expectedOwnerId } = opts;

  const { data: project, error: projectError } = await supabase
    .from("projects")
    .select("id, owner_id, document_schema_version")
    .eq("id", projectId)
    .maybeSingle();

  if (projectError) {
    return { ok: false, status: 500, error: "Could not load project.", detail: projectError.message };
  }
  if (!project || project.owner_id !== (expectedOwnerId ?? user.id)) {
    return { ok: false, status: 404, error: "Project not found." };
  }
  if (project.document_schema_version === "kcd-1") {
    return { ok: false, status: 409, error: "This draft uses operation editing. Whole-site replacement is unavailable until the operation generation pipeline is enabled." };
  }

  // Keep UUIDs from saved drafts and remap template IDs alongside their device layouts.
  const pages: WebsiteDefinition["pages"] = [];
  for (const page of definition.pages) {
    const sectionIds = new Map<string, string>();
    const sections: typeof page.sections = [];
    for (const section of page.sections) {
      const id = section.id && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(section.id)
        ? section.id
        : crypto.randomUUID();
      if (section.id) sectionIds.set(section.id, id);
      const props = { ...section.props };
      for (const key of _SECTION_EXT_KEYS) {
        const field = _EXT_KEY_MAP[key] as keyof typeof section;
        if (section[field] !== undefined) props[key] = section[field];
      }
      const validated = sectionPropsForSave(section.type, props);
      if (!validated.ok) return { ok: false, status: 400, error: validated.error };
      sections.push({ ...section, id, props: validated.props });
    }
    const deviceLayouts = structuredClone(page.deviceLayouts);
    const remap = (id: string) => sectionIds.get(id) ?? id;
    for (const layout of [deviceLayouts?.tablet, deviceLayouts?.mobile]) {
      if (layout?.sectionOrder) layout.sectionOrder = layout.sectionOrder.map(remap);
      if (layout?.hiddenSections) layout.hiddenSections = layout.hiddenSections.map(remap);
    }
    pages.push({ ...page, deviceLayouts, sections });
  }

  const { data: versionNumber, error } = await supabase.rpc("replace_website_draft", {
    p_project: projectId,
    p_owner: expectedOwnerId ?? user.id,
    p_actor: user.id,
    p_label: versionLabel,
    p_definition: { ...definition, pages },
  });
  if (error || typeof versionNumber !== "number") {
    return { ok: false, status: 500, error: "Could not save the draft and its version.", detail: error?.message };
  }
  return { ok: true, versionNumber };
}

export async function buildSnapshotFromDb(
  supabase: SupabaseClient,
  projectId: string
): Promise<WebsiteDefinition | null> {
  const { data: project } = await supabase
    .from("projects")
    .select("id, title, theme, seo, site_chrome")
    .eq("id", projectId)
    .maybeSingle();
  if (!project) return null;

  const { data: pages } = await supabase
    .from("project_pages")
    .select("id, slug, title, sort_order, device_layouts")
    .eq("project_id", projectId)
    .order("sort_order", { ascending: true });

  const pageList = pages ?? [];
  const defPages: WebsiteDefinition["pages"] = [];

  for (const page of pageList) {
    const { data: sections } = await supabase
      .from("project_sections")
      .select("id, section_type, sort_order, props")
      .is("parent_id", null) // 3C: 3B readers see page-root sections only
      .eq("page_id", page.id)
      .order("sort_order", { ascending: true });

    defPages.push({
      slug: page.slug,
      title: page.title,
      deviceLayouts: (page as { device_layouts?: unknown }).device_layouts ?? undefined,
      sections: (sections ?? []).map((s) => {
        const props = (s.props ?? {}) as Record<string, unknown>;
        const ext = extractSectionExtensionsFromProps(props);
        return {
          id: s.id,
          type: s.section_type as WebsiteDefinition["pages"][0]["sections"][0]["type"],
          props,
          ...ext,
        };
      }),
    } as WebsiteDefinition["pages"][0]);
  }

  const base: WebsiteDefinition = {
    schemaVersion: "website-v1",
    title: project.title,
    theme: (project.theme ?? {}) as ThemeTokens,
    seo: (project.seo ?? undefined) as WebsiteDefinition["seo"],
    pages: defPages.length
      ? defPages
      : [{ slug: "home", title: "Home", sections: [{ type: "hero", props: { heading: project.title, subheading: "" } }] }],
  };

  const homePage = pageList.find((p) => p.slug === "home") ?? pageList[0];
  let homeSections: { section_type: string; props: unknown }[] = [];
  if (homePage) {
    const { data: homeSec } = await supabase
      .from("project_sections")
      .select("section_type, props")
      .is("parent_id", null) // 3C: 3B readers see page-root sections only
      .eq("page_id", homePage.id)
      .order("sort_order", { ascending: true });
    homeSections = homeSec ?? [];
  }

  const allTypes = defPages.flatMap((p) => p.sections.map((s) => s.type));
  const chrome = deriveSiteChrome((project as { site_chrome?: unknown }).site_chrome, homeSections, project.title, allTypes);

  const withProducts = await mergeCatalogProductsIntoSnapshot(supabase, projectId, base);
  return applySiteChromeToDefinition(withProducts, chrome);
}

export async function mergeCatalogProductsIntoSnapshot(
  supabase: SupabaseClient,
  projectId: string,
  def: WebsiteDefinition,
): Promise<WebsiteDefinition> {
  // Regression: this used to select only name/description/price_label/image_url/
  // whatsapp_order_message and hand-build `items` without `id` (productId) at all.
  // That ran a SECOND TIME at every publish, after the Builder's own
  // syncCatalogToProductsSections() had already written a complete, productId-
  // bearing items array into the draft, and clobbered it with this incomplete one.
  // Every published site with a catalog-linked "products" section therefore lost
  // its real add-to-cart/checkout UI (PublicProductActions/PublicShopOrder gate on
  // item.productId) and silently fell back to a bare WhatsApp-order link — found by
  // a real signup -> build -> publish -> guest-checkout browser journey, not by any
  // isolated fixture (none exercises a real publish of a catalog-backed section).
  // Reuses the same row -> item mapping the Builder-side sync uses, for one source
  // of truth and so productId/variants/subscription fields never drift apart again.
  const { data: productRows } = await supabase
    .from("project_products")
    .select(
      "id,project_id,business_id,name,description,price_label,image_url,whatsapp_order_message,sort_order,is_active,has_variants,is_subscription,subscription_interval,created_at,updated_at",
    )
    .eq("project_id", projectId)
    .eq("is_active", true)
    .order("sort_order", { ascending: true });

  if (!productRows?.length) return def;

  const products = productRows as ProjectProductRow[];
  const variantsByProduct = new Map<string, Parameters<typeof productRowToSectionItem>[1]>();
  const { data: variantRows } = await supabase
    .from("project_product_variants")
    .select("id,product_id,name,option1,option2,option3,price_label,image_url,is_active,sort_order")
    .eq("project_id", projectId)
    .in("product_id", products.map((p) => p.id))
    .order("sort_order", { ascending: true });
  for (const variant of variantRows ?? []) {
    const list = variantsByProduct.get(variant.product_id) ?? [];
    list.push(variant);
    variantsByProduct.set(variant.product_id, list);
  }

  const items = products.map((row) => productRowToSectionItem(row, variantsByProduct.get(row.id)));

  const pages = def.pages.map((page) => {
    const isShopPage =
      page.slug === "home" || page.slug === "shop" || page.slug.includes("shop");
    if (!isShopPage) return page;
    const productsIdx = page.sections.findIndex((s) => s.type === "products");
    if (productsIdx >= 0) {
      const sections = [...page.sections];
      const existing = sections[productsIdx]!;
      sections[productsIdx] = {
        ...existing,
        props: {
          ...(existing.props as Record<string, unknown>),
          heading:
            (existing.props as { heading?: string }).heading ||
            (page.slug === "shop" ? "Shop" : "Products"),
          items,
        },
      };
      return { ...page, sections };
    }
    if (page.slug === "home" || page.slug === "shop") {
      return {
        ...page,
        sections: [
          ...page.sections,
          {
            id: `products-catalog-${page.slug}`,
            type: "products" as const,
            props: { heading: page.slug === "shop" ? "Shop" : "Products", items },
          },
        ],
      };
    }
    return page;
  });

  return { ...def, pages };
}
