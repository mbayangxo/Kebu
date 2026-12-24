import { describe, expect, it } from "vitest";
import { portfolioPage, type MySiteProject } from "@/app/components/create/my-sites-grid";

function project(overrides: Partial<MySiteProject>): MySiteProject {
  return {
    id: "some-id",
    title: "Some project",
    status: "draft",
    subdomain: null,
    project_type: "website",
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

/**
 * Real recovery finding for the For The Mayjor Good batch: the "View public
 * site" shortcut for project 69621b9f-50fb-439c-aec6-3653e0dec420 used to
 * point at /templates/maylecor/for-the-mayjor-good.html — a separately
 * authored, unrelated single-page pitch ("A child's whole day"), not this
 * project's own real multi-page Builder site. That was simply wrong, not a
 * design choice: the label says "View public site," the target was a
 * different site. No replacement URL is substituted — the card's own
 * "Visit" link (liveSiteUrl(project.subdomain)) already points at the real
 * live project correctly, independent of this shortcut.
 */
describe("my-sites-grid portfolioPage — the 'View public site' shortcut", () => {
  it("no longer points For The Mayjor Good at the unrelated static pitch page", () => {
    const p = project({ id: "69621b9f-50fb-439c-aec6-3653e0dec420", title: "For The Mayjor Good" });
    expect(portfolioPage(p)).toBeUndefined();
  });

  it("still correctly maps May Lècor's own project", () => {
    const p = project({ id: "c11f9749-2d33-46d1-9649-8d762db4ce25", title: "May Lècor" });
    expect(portfolioPage(p)).toBe("https://www.maylecor.com/");
  });

  it("still correctly maps K-Direction's own project", () => {
    const p = project({ id: "a2a3d59c-996e-4819-880f-f7afe8816c4b", title: "K-Direction" });
    expect(portfolioPage(p)).toBe("https://www.k-direction.com/");
  });

  it("still correctly maps NDAOAN House and DKLNS by title", () => {
    expect(portfolioPage(project({ title: "NDAOAN House" }))).toBe("/ndaoan-house");
    expect(portfolioPage(project({ title: "ndaoan house" }))).toBe("/ndaoan-house");
    expect(portfolioPage(project({ title: "DKLNS" }))).toBe("/dklns-studio");
  });

  it("returns undefined for an ordinary, unmapped project", () => {
    expect(portfolioPage(project({ title: "Someone's shop", id: "random-id" }))).toBeUndefined();
  });
});
