import { beforeEach, describe, expect, test, vi } from "vitest";
import { mediaGallery, screeningRoom, parseImmersiveSpace } from "@/lib/create/immersive-space";
import { mergePackage, packEnvironment, packObjects, packTimeline, parseSpacePackage, parseSpacePackageBytes, spacePackageFile } from "@/lib/create/space-package";

const roundTrip = (v: unknown) => JSON.parse(JSON.stringify(v));

describe("3D packages", () => {
  test("an object kit carries its screens, own rules and timelines, and drops chapter jumps", () => {
    const g = mediaGallery();
    const pkg = packObjects(g, ["laptop", "phone", "plinth"]);
    if (pkg.kind !== "object") throw new Error("kind");
    expect(pkg.objects.map((o) => o.id)).toEqual(["laptop", "plinth", "phone"]);
    expect(pkg.surfaces.map((s) => s.id).sort()).toEqual(["laptop-feed", "phone-feed"]);
    expect(pkg.interactions.map((r) => r.id)).toEqual(["phone-swipe"]); // laptop-desk is a chapter jump; key-n isn't triggered by the objects
    expect(pkg.timelines.map((t) => t.id)).toEqual(["phone-turn"]);
    expect(parseSpacePackage(roundTrip(pkg)).ok).toBe(true);
  });

  test("merging into a space renames clashing ids and every reference follows", () => {
    const g = mediaGallery();
    const pkg = packObjects(g, ["phone", "plinth"]);
    const merged = mergePackage(g, pkg, { at: [2, 0, 2] }); // the kit's first object (the plinth) lands here
    if (!merged.ok) throw new Error(merged.error);
    const s = merged.space;
    expect(s.objects.filter((o) => o.type === "phone").map((o) => o.id)).toEqual(["phone", "phone-2"]);
    expect(s.objects.find((o) => o.id === "plinth-2")!.position).toEqual([2, 0, 2]);
    expect(s.objects.find((o) => o.id === "phone-2")!.position).toEqual([2, 0.76, 2]);
    const surf = s.surfaces!.find((x) => x.objectId === "phone-2")!;
    expect(surf.id).toBe("phone-feed-2");
    const rule = s.interactions!.find((r) => r.trigger.type === "click" && r.trigger.target === "phone-2")!;
    expect(rule.actions[0]).toMatchObject({ type: "next-item", surfaceId: "phone-feed-2" });
    expect(s.timelines!.find((t) => t.id === "phone-turn-2")!.tracks[0]!.objectId).toBe("phone-2");
    expect(parseImmersiveSpace(s).ok).toBe(true);
  });

  test("an animation re-targets onto a chosen object; an environment replaces the space", () => {
    const g = mediaGallery();
    const anim = packTimeline(g, "phone-turn")!;
    const room = screeningRoom();
    expect(mergePackage(room, anim).ok).toBe(false);
    const target = room.objects[0]!.id;
    const merged = mergePackage(room, anim, { targetObjectId: target });
    if (!merged.ok) throw new Error(merged.error);
    expect(merged.space.timelines!.at(-1)!.tracks.every((t) => t.objectId === target)).toBe(true);
    const env = mergePackage(room, packEnvironment(g));
    expect(env.ok && env.space.name).toBe("Media gallery");
  });

  test("bad bytes, unsafe links and broken references are refused", () => {
    expect(parseSpacePackageBytes(new TextEncoder().encode("{not json")).ok).toBe(false);
    expect(parseSpacePackageBytes(new Uint8Array(600_001)).ok).toBe(false);
    const pkg = roundTrip(packObjects(mediaGallery(), ["phone", "plinth"]));
    pkg.surfaces[0].items[0].src = "javascript:alert(1)";
    expect(parseSpacePackage(pkg).ok).toBe(false);
    const dangling = roundTrip(packObjects(mediaGallery(), ["phone", "plinth"]));
    dangling.surfaces[0].objectId = "nowhere";
    expect(parseSpacePackage(dangling).ok).toBe(false);
    expect(parseSpacePackage({ format: "other", version: 1, kind: "animation", name: "x" }).ok).toBe(false);
    expect(spacePackageFile(packEnvironment(mediaGallery())).name).toBe("media-gallery.kebu-space.json");
  });
});

