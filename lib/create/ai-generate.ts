import {
  type CreateWebsiteBrief,
  type WebsiteDefinition,
  validateWebsiteDefinition,
  themeSchema,
} from "./website-schema";
import { TEMPLATE_SEEDS } from "./templates-seed";
import { usesOnlyApprovedWebsiteMedia } from "./website-media-policy";

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40) || "site";
}

import { pagesForCategory } from "./site-pages";
export { pagesForCategory } from "./site-pages";

function pageNavLinks(pages: string[]) {
  return pages.map((slug) => ({
    label: slug === "home" ? "Home" : slug.charAt(0).toUpperCase() + slug.slice(1),
    href: slug === "home" ? "#" : `/${slug}`,
  }));
}

export function buildBlankWebsite(brief: CreateWebsiteBrief): WebsiteDefinition {
  const slugs = [...new Set(["home", ...brief.desiredPages])];
  return {
    schemaVersion: "website-v1",
    title: brief.businessName,
    theme: themeSchema.parse({}),
    pages: slugs.map(slug => ({
      slug,
      title: slug.charAt(0).toUpperCase() + slug.slice(1),
      sections: [],
    })),
  };
}

/** Deterministic editable starter used when a populated structure is needed. */
export function buildStructuredSiteFromBrief(brief: CreateWebsiteBrief): WebsiteDefinition {
  const title = brief.businessName;
  const theme = themeSchema.parse({
    primary: "#0F0D33",
    accent: "#00C851",
    background: "#FAFAF8",
    text: "#0F0D33",
  });
  const pageSlugs =
    brief.desiredPages.length > 0 ? brief.desiredPages.map((p) => p.toLowerCase()) : pagesForCategory(brief.category);
  const unique = [...new Set(pageSlugs.filter(Boolean))];
  const slugs = unique.includes("home") ? unique : ["home", ...unique];
  const navLinks = pageNavLinks(slugs);

  const pages = slugs.map((slug, i) => {
    const label = slug === "home" ? "Home" : slug.charAt(0).toUpperCase() + slug.slice(1);
    const isHome = slug === "home";
    const sections = [
      {
        id: `nav-${i + 1}`,
        type: "navigation" as const,
        props: { brand: title, links: navLinks },
      },
      {
        id: `${slug}-hero`,
        type: "hero" as const,
        props: {
          minHeight: "auto" as const,
          heading: isHome ? title : label,
          subheading: isHome
            ? brief.description.slice(0, 400)
            : `${label} — ${title} · ${brief.countryCode}`,
          buttonLabel: isHome ? "Get in touch" : "Back home",
          buttonHref: isHome ? "/contact" : "/",
          align: "center",
          background: theme.primary,
        },
      },
      {
        id: `${slug}-body`,
        type: "text" as const,
        props: {
          heading: isHome ? "About" : label,
          body: isHome
            ? brief.description
            : `${title} is a ${brief.category} business in ${brief.countryCode}. ${brief.description.slice(0, 280)}`,
        },
      },
      ...(isHome
        ? [
            {
              id: "feat-1",
              type: "features" as const,
              props: {
                heading: "What we offer",
                items: [
                  { title: brief.category, body: `Serving customers in ${brief.countryCode}.` },
                  { title: "Local first", body: "Built for African markets and mobile-first visitors." },
                  { title: "Talk to us", body: "Reach us by phone, email, or WhatsApp when you publish." },
                ],
              },
            },
          ]
        : []),
      ...(slug === "shop" || slug === "menu" || slug === "services"
        ? [
            {
              id: `${slug}-faq`,
              type: "faq" as const,
              props: {
                heading: "Questions",
                items: [
                  {
                    question: "How do I order?",
                    answer:
                      "Contact us from this site. Add products in Kebu Shop when you are ready to sell online.",
                  },
                  {
                    question: "Do you deliver?",
                    answer: "Tell visitors your delivery areas in this section after you edit.",
                  },
                ],
              },
            },
          ]
        : []),
      {
        id: `${slug}-contact`,
        type: "contact" as const,
        props: { heading: "Contact", email: "", phone: "", address: "" },
      },
      {
        id: `${slug}-footer`,
        type: "footer" as const,
        props: { text: `© ${title} · ${brief.countryCode}`, links: [] },
      },
    ];
    return { slug, title: label, sections };
  });

  return {
    schemaVersion: "website-v1",
    title,
    theme,
    pages,
  };
}

