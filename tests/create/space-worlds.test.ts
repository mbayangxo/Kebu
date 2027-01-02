import { describe, expect, it } from "vitest";
import { mediaGallery, parseImmersiveSpace, restaurantRoom } from "@/lib/create/immersive-space";
import { sectionPropsForSave } from "@/lib/create/section-props-boundary";
import { connectedDestinations, enterConnectedWorld, HOME_WORLD_ID, resolveConnectedWorld } from "@/lib/create/space-worlds";


describe("space connected worlds", () => {
  it("older spaces without worlds still parse", () => {
    const parsed = parseImmersiveSpace(restaurantRoom());
    expect(parsed.ok, parsed.ok ? "" : parsed.error).toBe(true);
    if (parsed.ok) expect(parsed.space.worlds ?? {}).toEqual({});
  });

  it("round-trips annexes and a connected gallery through JSON and the gallery save boundary", () => {
    const first = parseImmersiveSpace({ ...restaurantRoom(), worlds: { gallery: mediaGallery() }, annexes: [{ id: "kitchen", name: "Kitchen", attach: "north", length: 6, width: 6, height: 3.2, doorwayWidth: 1.4, doorwayHeight: 2.2 }] });
    expect(first.ok, first.ok ? "" : first.error).toBe(true);
    const again = parseImmersiveSpace(JSON.parse(JSON.stringify(first.ok ? first.space : null)));
    expect(again).toEqual(first);
    const saved = sectionPropsForSave("gallery", { layout: "space", items: [], space: first.ok ? first.space : null });
    expect(saved.ok, saved.ok ? "" : saved.error).toBe(true);
    if (saved.ok) {
      const stored = parseImmersiveSpace(saved.props.space);
      expect(stored.ok, stored.ok ? "" : stored.error).toBe(true);
      if (stored.ok) {
        expect(stored.space.annexes?.[0]?.id).toBe("kitchen");
        expect(stored.space.worlds?.gallery?.name).toBe(mediaGallery().name);
      }
    }
  });

  it("enters a saved world and returns home", () => {
    const parsed = parseImmersiveSpace({ ...restaurantRoom(), worlds: { gallery: mediaGallery() } });
    expect(parsed.ok, parsed.ok ? "" : parsed.error).toBe(true);
    if (!parsed.ok) return;
    const entered = enterConnectedWorld(parsed.space, "gallery");
    expect(entered).toEqual({ worldId: "gallery", stop: 0 });
    expect(resolveConnectedWorld(parsed.space, "gallery").name).toBe(mediaGallery().name);
    expect(enterConnectedWorld(parsed.space, HOME_WORLD_ID)).toEqual({ worldId: null, stop: 0 });
    expect(enterConnectedWorld(parsed.space, "missing")).toBeNull();
    expect(connectedDestinations(parsed.space, null).some((d) => d.id === "gallery")).toBe(true);
    expect(connectedDestinations(parsed.space, "gallery").some((d) => d.id === HOME_WORLD_ID)).toBe(true);
  });

  it("rejects a reserved home id, nested worlds, and more than six connected spaces", () => {
    expect(parseImmersiveSpace({ ...restaurantRoom(), worlds: { home: mediaGallery() } }).ok).toBe(false);
    expect(parseImmersiveSpace({ ...restaurantRoom(), worlds: { gallery: { ...mediaGallery(), worlds: { restaurant: restaurantRoom() } } } }).ok).toBe(false);
    const many = Object.fromEntries(["a", "b", "c", "d", "e", "f", "g"].map((id) => [id, mediaGallery()]));
    expect(parseImmersiveSpace({ ...restaurantRoom(), worlds: many }).ok).toBe(false);
  });

  it("keeps a portal rule aimed at a saved world", () => {
    const parsed = parseImmersiveSpace({
      ...restaurantRoom(),
      objects: [{ id: "portal-surface", type: "plane", position: [0, 1.35, 0.2], rotationY: 0, size: [1.2, 2.2, 0.05] }],
      surfaces: [],
      timelines: [],
      interactions: [{ id: "doorway", trigger: { type: "click", target: "portal-surface" }, conditions: [], actions: [{ type: "enter-portal", spaceId: "gallery" }] }],
      worlds: { gallery: mediaGallery() },
    });
    expect(parsed.ok, parsed.ok ? "" : parsed.error).toBe(true);
  });
});
