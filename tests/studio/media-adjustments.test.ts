import { describe, expect, it } from "vitest";
import { canvasLayerSchema } from "@/lib/studio/canvas-document";
import { mediaFilterCss, normalizeMediaAdjustments } from "@/lib/studio/media-adjustments";

describe("Studio media adjustments", () => {
  it("keeps neutral media unfiltered", () => {
    expect(mediaFilterCss({})).toBeUndefined();
    expect(mediaFilterCss({ brightness: 1, contrast: 1, saturation: 1, grayscale: 0, blur: 0 })).toBeUndefined();
  });

  it("builds one adjustment contract for image/video preview and export", () => {
    expect(mediaFilterCss({ brightness: 1.15, contrast: 0.9, saturation: 1.4, grayscale: 0.25, blur: 2 }))
      .toBe("brightness(1.15) contrast(0.9) saturate(1.4) grayscale(0.25) blur(2px)");
  });

  it("clamps media adjustment values", () => {
    expect(normalizeMediaAdjustments({ brightness: 9, contrast: -1, saturation: 8, grayscale: 3, blur: 90 }))
      .toEqual({ brightness: 2, contrast: 0, saturation: 3, grayscale: 1, blur: 40 });
  });

  it("persists adjustments through the validated canvas layer schema", () => {
    const layer = canvasLayerSchema.parse({
      id: "ly_test",
      type: "image",
      name: "Photo",
      x: 0,
      y: 0,
      width: 300,
      height: 300,
      rotation: 0,
      opacity: 1,
      locked: false,
      imageUrl: "https://example.com/photo.jpg",
      brightness: 1.2,
      contrast: 0.85,
      saturation: 1.5,
      grayscale: 0.1,
      blur: 3,
    });
    expect(layer.brightness).toBe(1.2);
    expect(layer.blur).toBe(3);
  });
});

it("retains photo grading and blend mode when converted to an editable video", async () => {
  const { defaultCanvasDocument } = await import("@/lib/studio/canvas-document");
  const { designDocumentToComposition } = await import("@/lib/studio/design-to-composition");
  const doc = defaultCanvasDocument("instagram_post", {businessName:"Studio"});
  const layer = canvasLayerSchema.parse({
    id:"ly_grade", name:"Campaign", type:"image", imageUrl:"https://example.com/campaign.jpg",
    x:0, y:0, width:400, height:400, locked:false, opacity:1, rotation:0,
    brightness:0.9, contrast:1.15, saturation:1.3, blendMode:"multiply",
  });
  doc.pages[0].layers = [layer];
  const converted = designDocumentToComposition(doc).clips[0].designLayer!;
  expect(mediaFilterCss(converted)).toBe("brightness(0.9) contrast(1.15) saturate(1.3)");
  expect(converted.blendMode).toBe("multiply");
});

it("copies only image adjustments to unlocked photos and avoids an empty history entry", async () => {
  const {matchPagePhotos,photoLooks}=await import("@/lib/studio/media-adjustments");
  const layers=[
    {id:"a",type:"image",...photoLooks.Product},
    {id:"b",type:"image",brightness:0.8,cropW:0.3},
    {id:"c",type:"image",brightness:0.8,locked:true},
    {id:"d",type:"video",brightness:0.8},
  ];
  const next=matchPagePhotos(layers,"a");
  expect(next[1]).toEqual({...layers[1],...photoLooks.Product});
  expect(next[2]).toBe(layers[2]);
  expect(next[3]).toBe(layers[3]);
  expect(matchPagePhotos(next,"a")).toBe(next);
});
