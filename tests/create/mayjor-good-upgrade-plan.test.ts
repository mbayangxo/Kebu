import { describe, expect, test, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describeUpgradePlan, planMayjorGoodUpgrade } from "@/lib/create/mayjor-good-upgrade-plan";
import { validateWebsiteDefinition, type WebsiteDefinition } from "@/lib/create/website-schema";
import { upgradeMayjorGoodPortfolioProject } from "@/lib/create/upgrade-portfolio-mayjor-good";
import { mayjorGoodWebsiteDefinitionV1 } from "../fixtures/mayjor-good-site-v1";

const ids = (d: WebsiteDefinition) => d.pages.flatMap((p) => p.sections.map((s) => `${p.slug}/${s.id}`));

describe("saved Mayjor Good upgrade plan (review-only)", () => {
  test("adds the new material and keeps every saved page, section and id", () => {
    const saved = mayjorGoodWebsiteDefinitionV1();
    const plan = planMayjorGoodUpgrade(saved);
    for (const id of ids(saved)) expect(ids(plan.proposed), id).toContain(id);
    expect(plan.proposed.pages.map((p) => p.slug)).toEqual(["home", "mission", "art", "opportunity", "service", "impact", "give", "updates", "contact"]);
    const v = validateWebsiteDefinition(plan.proposed);
    expect(v.ok, v.ok ? "" : v.error).toBe(true);
    const kinds = plan.changes.map((c) => `${c.kind}:${"sectionId" in c ? c.sectionId : c.page}`);
    expect(kinds).toEqual(expect.arrayContaining([
      "add-page:updates", "add-section:mayjor-home-scene", "add-section:mayjor-home-marquee",
      "add-section:mayjor-home-chapters", "add-section:mayjor-home-updates", "add-section:mayjor-contact-form",
      "hide-section:mayjor-contact", "hide-section:mayjor-contact-whatsapp", "hide-section:mayjor-give-whatsapp", "hide-section:mayjor-impact-quotes",
    ]));
    expect(plan.proposed.pages.find((p) => p.slug === "home")!.sections[1]!.id).toBe("mayjor-home-scene");
  });

  test("the Give page is kept but no longer linked; hidden sections keep their content", () => {
    const plan = planMayjorGoodUpgrade(mayjorGoodWebsiteDefinitionV1());
    const give = plan.proposed.pages.find((p) => p.slug === "give")!;
    expect(give.sections.length).toBeGreaterThan(3);
    const links = JSON.stringify(plan.proposed.pages.flatMap((p) => p.sections.filter((s) => s.type === "navigation" || s.type === "footer").map((s) => s.props)));
    expect(links).not.toContain('"/give"');
    const contact = plan.proposed.pages.find((p) => p.slug === "contact")!.sections.find((s) => s.id === "mayjor-contact")!;
    expect(contact.props).toMatchObject({ hidden: true, email: "hello@forthemayjorgood.org" });
  });

  test("owner-edited sections are kept untouched", () => {
    const saved = mayjorGoodWebsiteDefinitionV1();
    const contact = saved.pages.find((p) => p.slug === "contact")!.sections.find((s) => s.id === "mayjor-contact")!;
    (contact.props as Record<string, unknown>).email = "may@realdomain.example";
    const plan = planMayjorGoodUpgrade(saved);
    const after = plan.proposed.pages.find((p) => p.slug === "contact")!.sections.find((s) => s.id === "mayjor-contact")!;
    expect(after.props).not.toHaveProperty("hidden");
    expect(plan.changes).toContainEqual(expect.objectContaining({ kind: "keep", sectionId: "mayjor-contact" }));
  });

  test("is idempotent, does not mutate its input, and hashes the proposal", () => {
    const saved = mayjorGoodWebsiteDefinitionV1();
    const before = JSON.stringify(saved);
    const plan = planMayjorGoodUpgrade(saved);
    expect(JSON.stringify(saved)).toBe(before);
    const again = planMayjorGoodUpgrade(plan.proposed);
    expect(again.changes.filter((c) => c.kind !== "keep" && c.kind !== "review")).toEqual([]);
    expect(again.hash).toBe(plan.hash);
    expect(plan.hash).toMatch(/^[0-9a-f]{16}$/);
    expect(describeUpgradePlan(plan).length).toBe(plan.changes.filter((c) => c.kind !== "keep").length);
  });

  test("the old automatic sync no longer writes to a legacy project", async () => {
    const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({ data: { document_schema_version: null }, error: null }) };
    const from = vi.fn((table: string) => { if (table !== "projects") throw new Error(`unexpected ${table}`); return query; });
    const result = await upgradeMayjorGoodPortfolioProject({ from } as unknown as SupabaseClient, "p1");
    expect(result).toEqual({ upgraded: false, detail: expect.stringContaining("review-only") });
    expect(from).toHaveBeenCalledTimes(1);
  });
});

test("body links to Give are flagged for the owner instead of being rewritten", () => {
  const plan = planMayjorGoodUpgrade(mayjorGoodWebsiteDefinitionV1());
  const review = plan.changes.filter((c) => c.kind === "review").map((c) => `${c.page}/${"sectionId" in c ? c.sectionId : ""}`);
  expect(review).toEqual(expect.arrayContaining(["home/mayjor-home-cta", "art/mayjor-art-hero", "impact/mayjor-impact-hero"]));
  const art = plan.proposed.pages.find((p) => p.slug === "art")!.sections.find((s) => s.id === "mayjor-art-hero")!;
  expect((art.props as { buttonHref?: string }).buttonHref).toBe("/give");
});

 test("preserves edited placeholder sections even when old contact values remain", () => {
  const saved = mayjorGoodWebsiteDefinitionV1();
  const contact = saved.pages.find(p=>p.slug==="contact")!.sections.find(s=>s.id==="mayjor-contact")!;
  (contact.props as Record<string,unknown>).heading="Our community office";
  const whatsapp = saved.pages.find(p=>p.slug==="contact")!.sections.find(s=>s.id==="mayjor-contact-whatsapp")!;
  (whatsapp.props as Record<string,unknown>).message="A new owner-written message";
  const quotes = saved.pages.find(p=>p.slug==="impact")!.sections.find(s=>s.id==="mayjor-impact-quotes")!;
  (quotes.props as Record<string,unknown>).heading="Our verified stories";
  const plan=planMayjorGoodUpgrade(saved);
  for(const original of [contact,whatsapp,quotes]){
   const after=plan.proposed.pages.flatMap(p=>p.sections).find(s=>s.id===original.id);
   expect(after).toEqual(original);
  }
 });
