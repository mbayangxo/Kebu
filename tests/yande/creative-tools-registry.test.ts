import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

import { listYandeCreativeTools } from "@/lib/yande/creative-tools";
import "@/lib/yande/creative-tools-registry";

/**
 * The Permanent AI Capability Parity Gate's own machine-checkable
 * inventory, checked against the real registrations — not the fixture
 * capability tests/yande/creative-tools.test.ts deliberately uses to stay
 * independent of what's actually registered. This is the one place a
 * future audit (or a future agent) can confirm exactly which native
 * capabilities Yandé can currently touch through the shared interface,
 * without reading every API route by hand.
 */
describe("the real Yandé creative-tool registry (lib/yande/creative-tools-registry.ts)", () => {
  it("lists exactly the capabilities actually wired through the shared interface so far", () => {
    expect(listYandeCreativeTools()).toEqual(["brand_brain_apply", "canvas", "creative_director_annotation", "creative_director_concept", "experience_dna", "immersive_space", "interaction_action", "motion", "parallax", "preset_apply", "rich_text", "timeline"]);
  });
});
