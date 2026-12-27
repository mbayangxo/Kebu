import { describe, expect, it } from "vitest";
import {
  CHILD_LEVEL,
  isValidAncestryChain,
  isValidChildLevel,
  nodeDraftToRow,
  nodeFromRow,
  newProductionNode,
  resolveVisualBible,
  visualBibleSchema,
  type ProductionNode,
} from "@/lib/studio/film-creative-direction";

function node(partial: Partial<ProductionNode>): ProductionNode {
  return {
    id: "n",
    parentId: null,
    ownerId: "owner",
    businessId: null,
    level: "production",
    title: "Untitled",
    orderKey: "a",
    visualBible: {},
    ...partial,
  };
}

describe("Film Creative Direction — hierarchy level rules", () => {
  it("the explicit child-level map is exactly production->season->episode->scene->shot", () => {
    expect(CHILD_LEVEL).toEqual({ production: "season", season: "episode", episode: "scene", scene: "shot", shot: null });
  });

  it("a production may only be a root (no parent)", () => {
    expect(isValidChildLevel(null, "production")).toBe(true);
    expect(isValidChildLevel(null, "season")).toBe(false);
  });

  it("a shot may not skip directly under a season — it must be scene's own child", () => {
    expect(isValidChildLevel("season", "shot")).toBe(false);
    expect(isValidChildLevel("scene", "shot")).toBe(true);
  });

  it("every adjacent level pairing in the real chain is valid, and no level is its own child", () => {
    const chain: [import("@/lib/studio/film-creative-direction").ProductionLevel, import("@/lib/studio/film-creative-direction").ProductionLevel][] = [
      ["production", "season"], ["season", "episode"], ["episode", "scene"], ["scene", "shot"],
    ];
    for (const [parent, child] of chain) expect(isValidChildLevel(parent, child)).toBe(true);
    for (const level of ["production", "season", "episode", "scene", "shot"] as const) {
      expect(isValidChildLevel(level, level)).toBe(false);
    }
  });
});

describe("Film Creative Direction — Visual Bible inheritance and override resolution", () => {
  const production = node({ id: "p1", parentId: null, level: "production", title: "The Last Crossing", visualBible: {
    lighting: { value: "natural, high-contrast", overridden: false, referenceImages: [], note: undefined },
    colorPalette: { value: "desaturated teal and rust", overridden: false, referenceImages: [] },
  } });
  const season = node({ id: "s1", parentId: "p1", level: "season", title: "Season 1", visualBible: {
    costume: { value: "period-accurate 1950s", overridden: false, referenceImages: [] },
  } });
  const episode = node({ id: "e1", parentId: "s1", level: "episode", title: "Episode 1" });
  const scene = node({ id: "sc1", parentId: "e1", level: "scene", title: "Harbour at dusk", visualBible: {
    // An intentional departure from the season's own lighting default, recorded as such.
    lighting: { value: "golden hour, warm", overridden: true, referenceImages: ["ref1.jpg"], note: "Director's call for this one scene" },
  } });

  it("a leaf node with no opinion inherits every ancestor's value, un-overridden", () => {
    const resolved = resolveVisualBible([production, season]);
    expect(resolved.lighting).toMatchObject({ value: "natural, high-contrast", overridden: false, setAtNodeId: "p1", setAtNodeTitle: "The Last Crossing" });
    expect(resolved.colorPalette?.setAtNodeId).toBe("p1");
    expect(resolved.costume).toMatchObject({ value: "period-accurate 1950s", setAtNodeId: "s1" });
  });

  it("an explicit override at a lower level replaces the inherited value and records exactly which node set it", () => {
    const resolved = resolveVisualBible([production, season, episode, scene]);
    expect(resolved.lighting).toMatchObject({
      value: "golden hour, warm",
      overridden: true,
      setAtNodeId: "sc1",
      setAtNodeTitle: "Harbour at dusk",
      note: "Director's call for this one scene",
    });
    // Categories the scene never touched keep inheriting from their real ancestor, unaffected.
    expect(resolved.colorPalette?.setAtNodeId).toBe("p1");
    expect(resolved.costume?.setAtNodeId).toBe("s1");
  });

  it("a category nothing in the chain has set yet is simply absent from the resolution — never fabricated", () => {
    const resolved = resolveVisualBible([production]);
    expect(resolved.vfx).toBeUndefined();
    expect(resolved.soundDirection).toBeUndefined();
  });

  it("the first node to ever set a category 'sets' it (is not treated as overriding nothing)", () => {
    const resolved = resolveVisualBible([production]);
    expect(resolved.lighting?.setAtNodeId).toBe("p1");
  });

  it("isValidAncestryChain rejects a corrupt chain (wrong parent link or wrong level order)", () => {
    expect(isValidAncestryChain([production, season, episode, scene])).toBe(true);
    expect(isValidAncestryChain([production, episode, scene])).toBe(false); // skips season
    expect(isValidAncestryChain([production, scene])).toBe(false); // skips season and episode
    expect(isValidAncestryChain([season, episode])).toBe(false); // doesn't start at a production root
    const wrongParent = node({ id: "s2", parentId: "someone-else", level: "season" });
    expect(isValidAncestryChain([production, wrongParent])).toBe(false);
  });
});

describe("Film Creative Direction — schema and row mapping", () => {
  it("newProductionNode() is a valid draft that passes its own schema", () => {
    expect(visualBibleSchema.parse(newProductionNode().visualBible)).toEqual({});
  });

  it("a real draft round-trips through nodeDraftToRow and nodeFromRow with the migration's real column names", () => {
    const draft = newProductionNode();
    const row = nodeDraftToRow({ ...draft, title: "Episode 1", level: "episode" as const });
    expect(row).toEqual({ level: "episode", title: "Episode 1", order_key: "a", visual_bible: {} });
    const full = nodeFromRow({
      id: "n1", parent_id: "p1", owner_id: "owner-1", business_id: null,
      level: "episode", title: "Episode 1", order_key: "a", visual_bible: { lighting: { value: "x", overridden: false, referenceImages: [] } },
    });
    expect(full).toMatchObject({ id: "n1", parentId: "p1", ownerId: "owner-1", level: "episode", title: "Episode 1" });
  });

  it("visualBibleSchema rejects an unknown category key but accepts every real one", () => {
    expect(visualBibleSchema.safeParse({ notARealCategory: { value: "x" } }).success).toBe(false);
    const full = Object.fromEntries(
      (["cinematography", "lighting", "colorPalette", "costume", "characterStyling", "hairMakeup", "productionDesign", "props", "locations", "soundDirection", "vfx", "continuity"] as const)
        .map((c) => [c, { value: `${c} note`, overridden: true }]),
    );
    const parsed = visualBibleSchema.safeParse(full);
    expect(parsed.success).toBe(true);
  });
});
