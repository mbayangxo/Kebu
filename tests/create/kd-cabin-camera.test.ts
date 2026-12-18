import { describe, expect, it } from "vitest";
import { cabinCamera, cabinStill } from "@/app/components/create/cabin";
import STILLS from "@/lib/create/kdirection-cabin-stills.json";

const VIEWPORTS = [{ w: 1440, h: 900 }, { w: 820, h: 1180 }, { w: 390, h: 844 }, { w: 2560, h: 1080 }];
const FOCI = [{ x: 0, y: 0, zoom: 1 }, { x: 1, y: 1, zoom: 1 }, { x: 0.22, y: 0.6, zoom: 1.85 }, { x: 0.495, y: 0.36, zoom: 2.1 }];
const LOOKS = [{ x: 0, y: 0 }, { x: -1, y: -1 }, { x: 1, y: 1 }, { x: 40, y: -40 }];

describe("cabinCamera", () => {
  it("always covers the stage, so no photo edge is ever visible", () => {
    for (const stage of VIEWPORTS) for (const focus of FOCI) for (const look of LOOKS) {
      const cam = cabinCamera(stage, focus, look);
      expect(cam.w).toBeGreaterThanOrEqual(stage.w);
      expect(cam.h).toBeGreaterThanOrEqual(stage.h);
      expect(cam.x).toBeLessThanOrEqual(0);
      expect(cam.y).toBeLessThanOrEqual(0);
      expect(cam.x + cam.w).toBeGreaterThanOrEqual(stage.w - 1e-6);
      expect(cam.y + cam.h).toBeGreaterThanOrEqual(stage.h - 1e-6);
    }
  });

  it("centres an interior focal point when there is room", () => {
    const stage = { w: 1440, h: 900 };
    const cam = cabinCamera(stage, { x: 0.5, y: 0.5, zoom: 2 }, { x: 0, y: 0 });
    expect(cam.x + 0.5 * cam.w).toBeCloseTo(stage.w / 2);
    expect(cam.y + 0.5 * cam.h).toBeCloseTo(stage.h / 2);
  });

  it("looking right moves the view right (world shifts left)", () => {
    const stage = { w: 1440, h: 900 }, focus = { x: 0.5, y: 0.5, zoom: 1.5 };
    expect(cabinCamera(stage, focus, { x: 1, y: 0 }).x).toBeLessThan(cabinCamera(stage, focus, { x: 0, y: 0 }).x);
  });
});

describe("Lite view stills", () => {
  it("are original renders listed with provenance, one per stop in both orientations", () => {
    expect(STILLS.rights).toMatch(/Original KEBU render/);
    expect(STILLS.stills.landscape).toHaveLength(5);
    expect(STILLS.stills.portrait).toHaveLength(5);
    for (const s of [...STILLS.stills.landscape, ...STILLS.stills.portrait]) {
      expect(s.src).toMatch(/^\/templates\/kdirection\/cabin-stills\/(landscape|portrait)-\d\.webp$/);
      for (const h of s.hotspots) expect(h.x >= 0 && h.x <= 1 && h.y >= 0 && h.y <= 1).toBe(true);
    }
  });

  it("phones get the portrait still, wide screens the landscape one", () => {
    expect(cabinStill({ w: 390, h: 844 }, 1).src).toContain("portrait-2");
    expect(cabinStill({ w: 1440, h: 900 }, 1).src).toContain("landscape-2");
    expect(cabinStill({ w: 1440, h: 900 }, 99).src).toContain("landscape-5");
  });
});
