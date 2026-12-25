import { describe, expect, it } from "vitest";
import { defaultNativeCursorTrack } from "@/lib/creative-core";
import { applyCursorTrackEditPatch, buildCursorTrackEditSystemPrompt, cursorTrackEditPatchSchema } from "@/lib/yande/cursor-track-edit";

describe("cursorTrackEditPatchSchema", () => {
  it("accepts an empty patch — the honest 'nothing confidently changeable' answer", () => {
    expect(cursorTrackEditPatchSchema.safeParse({}).success).toBe(true);
  });

  it("rejects an out-of-range value rather than clamping it", () => {
    expect(cursorTrackEditPatchSchema.safeParse({ maxOffsetPx: 0 }).success).toBe(false);
    expect(cursorTrackEditPatchSchema.safeParse({ maxOffsetPx: 61 }).success).toBe(false);
    expect(cursorTrackEditPatchSchema.safeParse({ strength: 1.5 }).success).toBe(false);
    expect(cursorTrackEditPatchSchema.safeParse({ reachPx: 5 }).success).toBe(false);
  });

  it("rejects a reducedMotion value the capability doesn't support", () => {
    expect(cursorTrackEditPatchSchema.safeParse({ reducedMotion: "fade" }).success).toBe(false);
  });

  it("strips a per-device override field rather than accepting it — devices stay a visual-editor-only control for this slice", () => {
    const parsed = cursorTrackEditPatchSchema.safeParse({ strength: 0.5, devices: { mobile: { enabled: false } } });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data).not.toHaveProperty("devices");
  });
});

describe("applyCursorTrackEditPatch", () => {
  it("merges a bounded patch into the real current settings, leaving everything else untouched", () => {
    const current = { ...defaultNativeCursorTrack, maxOffsetPx: 12, strength: 0.4 };
    const result = applyCursorTrackEditPatch(current, { strength: 0.9 });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.track.strength).toBe(0.9);
      expect(result.track.maxOffsetPx).toBe(12); // untouched
      expect(result.track.reachPx).toBe(current.reachPx); // untouched
    }
  });

  it("starts from the real default when the element had no cursor tracking yet", () => {
    const result = applyCursorTrackEditPatch(undefined, { enabled: true, maxOffsetPx: 20 });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.track.enabled).toBe(true);
      expect(result.track.maxOffsetPx).toBe(20);
      expect(result.track).toMatchObject({ version: 1 });
    }
  });

  it("preserves an existing per-device override object even though the patch can never touch it", () => {
    const current = { ...defaultNativeCursorTrack, devices: { mobile: { enabled: false } } };
    const result = applyCursorTrackEditPatch(current, { reachPx: 700 });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.track.reachPx).toBe(700);
      expect(result.track.devices).toEqual({ mobile: { enabled: false } });
    }
  });

  it("re-validates the merged result with the real schema rather than assuming a bounded patch is always safe", () => {
    const result = applyCursorTrackEditPatch(defaultNativeCursorTrack, { maxOffsetPx: 60, strength: 1, reachPx: 4000 });
    expect(result.ok).toBe(true); // this particular combination is in fact valid — bounds, not a lie
  });
});

describe("buildCursorTrackEditSystemPrompt", () => {
  it("includes the real current settings and the real instruction, and forbids device overrides and repositioning", () => {
    const prompt = buildCursorTrackEditSystemPrompt({ ...defaultNativeCursorTrack, strength: 0.6 }, "track the cursor more strongly");
    expect(prompt).toContain('"strength":0.6');
    expect(prompt).toContain('Instruction: "track the cursor more strongly"');
    expect(prompt).toMatch(/cannot move, resize or reposition/i);
    expect(prompt).toMatch(/cannot set per-device overrides/i);
  });

  it("falls back to a disabled default when the element has no cursor tracking yet", () => {
    const prompt = buildCursorTrackEditSystemPrompt(undefined, "make the eyes track the cursor");
    expect(prompt).toContain('"enabled":false');
  });
});
