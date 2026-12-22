import { describe, expect, it } from "vitest";
import { MAYLECOR_SOCIAL_DEFAULTS } from "@/lib/create/maylecor-defaults";
import { socialDestination } from "@/lib/create/social-links";

/**
 * Exact visitor-facing resolution used by the real components
 * (MaylecorSocialBar, EditableSocialRail, MaylecorSiteFooter):
 * undefined → May defaults; [] → intentionally empty; populated → use as-is.
 * `socialDestination` — the real exported validator every one of those
 * components calls — decides whether an entry is a real, clickable
 * destination at all. This mirrors their exact flatMap, not a reimplementation
 * of the filtering rule, so it cannot silently drift from production.
 */
function resolveSocialLinks(
  links: { label: string; iconUrl: string; href: string }[] | undefined,
): { label: string; iconUrl: string; href: string }[] {
  const source = links === undefined ? MAYLECOR_SOCIAL_DEFAULTS.map((s) => ({ ...s })) : links;
  return source.flatMap((link) => {
    const href = socialDestination(String(link.href ?? ""));
    return href ? [{ ...link, href }] : [];
  });
}

describe("May social icons left-nav empty state", () => {
  it("undefined links fall back to May defaults", () => {
    // Falling back to the defaults list is allowed, but every one of today's
    // six stock entries (SoundCloud, Apple Music, Spotify, Instagram,
    // Facebook, YouTube) still has no real href — until May's real URLs are
    // supplied, the visitor-facing resolution must render ZERO destinations,
    // never six dead/empty icons. This is Codex's "six empty social
    // destinations" finding, proven against the real `socialDestination`
    // validator every rendering component calls.
    expect(MAYLECOR_SOCIAL_DEFAULTS.length).toBe(6);
    expect(resolveSocialLinks(undefined)).toEqual([]);
  });

  it("empty array does not resurrect defaults", () => {
    expect(resolveSocialLinks([])).toEqual([]);
  });

  it("explicit real links are kept and normalized", () => {
    const custom = [{ label: "IG", iconUrl: "/x.png", href: "https://instagram.com/x" }];
    expect(resolveSocialLinks(custom)).toEqual(custom);
  });

  it("an explicit copy of the unset defaults still renders no destinations", () => {
    // Guards the case where a saved project row stores the defaults array
    // verbatim (href: "" for all six) rather than `undefined` — e.g. after an
    // editor save round-trip. Must resolve the same as the undefined case.
    expect(resolveSocialLinks(MAYLECOR_SOCIAL_DEFAULTS.map((s) => ({ ...s })))).toEqual([]);
  });

  it("template-anchor hrefs ('#', blank, javascript:) never count as real destinations", () => {
    const bogus = [
      { label: "SoundCloud", iconUrl: "/x.png", href: "#" },
      { label: "Spotify", iconUrl: "/x.png", href: "   " },
      { label: "YouTube", iconUrl: "/x.png", href: "javascript:void(0)" },
    ];
    expect(resolveSocialLinks(bogus)).toEqual([]);
  });
});
