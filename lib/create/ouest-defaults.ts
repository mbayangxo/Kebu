/**
 * OUEST — "The House" portal (brand/editorial home), first real slice of the
 * sixth flagship acceptance project (`docs/product/KEBU-OUEST-ACCEPTANCE-GATE.md`).
 *
 * Scope note (read before extending): the acceptance gate names SIX independently
 * customizable portals (The House, Client Portal, Buying Room, Designer Studio,
 * Atelier Workroom, Maker Origins), an Editorial Canvas built on Builder's real
 * document model, shoppable commerce tied to real product records, and generation
 * via Build It For Me — verified through TWO separate acceptance projects (manual
 * + generated). This file and `ouest-layout.tsx` ship ONLY "The House" portal, on
 * the same section-props/site-renderer model K-Direction and May Lècor already use
 * (not yet the newer KCD-canvas Editorial Canvas model the gate's §2.2 literally
 * calls for — that upgrade, the other five portals, commerce wiring, and the
 * Build-It-For-Me-generated second acceptance project remain open; see the
 * deferred-items ledger). This is a deliberate, disclosed scoping decision, not a
 * silent simplification: OUEST had zero code/branches/commits before this slice.
 *
 * Content grounding: OUEST's editorial identity (Indigenous African fashion,
 * Volume 01 / "Cloth in Motion") and its first real story — Ghanaian kente strip
 * weaving — were already established in `kebu-sites/collection/OUEST.html`, a
 * September 27 owner draft, with a real external citation (UNESCO's own craftsmanship
 * record). That real citation is kept verbatim rather than inventing new, unverifiable
 * brand facts for a real external brand this repository holds no further information
 * about. The owner's December 25 acceptance gate reframes OUEST as a richer luxury
 * fashion magazine + commerce experience — this slice's three spreads are written to
 * fit that reframing (longer editorial copy, product/commerce framing on the
 * UNESCO-grounded piece) without fabricating new claims the source material does not
 * support.
 */
import { z } from "zod";
import { imageUrl, safeHref } from "@/lib/create/website-schema";

export const OUEST_UNESCO_KENTE_URL =
  "https://ich.unesco.org/en/RL/craftsmanship-of-traditional-woven-textile-kente-02130";

export const ouestSpreadSchema = z.object({
  tag: z.string().trim().max(60).default(""),
  title: z.string().trim().max(120).default(""),
  copy: z.string().trim().max(600).default(""),
  sourceLabel: z.string().trim().max(80).optional(),
  sourceHref: safeHref.optional(),
  productLabel: z.string().trim().max(80).optional(),
  productHref: safeHref.optional(),
  heroImage: imageUrl.optional().default(""),
  heroAlt: z.string().trim().max(160).optional().default(""),
});

export type OuestSpread = z.infer<typeof ouestSpreadSchema>;

/**
 * Default "The House" spreads. Three real spreads (cover, craft, studio —
 * carried over and expanded from the September 27 draft) plus a fourth,
 * honest "what's next" spread that names the five other portals as upcoming,
 * not live — never rendered as clickable navigation to pages that do not
 * exist yet (that would be exactly the "fake functionality" this project's
 * own rules forbid).
 */
export function defaultOuestSpreads(): OuestSpread[] {
  return [
    {
      tag: "Cover",
      title: "Cloth in motion.",
      copy:
        "An issue about the long, narrow strip. How does a piece of fabric become something you can read — and something you can wear?",
      heroImage: "",
      heroAlt: "",
    },
    {
      tag: "Ghana · Craft",
      title: "At the loom.",
      copy:
        "In Ghana, weavers make kente in narrow strips on horizontal looms, then join the strips into cloth. The threads can be cotton, silk or rayon. Look closely at the crossing of colours in the UNESCO record's own photographs before you read the pattern as a single field.",
      sourceLabel: "Explore the UNESCO record ↗",
      sourceHref: OUEST_UNESCO_KENTE_URL,
      heroImage: "",
      heroAlt: "",
    },
    {
      tag: "Studio · Composition",
      title: "A change of scale.",
      copy:
        "The artwork on this spread is an original graphic exercise, not a traditional pattern. Notice how the same bands read as a single field from a distance and as separate lines up close — the same shift in scale this issue asks of its reader.",
      heroImage: "",
      heroAlt: "",
    },
    {
      tag: "Next in this issue",
      title: "The House opens first.",
      copy:
        "This issue opens with The House. The Buying Room, the Designer Studio, the Atelier Workroom, Maker Origins and the Client Portal are OUEST's next five rooms — not yet open.",
      heroImage: "",
      heroAlt: "",
    },
  ];
}

export type OuestHouseProps = {
  brandName: string;
  kicker: string;
  volumeLabel: string;
  mission: string;
  spreads: OuestSpread[];
  hidden?: boolean;
};

export const ouestHouseSchema = z.object({
  brandName: z.string().trim().max(40).default("OUEST"),
  kicker: z.string().trim().max(80).default("Indigenous African fashion"),
  volumeLabel: z.string().trim().max(40).default("Volume 01 / Cloth"),
  mission: z
    .string()
    .trim()
    .max(400)
    .default(
      "OUEST is a living fashion magazine — editorial pages that turn, open onto real craft and real product, not a flattened scroll of photographs.",
    ),
  spreads: z.array(ouestSpreadSchema).max(12).default(() => defaultOuestSpreads()),
  hidden: z.boolean().optional(),
});

export function defaultOuestHouseProps(): OuestHouseProps {
  return {
    brandName: "OUEST",
    kicker: "Indigenous African fashion",
    volumeLabel: "Volume 01 / Cloth",
    mission:
      "OUEST is a living fashion magazine — editorial pages that turn, open onto real craft and real product, not a flattened scroll of photographs.",
    spreads: defaultOuestSpreads(),
  };
}
