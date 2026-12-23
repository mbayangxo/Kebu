import { describe, expect, it } from "vitest";
import {
  advanceTimelines,
  dispatch,
  initialRuntime,
  interactivityFieldsSchema,
  sampleTimeline,
  type Interactivity,
} from "@/lib/create/space-interactions";
import { parseImmersiveSpace, screeningRoom } from "@/lib/create/immersive-space";

const stops = [{ id: "room" }, { id: "screen" }];
const tvRules: Interactivity = interactivityFieldsSchema.parse({
  state: { power: true },
  surfaces: [{ id: "tv-screen", objectId: "tv", items: [{ src: "/a.jpg" }, { src: "/b.jpg" }, { src: "/c.jpg" }] }],
  timelines: [{ id: "knob-turn", duration: 1, tracks: [{ objectId: "tv", property: "rotationY", keys: [{ t: 0, value: 0 }, { t: 1, value: 90, ease: "linear" }] }] }],
  interactions: [
    { id: "knob", trigger: { type: "click", target: "tv" }, conditions: [{ key: "power", op: "equals", value: true }], actions: [{ type: "next-item", surfaceId: "tv-screen" }, { type: "play-timeline", timelineId: "knob-turn" }] },
    { id: "power", trigger: { type: "key", key: "p" }, actions: [{ type: "toggle-state", key: "power" }, { type: "toggle-power", surfaceId: "tv-screen" }] },
    { id: "close", trigger: { type: "scroll-past", at: 0.5 }, actions: [{ type: "go-to-chapter", stopId: "screen" }] },
    { id: "watch", trigger: { type: "chapter-enter", target: "screen" }, actions: [{ type: "open-link", href: "https://example.com/watch" }] },
  ],
});

describe("space interactions", () => {
  it("click → next item + timeline, only while the condition holds", () => {
    let s = initialRuntime(tvRules, stops);
    s = dispatch(tvRules, stops, s, { type: "click", target: "tv" }).state;
    expect(s.surfaces["tv-screen"]!.index).toBe(1);
    expect(s.timelines["knob-turn"]!.direction).toBe(1);
    s = dispatch(tvRules, stops, s, { type: "key", key: "P" }).state;
    expect(s.vars.power).toBe(false);
    expect(s.surfaces["tv-screen"]!.on).toBe(false);
    s = dispatch(tvRules, stops, s, { type: "click", target: "tv" }).state;
    expect(s.surfaces["tv-screen"]!.index).toBe(1); // power off: rule skipped
  });

  it("items wrap around; scroll-past and chapter-enter produce host effects", () => {
    let s = initialRuntime(tvRules, stops);
    for (let k = 0; k < 4; k++) s = dispatch(tvRules, stops, s, { type: "click", target: "tv" }).state;
    expect(s.surfaces["tv-screen"]!.index).toBe(1);
    expect(dispatch(tvRules, stops, s, { type: "scroll", from: 0.4, to: 0.6 }).effects).toEqual([{ type: "chapter", index: 1 }]);
    expect(dispatch(tvRules, stops, s, { type: "scroll", from: 0.6, to: 0.7 }).effects).toEqual([]);
    expect(dispatch(tvRules, stops, s, { type: "chapter-enter", stopId: "screen" }).effects).toEqual([{ type: "open-link", href: "https://example.com/watch" }]);
  });

  it("timelines advance, stop at the end, and sample with easing", () => {
    let s = initialRuntime(tvRules, stops);
    s = dispatch(tvRules, stops, s, { type: "click", target: "tv" }).state;
    s = advanceTimelines(tvRules, s, 0.25);
    expect(sampleTimeline(tvRules.timelines[0]!, s.timelines["knob-turn"]!.time).tv!.rotationY).toBeCloseTo(22.5);
    s = advanceTimelines(tvRules, s, 5);
    expect(s.timelines["knob-turn"]).toEqual({ time: 1, direction: 0 });
  });

  it("a space with rules validates, and dangling references are explained", () => {
    const space = { ...screeningRoom(), ...tvRules };
    expect(parseImmersiveSpace(space).ok).toBe(true);
    const bad = { ...space, interactions: [{ id: "x", trigger: { type: "click", target: "ghost" }, actions: [{ type: "next-item", surfaceId: "tv-screen" }] }] };
    expect(parseImmersiveSpace(bad)).toMatchObject({ ok: false, error: expect.stringContaining("ghost") });
    const offScreen = { ...space, surfaces: [{ ...tvRules.surfaces[0]!, objectId: "sofa" }] };
    expect(parseImmersiveSpace(offScreen)).toMatchObject({ ok: false, error: expect.stringContaining("no screen") });
  });
});

describe("pruneInteractivity and section media", () => {
  it("drops what pointed at a deleted object instead of breaking the space", async () => {
    const { mediaGallery, pruneSpace, parseImmersiveSpace } = await import("@/lib/create/immersive-space");
    const g = mediaGallery();
    const next = pruneSpace({ ...g, objects: g.objects.filter((o) => o.id !== "phone") });
    expect(next.surfaces!.some((s) => s.objectId === "phone")).toBe(false);
    expect(next.interactions!.some((r) => r.id === "phone-swipe" || r.id === "key-n")).toBe(false);
    expect(next.timelines![0]!.tracks).toEqual([]);
    expect(parseImmersiveSpace(next).ok).toBe(true);
    expect(parseImmersiveSpace({ ...g, objects: g.objects.filter((o) => o.id !== "phone") }).ok).toBe(false);
  });

  it("the gallery preset is valid and a preset shows the section's own items", async () => {
    const { mediaGallery, parseImmersiveSpace } = await import("@/lib/create/immersive-space");
    const { withSectionMedia } = await import("@/app/components/create/space-section");
    expect(parseImmersiveSpace(mediaGallery()).ok).toBe(true);
    const out = withSectionMedia(mediaGallery(), [{ src: "/a.jpg", alt: "A" }, { src: "/b.jpg" }, { src: "javascript:alert(1)" }]);
    const srcs = out.surfaces!.flatMap((s) => s.items.map((i) => i.src));
    expect(new Set(srcs)).toEqual(new Set(["/a.jpg", "/b.jpg"]));
    expect(parseImmersiveSpace(out).ok).toBe(true);
  });
});