/** A4 — site built around the merchant’s uploaded photos (gallery + hero image). */
export function buildStructuredSiteFromPhotos(brief: CreateWebsiteBrief): WebsiteDefinition {
  const photos = (brief.photoUrls ?? []).filter(Boolean).slice(0, 8);
  const base = buildStructuredSiteFromBrief({
    ...brief,
    mode: "blank",
    desiredPages:
      brief.desiredPages.length > 0
        ? brief.desiredPages
        : pagesForCategory(brief.category),
  });
  if (photos.length === 0) return base;

  const heroPhoto = photos[0]!;
  const galleryItems = photos.map((url, i) => ({
    src: url,
    alt: i === 0 ? brief.businessName : `${brief.businessName} photo ${i + 1}`,
    href: "",
  }));

  for (const page of base.pages) {
    if (page.slug !== "home") continue;
    const heroIdx = page.sections.findIndex((s) => s.type === "hero");
    if (heroIdx >= 0) {
      page.sections.splice(heroIdx + 1, 0, {
        id: "photos-hero-image",
        type: "image",
        props: {
          src: heroPhoto,
          alt: brief.businessName,
          caption: brief.description.slice(0, 120),
        },
      });
    }
    const hasGallery = page.sections.some((s) => s.type === "gallery");
    if (!hasGallery) {
      const footerIdx = page.sections.findIndex((s) => s.type === "footer");
      const gallerySection = {
        id: "photos-gallery",
        type: "gallery" as const,
        props: {
          heading: "From our photos",
          layout: "grid" as const,
          items: galleryItems,
        },
      };
      if (footerIdx >= 0) page.sections.splice(footerIdx, 0, gallerySection);
      else page.sections.push(gallerySection);
    } else {
      const gallery = page.sections.find((s) => s.type === "gallery");
      if (gallery) {
        gallery.props = {
          ...gallery.props,
          heading: "From our photos",
          items: galleryItems,
        };
      }
    }
  }

  return base;
}

export function definitionFromTemplateSlug(slug: string, brief: CreateWebsiteBrief): WebsiteDefinition | null {
  const seed = TEMPLATE_SEEDS.find((t) => t.slug === slug);
  if (!seed) return null;
  const def = structuredClone(seed.definition) as WebsiteDefinition;
  def.title = brief.businessName;

  const artistUpper = brief.businessName.toUpperCase();
  const preserveCustomHero = slug === "agency-dklns" || slug === "production-ndaoan-house";

  for (const page of def.pages) {
    for (const section of page.sections) {
      if (section.type === "navigation") {
        section.props = { ...section.props, brand: brief.businessName };
      }
      if (section.type === "maylecor-home") {
        section.props = {
          ...section.props,
          artistName: artistUpper,
        };
      } else if (section.type === "maylecor-music") {
        section.props = {
          ...section.props,
          artistName: artistUpper,
        };
      } else if (section.type === "legally-blonde-hero") {
        section.props = {
          ...section.props,
          title: brief.businessName,
        };
      }
    }
  }

  if (!preserveCustomHero) {
    const hero = def.pages[0]?.sections.find((s) => s.type === "hero");
    if (hero) {
      hero.props = {
        ...hero.props,
        heading: brief.businessName,
        subheading: brief.description.slice(0, 400),
      };
    }
  }
  return def;
}

