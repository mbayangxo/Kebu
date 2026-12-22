import { describe, expect, it } from "vitest";
import {
  clearDeviceOverrideKeys,
  deviceScopedPatch,
  DEVICE_OVERRIDE_KEYS,
  hasDeviceOverrideKeys,
  mergeDeviceAwareSectionProps,
  patchDeviceProp,
  readDeviceOverride,
} from "@/lib/create/device-overrides";

describe("builder responsive overrides", () => {
  it("keeps desktop base untouched when editing mobile", () => {
    const base = {
      titleTextFontSize: 18,
      layerScales: { titleLogo: 1 },
    };
    const next = patchDeviceProp(base, "mobile", {
      titleTextFontSize: 24,
      layerScales: { titleLogo: 1.4 },
    });

    expect(next.titleTextFontSize).toBe(18);
    expect(mergeDeviceAwareSectionProps(next, "mobile")).toMatchObject({
      titleTextFontSize: 24,
      layerScales: { titleLogo: 1.4 },
    });
  });

  it("detects and clears only the selected mobile override keys", () => {
    const props = {
      titleTextFontSize: 18,
      sectionMinHeightPx: 720,
      deviceOverrides: {
        mobile: {
          titleTextFontSize: 26,
          sectionMinHeightPx: 900,
        },
      },
    };

    expect(hasDeviceOverrideKeys(props, "mobile", ["titleTextFontSize"])).toBe(true);

    const patch = clearDeviceOverrideKeys(props, "mobile", ["titleTextFontSize"]);
    const next = { ...props, ...patch };

    expect(hasDeviceOverrideKeys(next, "mobile", ["titleTextFontSize"])).toBe(false);
    expect(hasDeviceOverrideKeys(next, "mobile", ["sectionMinHeightPx"])).toBe(true);
    expect(mergeDeviceAwareSectionProps(next, "mobile").titleTextFontSize).toBe(18);
    expect(mergeDeviceAwareSectionProps(next, "mobile").sectionMinHeightPx).toBe(900);
  });

  it("gallery lists 'items' as device-overridable — the motion-editor spec's responsive per-breakpoint overrides for scene tracks ride on this, not a parallel mechanism", () => {
    expect(DEVICE_OVERRIDE_KEYS.gallery).toContain("items");
  });

  it("routes a gallery items/tracks edit made while editing mobile into the mobile override, not the shared desktop base (regression: 'items' was missing from DEVICE_OVERRIDE_KEYS.gallery, so a Builder edit made while Tablet/Mobile was selected silently overwrote every visitor's desktop composition)", () => {
    const desktopTrack = { kind: "image" as const, label: "Desktop hero", url: "/a.png", frames: [{ at: 0, x: 50, y: 50, rotation: 0, scale: 1, opacity: 100, ease: "linear" as const }] };
    const props = {
      heading: "Scene",
      layout: "immersive",
      items: [{ src: "/shot.jpg", alt: "", tracks: [desktopTrack] }],
    };
    const mobileTrack = { ...desktopTrack, label: "Mobile hero", frames: [{ ...desktopTrack.frames[0], x: 30 }] };
    const patch = deviceScopedPatch("gallery", props, "mobile", {
      items: [{ src: "/shot.jpg", alt: "", tracks: [mobileTrack] }],
    });
    const next = { ...props, ...patch };

    // Desktop base is untouched — every desktop visitor still sees the original track.
    expect(next.items).toEqual(props.items);
    // Mobile gets its own override.
    const mobileItems = readDeviceOverride(next, "mobile", "items") as typeof props.items;
    expect(mobileItems[0].tracks![0].label).toBe("Mobile hero");
    expect(mobileItems[0].tracks![0].frames[0].x).toBe(30);
    // Desktop readers are unaffected by the mobile override.
    expect((readDeviceOverride(next, "desktop", "items") as typeof props.items)[0].tracks![0].label).toBe("Desktop hero");
  });
});
