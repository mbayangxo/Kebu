import { describe, expect, test } from "vitest";
import { fullMask, paintStroke } from "@/lib/create/cutout-mask";
import { exportAllSubjects, exportSubject, newSubject, nextSubjectId, nextSubjectName, subjectSlug } from "@/lib/create/product-photo";

type Px = [number, number, number, number?];
function image(width: number, height: number, paint: (x: number, y: number) => Px) {
  const img = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const [r, g, b, a = 255] = paint(x, y);
    img.set([r, g, b, a], (y * width + x) * 4);
  }
  return img;
}
const PINK: Px = [246, 180, 205];
const SUBJECT: Px = [40, 30, 90];
/** 20×20 photo, two disjoint 4×4 "subjects" at (1,1) and (14,14). */
function twoSubjectsPhoto() {
  return image(20, 20, (x, y) => {
    if (x >= 1 && x < 5 && y >= 1 && y < 5) return SUBJECT;
    if (x >= 14 && x < 18 && y >= 14 && y < 18) return SUBJECT;
    return PINK;
  });
}

describe("subject naming/id helpers", () => {
  test("ids and names skip what already exists, even with a gap", () => {
    expect(nextSubjectId([])).toBe("s1");
    expect(nextSubjectId([{ id: "s1" }, { id: "s2" }])).toBe("s3");
    expect(nextSubjectId([{ id: "s1" }, { id: "s3" }])).toBe("s4"); // doesn't reuse the gap left by a deleted s2
    expect(nextSubjectName([])).toBe("Subject 1");
    expect(nextSubjectName([{ name: "Subject 1" }, { name: "Subject 2" }])).toBe("Subject 3");
    // Same "don't reuse a gap" behavior as the id helper: with 2 existing
    // names it starts counting from 3 regardless of what either is called.
    expect(nextSubjectName([{ name: "Subject 1" }, { name: "Renamed" }])).toBe("Subject 3");
  });

  test("newSubject starts fully kept, like the single-mask flow's initial state", () => {
    const s = newSubject("s1", "Subject 1", 10, 8);
    expect(s.mask).toEqual(fullMask(10, 8));
    expect(s.feather).toBe(1);
  });

  test("subjectSlug is filesystem/URL-safe and never empty", () => {
    expect(subjectSlug("Bottle 1!")).toBe("bottle-1");
    expect(subjectSlug("  ")).toBe("subject");
    expect(subjectSlug("Ünïcödé")).toMatch(/^[a-z0-9-]+$/);
  });
});

describe("exportSubject / exportAllSubjects", () => {
  test("crops a subject to its own visible bounds, independent of other subjects", () => {
    const img = twoSubjectsPhoto();
    const subject = newSubject("s1", "Bottle", 20, 20, 0);
    // Erase everything except the first 4×4 block — simulates the real editing flow.
    paintStroke(subject.mask, 20, 20, { x: 0, y: 0 }, { x: 19, y: 19 }, 40, false);
    paintStroke(subject.mask, 20, 20, { x: 1, y: 1 }, { x: 4, y: 4 }, 3, true);
    const exported = exportSubject({ width: 20, height: 20, pixels: img }, subject, 0);
    expect(exported).not.toBeNull();
    // Stayed near the first subject's corner and nowhere near the second
    // subject's block at (14,14)-(18,18) — the real thing this test checks.
    expect(exported!.bounds.x).toBeLessThan(10);
    expect(exported!.bounds.y).toBeLessThan(10);
    expect(exported!.bounds.x + exported!.width).toBeLessThan(14);
    expect(exported!.bounds.y + exported!.height).toBeLessThan(14);
  });

  test("returns null for a subject whose mask keeps nothing", () => {
    const img = twoSubjectsPhoto();
    const subject = newSubject("s1", "Empty", 20, 20, 0);
    for (let i = 0; i < subject.mask.length; i++) subject.mask[i] = 0;
    expect(exportSubject({ width: 20, height: 20, pixels: img }, subject, 0)).toBeNull();
  });

  test("exportAllSubjects skips an empty subject rather than throwing, keeps the rest", () => {
    const img = twoSubjectsPhoto();
    const good = newSubject("s1", "Good", 20, 20, 0);
    const empty = newSubject("s2", "Empty", 20, 20, 0);
    for (let i = 0; i < empty.mask.length; i++) empty.mask[i] = 0;
    const out = exportAllSubjects({ width: 20, height: 20, pixels: img }, [good, empty]);
    expect(out).toHaveLength(1);
    expect(out[0].id).toBe("s1");
  });

  test("two disjoint subjects, each isolated to its own product, export to non-overlapping bounds", () => {
    const img = twoSubjectsPhoto();
    const a = newSubject("s1", "A", 20, 20, 0);
    paintStroke(a.mask, 20, 20, { x: 0, y: 0 }, { x: 19, y: 19 }, 40, false);
    paintStroke(a.mask, 20, 20, { x: 1, y: 1 }, { x: 4, y: 4 }, 3, true);
    const b = newSubject("s2", "B", 20, 20, 0);
    paintStroke(b.mask, 20, 20, { x: 0, y: 0 }, { x: 19, y: 19 }, 40, false);
    paintStroke(b.mask, 20, 20, { x: 14, y: 14 }, { x: 17, y: 17 }, 3, true);
    const out = exportAllSubjects({ width: 20, height: 20, pixels: img }, [a, b], 0);
    expect(out).toHaveLength(2);
    expect(out[0].bounds.x).toBeLessThan(out[1].bounds.x);
    // No overlap between the two exported bounding boxes.
    const a1 = out[0].bounds, b1 = out[1].bounds;
    const overlapsX = a1.x < b1.x + b1.width && b1.x < a1.x + a1.width;
    const overlapsY = a1.y < b1.y + b1.height && b1.y < a1.y + a1.height;
    expect(overlapsX && overlapsY).toBe(false);
  });
});
