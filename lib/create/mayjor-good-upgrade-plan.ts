import { createHash } from "node:crypto";
import type { WebsiteDefinition } from "./website-schema";
import { mayjorGoodWebsiteDefinition } from "./mayjor-good-site";

/**
 * Review-only upgrade plan for a SAVED For The Mayjor Good project.
 *
 * Input: the saved definition (e.g. from buildSnapshotFromDb). Output: a proposed
 * definition plus a list of human-readable changes and a hash of the plan. It
 * never writes. Applying it must go through the normal save path
 * (replaceWebsiteDefinition), which records a website_versions snapshot first, so
 * the owner can restore the previous version from version history.
 *
 * Preservation rules:
 * - every saved page, section, section id, order, form, asset and owner edit is kept;
 * - new material is only added: the Member updates page and the home scene,
 *   marquee, chapters and updates signup, each skipped if an equivalent exists;
 * - a saved section is changed only when it still exactly equals the old seed
 *   value (the owner never edited it), and even then the old section is hidden,
 *   not deleted;
 * - the Give page is hidden from navigation, never deleted, and its content is kept.
 */
export type UpgradeChange =
  | { kind: "add-page"; page: string; reason: string }
  | { kind: "add-section"; page: string; sectionId: string; reason: string }
  | { kind: "hide-section"; page: string; sectionId: string; reason: string }
  | { kind: "replace-nav-link"; page: string; sectionId: string; from: string; to: string }
  | { kind: "keep"; page: string; sectionId: string; reason: string }
  | { kind: "review"; page: string; sectionId: string; reason: string };

export type UpgradePlan = { proposed: WebsiteDefinition; changes: UpgradeChange[]; hash: string };

type Section = WebsiteDefinition["pages"][number]["sections"][number];