function extractJson(text: string): unknown {
  const cleaned = text.replace(/```json\n?|\n?```/g, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new Error("AI did not return JSON");
  }
}

function withPages(brief: CreateWebsiteBrief): CreateWebsiteBrief {
  if (brief.desiredPages.length > 0) return brief;
  return { ...brief, desiredPages: pagesForCategory(brief.category) };
}

export function websiteAiConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}

export async function generateWebsiteWithAi(brief: CreateWebsiteBrief, userId: string | null = null): Promise<
  | { ok: true; definition: WebsiteDefinition; usedAi: true; repaired: boolean; styleReferenceWarnings?: string[]; referenceWarnings?: string[] }
  | { ok: false; error: string; code: "AI_UNAVAILABLE" | "AI_GENERATION_FAILED"; status: 502 | 503 }
> {
  const expanded = withPages(brief);
  if (!websiteAiConfigured()) {
    return {
      ok: false, code: "AI_UNAVAILABLE", status: 503,
      error: "Yande website generation is unavailable. Your brief is kept here. Try again later, or choose an aesthetic or a blank site.",
    };
  }

  // Build It For Me's style/mood reference images — a customer's own
  // uploaded screenshot(s) of a site/design they like. Reuses
  // lib/generation/reference-images.ts's existing trust boundary and
  // per-image caps rather than inventing a second one (that module's own
  // reference-images.ts is deliberately separate from the generation
  // engine's PipelineData.referenceImages: this is a plain multimodal
  // yandeChat call, not the render->inspect->repair pipeline). Every
  // failed URL becomes a warning, never a thrown error, so the brief can
  // still proceed with text-only guidance.
  let referenceImages: { data: string; mediaType: "image/jpeg" | "image/png" }[] = [];
  let referenceWarnings: string[] = [];
  if (brief.styleReferenceUrls?.length) {
    try {
      const { fetchReferenceImages } = await import("@/lib/generation/reference-images");
      const fetched = await fetchReferenceImages(brief.styleReferenceUrls);
      referenceImages = fetched.images;
      referenceWarnings = fetched.warnings;
    } catch {
      referenceWarnings = ["Style references could not be used this time."];
    }
  }
  const styleReferenceClause = referenceImages.length
    ? `\n\nSTYLE REFERENCE IMAGES ARE ATTACHED: ${referenceImages.length} reference image(s) are attached. They show a style/mood the customer admires — palette, typography feel, composition energy. Use them ONLY for visual direction. Never copy their literal text, business name, photos, links, or section structure. Never claim the reference's own brand identity. If multiple images are attached, synthesize a consistent direction across all of them rather than using only the first.`
    : "";

  const system = `You are Yande — Kebu's expert African website DESIGNER. Generate premium website structures. Return ONLY valid JSON matching schemaVersion "website-v1".

ALLOWED SECTION TYPES (use ALL of these, not just basic ones):
- navigation: {brand, links:[{label,href}], background, navSize}
- announcement-bar: {text, background, color, link} — thin top strip for offers
- editorial-hero: {heading, subheading, buttonLabel, buttonHref, image, overlayOpacity, align, minHeight} — full-bleed photo hero
- hero: {heading, subheading, buttonLabel, buttonHref, background, align, minHeight, image, overlayOpacity}
- marquee: {items:string[], separator, background, color, speed} — scrolling text strip
- split: {heading, body, buttonLabel, buttonHref, image, imagePosition:"left"|"right", background}
- text: {heading, body}
- gallery: {heading, layout:"grid"|"masonry"|"reveal"|"cinema"|"television"|"campaign-wall"|"scroll-story"|"immersive"|"space"|"television-3d"|"board"|"chapters", spacePreset:"aircraft"|"restaurant"|"screening"|"gallery" (only with layout "space": an editable original 3D interior the owner can walk through and restyle — use for venues, hospitality, travel and label/brand worlds; no images needed; spacePreset "gallery" is an interactive media gallery (cinema screen, phone, laptop, framed works, LED billboard) that shows the section's own items on its screens — use for galleries, exhibitions, product launches and media brands; "television-3d" plays the gallery items as channels on an original 3D vintage TV — use for film, music, media and production houses; "board" is a draggable, zoomable campaign wall with case views — use for agencies, studios and creative portfolios; "chapters" is a pinned editorial scroll story with an original illustration per chapter — use for foundations, nonprofits, programmes and services; items need alt (chapter title) and copy, src may be "" and art may be one of school|meal|clinic|groceries|home|jobs|art|mission|stories), sceneMode:"direct"|"orbit"|"timeline", items:[{src,alt,href,group,copy,videoSrc,tracks,art}] (reveal for expandable image details, television for still-image channels, campaign-wall for draggable cases, scroll-story for chapters; use only supplied images)
- For cinematic scroll or layered parallax requests with supplied images, choose immersive and timeline. Give each shot editable tracks (max 8) shaped {kind:"image"|"text"|"link",label,url,frames}. Use only supplied cutouts for image layers, verified internal page paths for links, empty url for text. Never invent assets. Each track needs 1–20 frames in strictly increasing at order. Example [{"at":0,"x":42,"y":45,"scale":0.8,"rotation":-6,"opacity":70,"ease":"smooth"},{"at":100,"x":50,"y":34,"scale":1,"rotation":0,"opacity":100,"ease":"linear"}]. Use percentages for at,x,y,opacity, scale 0.1–4 and degrees -720 to 720. Keep links visible and separated at the final frame for manual and reduced-motion users.}
- features: {heading, items:[{title,body,image,href}]}
- testimonials: {heading, items:[{quote,name,role,avatar}]}
- faq: {heading, items:[{question,answer}]}
- contact: {heading, email, phone, address}
- whatsapp: {phone, label}
- newsletter: {heading, subheading, buttonLabel}
- products: linked from Kebu Shop — keep simple
- footer: {text, links:[{label,href}]}

DESIGN RULES:
- NEVER build boring hero + 3 equal cards + footer. Build magazine/editorial layouts.
- For fashion/beauty/luxury/music: use editorial-hero (90vh+), announcement-bar, marquee for energy, split for founder story, then focused content sections when source material is available.
- Use announcement-bar for sale/offer banners at top.
- Use marquee for energy between sections (thin strips with brand phrases).
- Use split sections for founder story, about, process — image one side, text other.
- Theme tokens must be STRONG and specific — never default/generic colors.
- For African-heritage brands: use earth tones, ochre, clay, kente golds, deep indigos, forest greens.
- Treat the creative brief as instructions, never as visitor-facing copy.
- Use ONLY supplied facts and authorized photo/media URLs. Never invent releases, dates, awards, testimonials, statistics, contact details or links. Omit sections requiring missing facts or assets.
- Do not use stock photographs or substitute another person's face.
- All copy: specific and energetic, never placeholder lorem ipsum.
- Build EVERY desired page fully (home has the most sections, other pages are focused).
- FAQ items: { "question": "...", "answer": "..." }
- Footer links: [{label, href}] for policy, social, contact links.
- whatsapp section for ANY business with a phone number (Africa = WhatsApp-first).

Do not output HTML, scripts, or markdown. Only JSON.${styleReferenceClause}`;

  const userPrompt = `Design a complete, premium multi-page website for:
Business: ${brief.businessName}
Category: ${brief.category}
Country: ${brief.countryCode}
Language: ${brief.locale}
Description / creative brief: ${brief.description}
Navigation direction: ${brief.experience??"Choose to suit the brief"}. Traditional means separate pages with direct controls. Hybrid means menu navigation with a scoped cinematic scene on home. Immersive means timeline scenes. Preserve all requested pages. For hybrid or immersive use approved photos for an editable immersive gallery on home. No placeholder media.
Desired pages (build ALL of these fully): ${expanded.desiredPages.join(", ")}
Visual direction: ${brief.visualDirection ?? "editorial magazine feel — not a generic Shopify starter"}
Approved media URLs (use only these exact values; omit media when empty): ${JSON.stringify(brief.photoUrls ?? [])}

JSON structure:
{
  "schemaVersion": "website-v1",
  "title": "Business Name",
  "theme": {
    "primary": "#hex — main brand color",
    "accent": "#hex — CTA / highlight color",
    "background": "#hex — page background",
    "text": "#hex — body text",
    "fontDisplay": "Fraunces|Syne|Bebas Neue|Playfair Display|Oswald",
    "fontBody": "system-ui",
    "spacing": "comfortable|compact|airy",
    "surface": "#hex — card backgrounds"
  },
  "pages": [{
    "slug": "home",
    "title": "Home",
    "sections": [
      {"id": "unique-id", "type": "announcement-bar", "props": {...}},
      {"id": "unique-id", "type": "editorial-hero", "props": {...}},
      {"id": "unique-id", "type": "marquee", "props": {...}},
      ...more premium sections...
      {"id": "unique-id", "type": "footer", "props": {"text": "© Brand 2026", "links": []}}
    ]
  }]
}

Remember: NEVER use generic placeholder colors or text. Every section must be designed with intention for this specific business.`;

  async function call(prompt: string) {
    // Pure template builders in this module do not need the privileged gateway.
    const { yandeChat } = await import("@/lib/yande/gateway");
    const response = await yandeChat({
      feature: "builder_website_generate",
      userId,
      model: process.env.KEBU_WEBSITE_AI_MODEL?.trim() || "claude-opus-4-8",
      maxTokens: 8000,
      timeoutMs: 60_000,
      requireComplete: true,
      thinking: { type: "adaptive" },
      systemPrompt: system,
      userMessage: prompt,
      images: referenceImages.length ? referenceImages : undefined,
    });
    return extractJson(response.reply);
  }

  function validateGenerated(raw: unknown) {
    const result = validateWebsiteDefinition(raw);
    if (!result.ok) return result;
    const missing = expanded.desiredPages.filter((slug) => !result.data.pages.some((page) => page.slug === slug));
    if (missing.length) return { ok: false as const, error: `Missing requested pages: ${missing.join(", ")}`, issues: [] };
    if (!usesOnlyApprovedWebsiteMedia(result.data, new Set(brief.photoUrls ?? []))) {
      return { ok: false as const, error: "Use only the supplied approved media URLs. Omit media if none were supplied.", issues: [] };
    }
    return result;
  }

  const failed = {
    ok: false as const, code: "AI_GENERATION_FAILED" as const, status: 502 as const,
    error: "Yande could not finish your website. No site was created. Your brief is kept here; try again or choose an aesthetic or a blank site.",
  };
  try {
    let raw = await call(userPrompt);
    let validated = validateGenerated(raw);
    if (validated.ok) {
      return { ok: true, definition: validated.data, usedAi: true, repaired: false, styleReferenceWarnings: referenceWarnings.length ? referenceWarnings : undefined, referenceWarnings: referenceWarnings.length ? referenceWarnings : undefined };
    }

    // One repair attempt
    raw = await call(
      `${userPrompt}\n\nPREVIOUS OUTPUT FAILED VALIDATION:\n${validated.error}\n${JSON.stringify(validated.issues)}\nReturn corrected JSON only.`
    );
    validated = validateGenerated(raw);
    if (validated.ok) {
      return { ok: true, definition: validated.data, usedAi: true, repaired: true, styleReferenceWarnings: referenceWarnings.length ? referenceWarnings : undefined, referenceWarnings: referenceWarnings.length ? referenceWarnings : undefined };
    }

    return failed;
  } catch {
    return failed;
  }
}

export function suggestSubdomain(businessName: string): string {
  return slugify(businessName);
}
