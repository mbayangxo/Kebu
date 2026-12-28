import { test, expect } from "vitest";
import { canvasDocumentSchema } from "@/lib/studio/canvas-document";
import { decodeSelection, encodeSelection, editableCutoutSchema } from "@/lib/studio/editable-cutout";

const source = { original: "https://example.org/input.png", output: "https://example.org/output.png",
  width: 3, height: 2, feather: 7 };
test("saving and reopening a canvas retains original, output, edge softness and untrimmed mask", async () => {
  const mask = new Uint8Array([0, 0, 30, 127, 255, 0]);
  const editableCutout = { ...source, gzip: await encodeSelection(mask) };
  const layer = { type:"image", id:"asset", x:0,y:0,width:400,height:300,imageUrl:source.output,editableCutout };
  const size = {width:400,height:300};
  const doc = { version:2,...size,pages:[{id:"first",...size,layers:[layer]}] };
  const reopened = canvasDocumentSchema.parse(JSON.parse(JSON.stringify(doc))).pages[0].layers[0];
  expect(reopened.editableCutout).toEqual(editableCutout);
  expect(await decodeSelection(reopened.editableCutout!,3,2)).toEqual(mask);
  expect(reopened.imageUrl).toBe(source.output);
});
test("rejects mismatched dimensions, unsafe sources, corruption, and invalid decompressed length", async () => {
  const saved = {...source, gzip:await encodeSelection(new Uint8Array(6))};
  await expect(decodeSelection(saved,2,3)).rejects.toThrow();
  expect(editableCutoutSchema.safeParse({...saved, original:"javascript:alert(1)"}).success).toBe(false);
  await expect(decodeSelection({...saved,gzip:"AAAA"},3,2)).rejects.toThrow();
  for (const length of [5,7,100000]) {
    await expect(decodeSelection({...saved,gzip:await encodeSelection(new Uint8Array(length))},3,2)).rejects.toThrow();
  }
});
