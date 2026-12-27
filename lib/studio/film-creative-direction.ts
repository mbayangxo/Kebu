import { z } from "zod";

/**
 * Film Creative Direction & Visual Development
 * (docs/product/KEBU-STUDIO-PROFESSIONAL-DEPARTMENTS-ROADMAP.md §1).
 *
 * Hierarchy: production -> season -> episode -> scene -> shot, with
 * characters and locations as cross-cutting entities a scene/shot can
 * reference and style-override. Visual Bible categories (cinematography,
 * lighting, colour, costume, character styling, hair/makeup, production
 * design, props, locations, sound, VFX, continuity) are structured,
 * editable, per-node records — never a single document blob — with an
 * explicit, recorded override at any level rather than silent inheritance.
 *
 * Persistence: supabase/migrations/20261224090000_studio_film_creative_direction.sql
 * (studio_production_nodes / studio_characters / studio_locations /
 * studio_character_assignments / studio_location_assignments). The SQL
 * layer owns ownership, hierarchy-level integrity (a trigger rejects an
 * out-of-order parent/child level) and RLS; this module owns shape
 * validation and the inheritance/override resolution business logic.
 */

export const PRODUCTION_LEVELS = ["production", "season", "episode", "scene", "shot"] as const;
export type ProductionLevel = (typeof PRODUCTION_LEVELS)[number];

/** The level directly below `level`, or null for "shot" (the hierarchy's leaf). */
export const CHILD_LEVEL: Record<ProductionLevel, ProductionLevel | null> = {
  production: "season",
  season: "episode",
  episode: "scene",
  scene: "shot",
  shot: null,
};

export const VISUAL_BIBLE_CATEGORIES = [
  "cinematography",
  "lighting",
  "colorPalette",
  "costume",
  "characterStyling",
  "hairMakeup",
  "productionDesign",
  "props",
  "locations",
  "soundDirection",
  "vfx",
  "continuity",
] as const;
export type VisualBibleCategory = (typeof VISUAL_BIBLE_CATEGORIES)[number];

export const visualBibleEntrySchema = z.object({
  value: z.string().trim().max(4000),
  /** Explicitly set at this level, intentionally departing from the inherited value above —
   * the "not a flat list — an explicit override, recorded as such" requirement. False/absent
   * means this level has no opinion and the resolved value comes from an ancestor. */
  overridden: z.boolean().default(false),
  referenceImages: z.array(z.string().trim().max(2000)).max(12).default([]),
  note: z.string().trim().max(1000).optional(),
});
export type VisualBibleEntry = z.infer<typeof visualBibleEntrySchema>;

export const visualBibleSchema = z
  .strictObject(Object.fromEntries(VISUAL_BIBLE_CATEGORIES.map((c) => [c, visualBibleEntrySchema.optional()])) as Record<VisualBibleCategory, z.ZodOptional<typeof visualBibleEntrySchema>>)
  .partial();
export type VisualBible = z.infer<typeof visualBibleSchema>;

export const productionNodeDraftSchema = z.object({
  level: z.enum(PRODUCTION_LEVELS),
  title: z.string().trim().min(1).max(160),
  orderKey: z.string().trim().min(1).max(40).default("a"),
  visualBible: visualBibleSchema.default({}),
});
export type ProductionNodeDraft = z.infer<typeof productionNodeDraftSchema>;

export type ProductionNode = ProductionNodeDraft & {
  id: string;
  parentId: string | null;
  ownerId: string;
  businessId: string | null;
};

export function newProductionNode(): ProductionNodeDraft {
  return { level: "production", title: "Untitled production", orderKey: "a", visualBible: {} };
}

/** Validates a parent/child level pairing before it ever reaches the DB trigger — the same rule,
 * checked here too, so a Builder/Studio form can show a real error immediately rather than waiting
 * on a round trip. */
export function isValidChildLevel(parentLevel: ProductionLevel | null, childLevel: ProductionLevel): boolean {
  if (parentLevel === null) return childLevel === "production";
  return CHILD_LEVEL[parentLevel] === childLevel;
}

export type ResolvedVisualBibleEntry = VisualBibleEntry & {
  /** The id of the node that actually set this value — the node itself if `overridden`, else the
   * nearest ancestor that set it, else null when nothing in the chain has an opinion yet. */
  setAtNodeId: string | null;
  setAtNodeTitle: string | null;
};
export type ResolvedVisualBible = Partial<Record<VisualBibleCategory, ResolvedVisualBibleEntry>>;

