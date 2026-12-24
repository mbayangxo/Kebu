/**
 * Schema/validation unit tests for an object's positional (3D) sound
 * (`spaceAudioSchema` / `SpaceObject.audio`). The real Web Audio wiring —
 * three.js's `PositionalAudio` attached to the object's own group,
 * attenuated by real listener/source distance, gated behind the space's own
 * sound toggle — needs a real browser and is verified in
 * `tests/create/e2e-space-block.spec.ts`, the same schema-here/
 * rendering-there split this track already uses for physics and rigged
 * playback.
 */
import { describe, expect, it } from "vitest";
import { immersiveSpaceSchema, restaurantRoom, spaceAudioSchema, spaceObjectSchema } from "@/lib/create/immersive-space";

describe("spaceAudioSchema", () => {
  it("accepts no url at all — enabled but silent until a sound file is chosen, the same half-configured state an object with no modelUrl allows", () => {
    const parsed = spaceAudioSchema.parse({});
    expect(parsed).toEqual({ url: undefined, volume: 1, loop: true, refDistance: 2, maxDistance: 30 });
  });

  it("accepts a minimal https:// url and fills in every default", () => {
    const parsed = spaceAudioSchema.parse({ url: "https://example.com/chime.mp3" });
    expect(parsed).toEqual({ url: "https://example.com/chime.mp3", volume: 1, loop: true, refDistance: 2, maxDistance: 30 });
  });

  it("accepts a /path link and a small embedded data:audio/ URI (an author's own inline sound, no asset-library trip needed)", () => {
    expect(() => spaceAudioSchema.parse({ url: "/library/click.wav" })).not.toThrow();
    expect(() => spaceAudioSchema.parse({ url: "data:audio/wav;base64,UklGRiQAAABXQVZFZm10" })).not.toThrow();
  });

  it.each([
    ["a bare relative path", "click.mp3"],
    ["a protocol-relative URL", "//example.com/click.mp3"],
    ["an insecure http:// URL", "http://example.com/click.mp3"],
    ["a non-audio data: URI", "data:text/plain;base64,aGk="],
    ["a javascript: URI", "javascript:alert(1)"],
  ])("rejects %s", (_label, url) => {
    expect(() => spaceAudioSchema.parse({ url })).toThrow();
  });

  it("rejects volume, refDistance and maxDistance outside their real ranges", () => {
    const base = { url: "https://example.com/a.mp3" };
    expect(() => spaceAudioSchema.parse({ ...base, volume: 1.1 })).toThrow();
    expect(() => spaceAudioSchema.parse({ ...base, volume: -0.1 })).toThrow();
    expect(() => spaceAudioSchema.parse({ ...base, refDistance: 0 })).toThrow();
    expect(() => spaceAudioSchema.parse({ ...base, maxDistance: 0.5 })).toThrow();
  });

  it("keeps an explicit loop:false and a non-default volume/distance instead of silently defaulting them", () => {
    const parsed = spaceAudioSchema.parse({ url: "https://example.com/a.mp3", volume: 0.4, loop: false, refDistance: 5, maxDistance: 12 });
    expect(parsed).toEqual({ url: "https://example.com/a.mp3", volume: 0.4, loop: false, refDistance: 5, maxDistance: 12 });
  });
});

const ROOM_OBJECT_BASE = { id: "obj-1", type: "box" as const, position: [0, 0, 0] as [number, number, number], rotationY: 0 };

describe("spaceObjectSchema.audio", () => {
  it("is optional — an object with no audio parses exactly as before this field existed", () => {
    const parsed = spaceObjectSchema.parse(ROOM_OBJECT_BASE);
    expect(parsed.audio).toBeUndefined();
  });

  it("round-trips a fully configured audio source on an object", () => {
    const audio = { url: "https://example.com/engine-hum.mp3", volume: 0.6, loop: true, refDistance: 1.5, maxDistance: 20 };
    const parsed = spaceObjectSchema.parse({ ...ROOM_OBJECT_BASE, audio });
    expect(parsed.audio).toEqual(audio);
  });

  it("is independent of physics and animation — a sound source can also fall or swing, all three fields coexist without conflict", () => {
    const parsed = spaceObjectSchema.parse({
      ...ROOM_OBJECT_BASE,
      audio: { url: "https://example.com/a.mp3" },
      physics: { mass: 1 },
    });
    expect(parsed.audio?.url).toBe("https://example.com/a.mp3");
    expect(parsed.physics?.mass).toBe(1);
  });

  it("rejects an object whose audio payload is itself invalid (an unsafe URL), the same atomic-validation convention as every other opaque field", () => {
    expect(() => spaceObjectSchema.parse({ ...ROOM_OBJECT_BASE, audio: { url: "javascript:alert(1)" } })).toThrow();
  });
});

describe("immersiveSpaceSchema with an audio-bearing object", () => {
  it("parses a whole, real space document (the existing restaurantRoom preset) with one sounding object added to its objects", () => {
    const space = restaurantRoom();
    space.objects = [...space.objects, { ...ROOM_OBJECT_BASE, audio: { url: "https://example.com/a.mp3", volume: 1, loop: true, refDistance: 2, maxDistance: 30 } }];
    const parsed = immersiveSpaceSchema.parse(space);
    expect(parsed.objects.at(-1)!.audio?.url).toBe("https://example.com/a.mp3");
  });
});
