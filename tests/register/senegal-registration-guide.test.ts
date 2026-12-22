import { describe, expect, it } from "vitest";
import { getPathById, getPathsForWealthPath, getRegistrationGuide } from "@/lib/data/registration-guides";

/**
 * Regression guard for the data behind `/register/senegal`
 * (app/register/senegal/page.tsx). That page renders this data directly —
 * it has no other content source — so a change here that drops a path, a
 * step, a cost, or a contact silently breaks the one real, fully fleshed
 * out country registration guide Kebu has. This test pins the exact shape
 * and the real, verified facts the page is built from, so expanding
 * registration coverage to other countries (lib/kebu-id/government
 * -registration-links.ts, lib/register/country-registration-data.ts)
 * never regresses Senegal's existing content.
 */
describe("Senegal registration guide (backs /register/senegal) — regression", () => {
  const guide = getRegistrationGuide("SN");

  it("exists and is keyed by SN", () => {
    expect(guide).toBeDefined();
    expect(guide?.country).toBe("Senegal");
    expect(guide?.country_code).toBe("SN");
  });

  it("is case-insensitive when looked up, matching how the page calls it", () => {
    expect(getRegistrationGuide("sn")?.country_code).toBe("SN");
  });

  it("still has all four legal-structure paths the page renders as jump links and cards", () => {
    const ids = guide?.paths.map((p) => p.id) ?? [];
    expect(ids).toEqual(["SN-GIE", "SN-AUTO", "SN-RC", "SN-SARL"]);
  });

  it("still names the real structures (GIE, Auto-Entrepreneur, Commerçant, SARL)", () => {
    const names = guide?.paths.map((p) => p.name) ?? [];
    expect(names).toEqual([
      "GIE (Groupement d'Intérêt Économique)",
      "Auto-Entrepreneur",
      "Commerçant — Registre du Commerce",
      "SARL (Société à Responsabilité Limitée)",
    ]);
  });

  it("keeps every path's steps non-empty, numbered from 1, and carrying real cost/timeline fields", () => {
    for (const path of guide?.paths ?? []) {
      expect(path.steps.length).toBeGreaterThan(0);
      path.steps.forEach((step, i) => {
        expect(step.step).toBe(i + 1);
        expect(step.action.trim().length).toBeGreaterThan(0);
        expect(step.where.trim().length).toBeGreaterThan(0);
        expect(step.cost_cfa.trim().length).toBeGreaterThan(0);
        expect(step.cost_usd.trim().length).toBeGreaterThan(0);
        expect(step.timeline.trim().length).toBeGreaterThan(0);
      });
    }
  });

  it("still gives the real GIE registration path: Tribunal de Commerce / CFE, NINEA from DGID", () => {
    const gie = getPathById("SN", "SN-GIE");
    expect(gie).toBeDefined();
    expect(gie?.minimum_people).toBe(2);
    const stepText = gie?.steps.map((s) => `${s.action} ${s.where}`).join(" ") ?? "";
    expect(stepText).toContain("Tribunal de Commerce");
    expect(stepText).toContain("NINEA");
    expect(stepText).toContain("DGID");
  });

  it("still gives the real SARL minimum capital (1,000,000 CFA) and notary requirement", () => {
    const sarl = getPathById("SN", "SN-SARL");
    expect(sarl?.total_cost_cfa).toContain("1,000,000 CFA");
    const stepText = sarl?.steps.map((s) => s.action).join(" ") ?? "";
    expect(stepText).toContain("notary");
  });

  it("still filters paths by Wealth Path correctly (used by the page's wealth-path filter UI)", () => {
    const farmerPaths = getPathsForWealthPath("SN", "Farmer").map((p) => p.id);
    expect(farmerPaths).toContain("SN-GIE");
    expect(farmerPaths).toContain("SN-RC");
    expect(farmerPaths).not.toContain("SN-SARL");

    const techPaths = getPathsForWealthPath("SN", "Tech Founder").map((p) => p.id);
    expect(techPaths).toContain("SN-AUTO");
    expect(techPaths).toContain("SN-SARL");
  });

  it("still has the real help-line contacts the page renders (CFE Dakar, DER/FJ, APIX, Tribunal de Commerce, DGID)", () => {
    const names = guide?.help_contacts.map((c) => c.name) ?? [];
    expect(names.some((n) => n.includes("CFE Dakar"))).toBe(true);
    expect(names.some((n) => n.includes("DER/FJ"))).toBe(true);
    expect(names.some((n) => n.includes("APIX"))).toBe(true);
    expect(names.some((n) => n.includes("Tribunal de Commerce"))).toBe(true);
    expect(names.some((n) => n.includes("DGID"))).toBe(true);
    for (const contact of guide?.help_contacts ?? []) {
      expect(contact.phone.startsWith("+221")).toBe(true);
    }
  });

  it("still has at least 5 common mistakes with real, non-empty text", () => {
    expect((guide?.common_mistakes.length ?? 0)).toBeGreaterThanOrEqual(5);
    for (const mistake of guide?.common_mistakes ?? []) {
      expect(mistake.trim().length).toBeGreaterThan(10);
    }
  });

  it("carries a parseable 'last verified' date (the page formats this directly)", () => {
    expect(guide?.updated).toBeDefined();
    expect(Number.isNaN(new Date(guide?.updated ?? "").getTime())).toBe(false);
  });
});