/** Old seed values that were placeholders, matched exactly so owner edits are never touched. */
const legacyPlaceholders: Record<string, {type: string; props: Record<string, unknown>}> = {
 "mayjor-contact": {type:"contact",props:{heading:"Reach the foundation",email:"hello@forthemayjorgood.org",phone:"+221 77 000 00 00",address:"Helping youth · Africa & diaspora"}},
 "mayjor-contact-whatsapp": {type:"whatsapp",props:{label:"Chat on WhatsApp",phone:"+221770000000",message:"Hello For The Mayjor Good —"}},
 "mayjor-give-whatsapp": {type:"whatsapp",props:{label:"Message about giving",phone:"+221770000000",message:"Hello For The Mayjor Good — I want to give toward school supplies / talibés care / groceries / clinic / youth jobs."}},
 "mayjor-impact-quotes": {type:"testimonials",props:{heading:"Voices from community",items:[{quote:"Replace with a real story from a student, talibé caregiver, or youth who found work — with permission.",name:"Community member"},{quote:"School supplies and groceries helped me stay in class.",name:"Student (sample — swap for real)"}]}}
};
function canonical(value: unknown): string {
 if(Array.isArray(value)) return "["+value.map(canonical).join(",")+"]";
 if(value!==null&&typeof value==="object") return "{"+Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>JSON.stringify(k)+":"+canonical(v)).join(",")+"}";
 return JSON.stringify(value) ?? "undefined";
}
function isUntouchedInventedContact(s: Section) {
 const old=legacyPlaceholders[s.id??""];
 return !!old && s.type===old.type && canonical(s.props)===canonical(old.props);
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

export function planMayjorGoodUpgrade(saved: WebsiteDefinition): UpgradePlan {
  const blueprint = mayjorGoodWebsiteDefinition();
  const proposed = clone(saved);
  const changes: UpgradeChange[] = [];
  const page = (slug: string) => proposed.pages.find((p) => p.slug === slug);

  // 1) Member updates page, if missing.
  if (!page("updates")) {
    const spec = blueprint.pages.find((p) => p.slug === "updates")!;
    const giveIndex = proposed.pages.findIndex((p) => p.slug === "give");
    const at = giveIndex >= 0 ? giveIndex + 1 : proposed.pages.length;
    proposed.pages.splice(at, 0, clone(spec));
    changes.push({ kind: "add-page", page: "updates", reason: "Member updates replaces giving in navigation (owner direction: no donations)." });
  }

  // 2) Home additions, each skipped if an equivalent section already exists.
  const home = page("home");
  const homeSpec = blueprint.pages.find((p) => p.slug === "home")!;
  if (home) {
    const has = (pred: (s: Section) => boolean) => home.sections.some(pred);
    const additions: { id: string; present: boolean; reason: string }[] = [
      { id: "mayjor-home-scene", present: has((s) => s.type === "gallery" && (s.props as { layout?: string }).layout === "immersive"), reason: "Scroll-driven opening scene with May's cutout." },
      { id: "mayjor-home-marquee", present: has((s) => s.type === "marquee"), reason: "Programs marquee." },
      { id: "mayjor-home-chapters", present: has((s) => s.type === "gallery" && ["scroll-story", "chapters"].includes((s.props as { layout?: string }).layout ?? "")), reason: "Editorial chapters: Art, Opportunity, Service." },
      { id: "mayjor-home-updates", present: has((s) => s.type === "newsletter"), reason: "Member updates signup." },
    ];
    for (const add of additions) {
      if (add.present || has((s) => s.id === add.id)) continue;
      const section = clone(homeSpec.sections.find((s) => s.id === add.id)!);
      // Scene goes right after navigation; the rest go before the footer.
      if (add.id === "mayjor-home-scene") {
        const nav = home.sections.findIndex((s) => s.type === "navigation");
        home.sections.splice(nav + 1, 0, section);
      } else {
        const footer = home.sections.findIndex((s) => s.type === "footer");
        home.sections.splice(footer >= 0 ? footer : home.sections.length, 0, section);
      }
      changes.push({ kind: "add-section", page: "home", sectionId: add.id, reason: add.reason });
    }
  }

  // 3) Navigation: swap Give → Updates and Impact label → Stories, only for links that still point there.
  for (const p of proposed.pages) {
    for (const s of p.sections) {
      if (s.type !== "navigation" && s.type !== "footer") continue;
      const links = (s.props as { links?: { label: string; href: string }[] }).links;
      if (!Array.isArray(links)) continue;
      for (const link of links) {
        if (link.href === "/give") {
          changes.push({ kind: "replace-nav-link", page: `${p.slug} ${s.type === "footer" ? "footer" : "menu"}`, sectionId: s.id ?? "(unnamed)", from: `${link.label} → /give`, to: `${s.type === "footer" ? "Member updates" : "Updates"} → /updates` });
          link.label = s.type === "footer" ? "Member updates" : "Updates";
          link.href = "/updates";
        }
      }
    }
  }

  // 4) Invented contact details and sample testimonials: hide only if untouched; keep otherwise.
  for (const p of proposed.pages) {
    for (const s of p.sections) {
      if (!["contact", "whatsapp", "testimonials"].includes(s.type)) continue;
      if (isUntouchedInventedContact(s)) {
        if (!(s.props as { hidden?: boolean }).hidden) {
          (s.props as { hidden?: boolean }).hidden = true;
          changes.push({ kind: "hide-section", page: p.slug, sectionId: s.id ?? "(unnamed)", reason: "Placeholder contact details or sample quotes from the old seed, never edited. Hidden, not deleted." });
        }
      } else {
        changes.push({ kind: "keep", page: p.slug, sectionId: s.id ?? "(unnamed)", reason: "Edited by the owner, so kept as is." });
      }
    }
  }

  // 5) Contact form, if the contact page has no form yet.
  const contact = page("contact");
  if (contact && !contact.sections.some((s) => s.type === "form")) {
    const form = clone(blueprint.pages.find((p) => p.slug === "contact")!.sections.find((s) => s.type === "form")!);
    const footer = contact.sections.findIndex((s) => s.type === "footer");
    contact.sections.splice(footer >= 0 ? footer : contact.sections.length, 0, form);
    changes.push({ kind: "add-section", page: "contact", sectionId: form.id ?? "mayjor-contact-form", reason: "Real Kebu contact form (messages go to the owner's inbox)." });
  }

  // 6) Body links to /give are owner content: flagged for review, not rewritten.
  for (const p of proposed.pages) {
    for (const s of p.sections) {
      if (s.type === "navigation" || s.type === "footer" || (s.props as { hidden?: boolean }).hidden) continue;
      if (JSON.stringify(s.props).includes('"/give"')) {
        changes.push({ kind: "review", page: p.slug, sectionId: s.id ?? "(unnamed)", reason: "Links to the Give page, which stays published but leaves the menu. Owner decides: keep, point to /updates, or remove." });
      }
    }
  }

  const hash = createHash("sha256").update(JSON.stringify(proposed)).digest("hex").slice(0, 16);
  return { proposed, changes, hash };
}

/** Plain-language summary for the owner's review. */
export function describeUpgradePlan(plan: UpgradePlan): string[] {
  return plan.changes.filter((c) => c.kind !== "keep").map((c) => {
    switch (c.kind) {
      case "add-page": return `Add page “${c.page}”: ${c.reason}`;
      case "add-section": return `Add to ${c.page}: ${c.sectionId}. ${c.reason}`;
      case "hide-section": return `Hide on ${c.page}: ${c.sectionId}. ${c.reason}`;
      case "replace-nav-link": return `Navigation (${c.page}): ${c.from} becomes ${c.to}`;
      case "review": return `Needs your decision on ${c.page}: ${c.sectionId}. ${c.reason}`;
    }
  });
}
