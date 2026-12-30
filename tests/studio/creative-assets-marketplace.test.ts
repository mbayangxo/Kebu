import { describe, expect, it } from "vitest";
import {
  CREATIVE_ASSET_KINDS,
  CREATIVE_ASSET_LICENSE_TYPES,
  REVIEWED_CREATIVE_ASSET_KINDS,
  creativeAssetFileUrlHint,
} from "@/lib/studio/creative-assets-marketplace";

describe("CREATIVE_ASSET_KINDS", () => {
  it("covers the Marketplace Ready mandate's reusable asset types, alongside the original four", () => {
    for (const kind of ["photo", "font", "pattern", "texture", "model", "environment", "animation", "transition", "template", "sticker", "effect"]) {
      expect(CREATIVE_ASSET_KINDS).toContain(kind);
    }
    expect(CREATIVE_ASSET_KINDS).toHaveLength(11 + 3); // + motion_preset, component (section G), ad_template (§4) payload-kinds extensions
  });

  it("only marks model/environment/template as requiring human review", () => {
    expect(REVIEWED_CREATIVE_ASSET_KINDS).toEqual(["model", "environment", "template"]);
    for (const kind of CREATIVE_ASSET_KINDS) {
      if (!(REVIEWED_CREATIVE_ASSET_KINDS as readonly string[]).includes(kind)) {
        expect(REVIEWED_CREATIVE_ASSET_KINDS as readonly string[]).not.toContain(kind);
      }
    }
  });
});

describe("CREATIVE_ASSET_LICENSE_TYPES", () => {
  it("is a small, closed vocabulary, not free text", () => {
    expect(CREATIVE_ASSET_LICENSE_TYPES).toEqual(["free-use", "attribution-required", "kebu-exclusive"]);
  });
});

describe("creativeAssetFileUrlHint", () => {
  it("is silent for a model file that looks like a real GLB", () => {
    expect(creativeAssetFileUrlHint("model", "https://files.example/stall.glb")).toBeNull();
    expect(creativeAssetFileUrlHint("model", "https://files.example/stall.GLTF?v=2")).toBeNull();
  });

  it("warns, but doesn't block, a model file that doesn't look like a GLB", () => {
    const hint = creativeAssetFileUrlHint("model", "https://files.example/stall.zip");
    expect(hint).toMatch(/\.glb/);
    expect(hint).toMatch(/\.gltf/);
  });

  it("is silent for kinds with no expected extension (environment, template, animation, ...)", () => {
    expect(creativeAssetFileUrlHint("environment", "https://files.example/anything-at-all")).toBeNull();
    expect(creativeAssetFileUrlHint("template", "https://files.example/anything-at-all")).toBeNull();
    expect(creativeAssetFileUrlHint("animation", "https://files.example/anything-at-all")).toBeNull();
  });

  it("checks photo/texture/font/sticker extensions too", () => {
    expect(creativeAssetFileUrlHint("photo", "https://files.example/a.png")).toBeNull();
    expect(creativeAssetFileUrlHint("photo", "https://files.example/a.pdf")).not.toBeNull();
    expect(creativeAssetFileUrlHint("font", "https://files.example/a.woff2")).toBeNull();
    expect(creativeAssetFileUrlHint("font", "https://files.example/a.exe")).not.toBeNull();
    expect(creativeAssetFileUrlHint("sticker", "https://files.example/a.svg")).toBeNull();
  });
});
