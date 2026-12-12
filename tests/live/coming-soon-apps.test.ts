import { describe, expect, it } from "vitest";
import {
  comingSoonApps,
  comingSoonAppsEnabled,
  type ComingSoonAppKey,
} from "@/lib/live/coming-soon-apps";
import { appKeys } from "@/lib/live/app-access";

/**
 * Founder dictated 4 future ideas (African Magazines is an HQ admin
 * placeholder, covered separately in tests/admin) with an explicit hard
 * boundary: honest "coming soon" listings only — no real backend, no
 * accounts, no data. These tests pin that boundary so a future change
 * can't quietly turn one of these into a fake-functional feature without
 * a test failing.
 */
describe("comingSoonApps (KEBU App Store placeholders)", () => {
  it("lists exactly the three end-user founder ideas, nothing more", () => {
    const keys = comingSoonApps.map((a) => a.key);
    expect(keys.sort()).toEqual(
      ["african-museum", "language-learning", "social-live"].sort(),
    );
  });

  it("is enabled whenever there is at least one placeholder to show", () => {
    expect(comingSoonAppsEnabled()).toBe(true);
    expect(comingSoonApps.length).toBeGreaterThan(0);
  });

  it("never reuses a key from the real, installable app catalog (lib/live/app-access.appKeys)", () => {
    const realKeys: readonly string[] = appKeys;
    for (const app of comingSoonApps) {
      expect(realKeys).not.toContain(app.key);
    }
  });

  it("every placeholder plainly says it is not built — no entry can silently drop the disclosure", () => {
    for (const app of comingSoonApps) {
      const text = `${app.tagline} ${app.info}`.toLowerCase();
      expect(text).toMatch(/not built|not yet|future idea|does not exist|none of this exists/);
    }
  });

  it("never claims an account, signup, payout, data or content already exists", () => {
    const forbidden = [
      /\bsign\s*up\b/i,
      /\bcreate an account\b/i,
      /\d+\s*(users|members|subscribers|speakers|learners)/i,
      /\btestimonial/i,
    ];
    for (const app of comingSoonApps) {
      const text = `${app.title} ${app.tagline} ${app.info}`;
      for (const pattern of forbidden) {
        expect(text).not.toMatch(pattern);
      }
    }
  });

  it("has no stray duplicate keys", () => {
    const keys = comingSoonApps.map((a) => a.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("covers the specific founder ideas by name: an interactive museum, language learning with paid speaker training, and a social/live platform", () => {
    const byKey = new Map(comingSoonApps.map((a) => [a.key, a]));
    const museum = byKey.get("african-museum" satisfies ComingSoonAppKey);
    const language = byKey.get("language-learning" satisfies ComingSoonAppKey);
    const social = byKey.get("social-live" satisfies ComingSoonAppKey);

    expect(museum?.info.toLowerCase()).toMatch(/museum/);
    expect(museum?.info.toLowerCase()).toMatch(/empire/);
    expect(museum?.info.toLowerCase()).toMatch(/language/);

    expect(language?.info.toLowerCase()).toMatch(/ai/);
    expect(language?.info.toLowerCase()).toMatch(/paid/);
    expect(language?.info.toLowerCase()).toMatch(/teacher/);

    expect(social?.info.toLowerCase()).toMatch(/video chat/);
    expect(social?.info.toLowerCase()).toMatch(/live stream/);
    expect(social?.info.toLowerCase()).toMatch(/profile/);
    expect(social?.info.toLowerCase()).toMatch(/follow/);
    expect(social?.info.toLowerCase()).toMatch(/monetiz/);
  });
});