/**
 * Resolves a node's effective Visual Bible by walking its ancestry from the root down,
 * overlaying each category only where that level explicitly set `overridden: true` (or where no
 * ancestor has set the category at all, in which case the first value found still "sets" it —
 * a production's own first real entry for a category is not an override of nothing, it is the
 * category's origin). `ancestry` must be ordered root-first, ending with `node` itself.
 */
export function resolveVisualBible(ancestry: ProductionNode[]): ResolvedVisualBible {
  const resolved: ResolvedVisualBible = {};
  for (const node of ancestry) {
    for (const category of VISUAL_BIBLE_CATEGORIES) {
      const entry = node.visualBible[category];
      if (!entry) continue;
      const already = resolved[category];
      if (!already || entry.overridden) {
        resolved[category] = { ...entry, setAtNodeId: node.id, setAtNodeTitle: node.title };
      }
    }
  }
  return resolved;
}

/** True when every ancestor-to-node link in `ancestry` is a genuine parent -> level-below-parent
 * step (guards against passing a corrupt or out-of-order chain into resolveVisualBible). */
export function isValidAncestryChain(ancestry: ProductionNode[]): boolean {
  for (let i = 1; i < ancestry.length; i++) {
    if (ancestry[i]!.parentId !== ancestry[i - 1]!.id) return false;
    if (!isValidChildLevel(ancestry[i - 1]!.level, ancestry[i]!.level)) return false;
  }
  return ancestry.length > 0 && ancestry[0]!.parentId === null && ancestry[0]!.level === "production";
}

export const characterProfileSchema = z.object({
  appearance: z.string().trim().max(2000).default(""),
  personality: z.string().trim().max(2000).default(""),
  wardrobe: z.string().trim().max(2000).default(""),
  hairMakeupBeauty: z.string().trim().max(2000).default(""),
  accessories: z.string().trim().max(1000).default(""),
  bodyLanguage: z.string().trim().max(1000).default(""),
  signatureColors: z.array(z.string().trim().max(40)).max(12).default([]),
  referenceImages: z.array(z.string().trim().max(2000)).max(24).default([]),
  /** The character's visual evolution across the story — e.g. "starts austere, warms as she opens up". */
  visualEvolution: z.string().trim().max(2000).default(""),
});
export type CharacterProfile = z.infer<typeof characterProfileSchema>;

export const locationProfileSchema = z.object({
  description: z.string().trim().max(2000).default(""),
  architecture: z.string().trim().max(2000).default(""),
  materials: z.string().trim().max(1000).default(""),
  referencePhotos: z.array(z.string().trim().max(2000)).max(24).default([]),
  environmentalStyling: z.string().trim().max(2000).default(""),
});
export type LocationProfile = z.infer<typeof locationProfileSchema>;

export const stylingOverrideSchema = z.record(z.string(), z.unknown()).default({});

export type Character = { id: string; productionId: string; ownerId: string; businessId: string | null; name: string; profile: CharacterProfile };
export type Location = { id: string; productionId: string; ownerId: string; businessId: string | null; name: string; profile: LocationProfile };
export type CharacterAssignment = { id: string; nodeId: string; characterId: string; stylingOverride: Record<string, unknown>; continuityNotes: string };
export type LocationAssignment = { id: string; nodeId: string; locationId: string; stylingOverride: Record<string, unknown>; continuityNotes: string };

// ---- Row <-> domain mapping (matches the migration's real column names) ----

export function nodeFromRow(row: Record<string, unknown>): ProductionNode {
  return {
    id: String(row.id),
    parentId: (row.parent_id as string | null) ?? null,
    ownerId: String(row.owner_id),
    businessId: (row.business_id as string | null) ?? null,
    level: row.level as ProductionLevel,
    title: String(row.title),
    orderKey: String(row.order_key ?? "a"),
    visualBible: (row.visual_bible as VisualBible) ?? {},
  };
}

export function nodeDraftToRow(draft: ProductionNodeDraft) {
  return { level: draft.level, title: draft.title, order_key: draft.orderKey, visual_bible: draft.visualBible };
}

export function characterFromRow(row: Record<string, unknown>): Character {
  return {
    id: String(row.id),
    productionId: String(row.production_id),
    ownerId: String(row.owner_id),
    businessId: (row.business_id as string | null) ?? null,
    name: String(row.name),
    profile: { ...characterProfileSchema.parse({}), ...(row.profile as object) },
  };
}

export function locationFromRow(row: Record<string, unknown>): Location {
  return {
    id: String(row.id),
    productionId: String(row.production_id),
    ownerId: String(row.owner_id),
    businessId: (row.business_id as string | null) ?? null,
    name: String(row.name),
    profile: { ...locationProfileSchema.parse({}), ...(row.profile as object) },
  };
}