// ---- Upload route: packages are validated before storage -------------------
const storageUpload = vi.fn();
const insert = vi.fn();
const access = vi.fn();
vi.mock("@/lib/create/auth", () => ({
  requireUser: async () => ({ supabase: {}, user: { id: "user-1", email: "a@example.com" } }),
  logCreate: () => {},
}));
vi.mock("@/lib/api-guard", () => ({ builderRateLimit: () => null }));
vi.mock("@/lib/create/project-access", () => ({
  assertProjectEditorAccess: (...args: unknown[]) => access(...args),
  dbForProjectAccess: () => ({ from: () => ({ insert }) }),
}));
vi.mock("@/lib/opportunity/admin", () => ({
  createServiceClient: () => ({ storage: { from: () => ({
    upload: storageUpload,
    getPublicUrl: (path: string) => ({ data: { publicUrl: `https://cdn.example/site-assets/${path}` } }),
  }) } }),
}));
async function post(file: File, mode = "normal") {
  const { POST } = await import("@/app/api/projects/[id]/assets/upload/route");
  const form = new FormData();
  form.append("file", file);
  form.append("kind", "space");
  const req = new Request("http://localhost/api/projects/project-1/assets/upload", { method: "POST", body: form, headers: { "X-Kebu-Data-Mode": mode } });
  return POST(req, { params: Promise.resolve({ id: "project-1" }) });
}

describe("3D package upload route", () => {
  beforeEach(() => {
    storageUpload.mockReset().mockResolvedValue({ error: null });
    insert.mockReset().mockResolvedValue({ error: null });
    access.mockReset().mockResolvedValue({ via: "owner", project: { owner_id: "user-1" } });
  });
  test("a valid package is stored as JSON with a .kebu-space.json name, even on Data Saver", async () => {
    const res = await post(spacePackageFile(packEnvironment(mediaGallery())), "data_saver");
    expect(res.status).toBe(200);
    const [path, , options] = storageUpload.mock.calls[0];
    expect(path).toMatch(/^user-1\/project-1\/space-\d+\.kebu-space\.json$/);
    expect(options).toMatchObject({ contentType: "application/json", upsert: false });
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ kind: "file" }));
  });
  test("anything that isn't a valid package never reaches storage", async () => {
    const res = await post(new File(["<html>"], "x.kebu-space.json", { type: "application/json" }));
    expect(res.status).toBe(400);
    expect(storageUpload).not.toHaveBeenCalled();
  });
  test("no editor access, no upload", async () => {
    access.mockResolvedValue(null);
    const res = await post(spacePackageFile(packEnvironment(mediaGallery())));
    expect(res.status).toBe(404);
    expect(storageUpload).not.toHaveBeenCalled();
  });
  test("until the storage migration is applied the bucket refusal is explained", async () => {
    storageUpload.mockResolvedValue({ error: { message: "mime type application/json is not supported" } });
    const res = await post(spacePackageFile(packEnvironment(mediaGallery())));
    expect((await res.json()).error).toContain("site_assets_space_packages");
  });
});

describe("light-view stills on a space", () => {
  test("https and /path stills are kept; other links are refused", () => {
    const g = mediaGallery();
    expect(parseImmersiveSpace({ ...g, stills: { hall: { landscape: "https://cdn.example/a.webp", portrait: "/b.webp" } } }).ok).toBe(true);
    expect(parseImmersiveSpace({ ...g, stills: { hall: { landscape: "javascript:alert(1)" } } }).ok).toBe(false);
    expect(parseImmersiveSpace({ ...g, stills: { hall: { landscape: "//evil.example/a.webp" } } }).ok).toBe(false);
  });
});
