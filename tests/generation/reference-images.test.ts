import { describe, expect, it, vi, afterEach } from "vitest";
vi.mock("server-only", () => ({}));
import { trustedMediaUrl } from "@/lib/generation/trusted-media";
import { fetchReferenceImages } from "@/lib/generation/reference-images";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("trustedMediaUrl — the one shared trust boundary for lib/generation/*", () => {
 it("trusts an explicitly configured host and Kebu's own Supabase Storage hosts, over https only, with no embedded credentials", () => {
  vi.stubEnv("CREATIVE_GENERATION_MEDIA_HOSTS", "configured.example.com, other.example.com");
  expect(trustedMediaUrl("https://configured.example.com/a.png")).toBeTruthy();
  expect(trustedMediaUrl("https://project-ref.supabase.co/storage/v1/object/public/site-assets/a.png")).toBeTruthy();
 });
 it("rejects an unlisted host, a non-https URL, an embedded credential, and a malformed URL", () => {
  vi.stubEnv("CREATIVE_GENERATION_MEDIA_HOSTS", "configured.example.com");
  expect(trustedMediaUrl("https://unknown.invalid/a.png")).toBeNull();
  expect(trustedMediaUrl("http://configured.example.com/a.png")).toBeNull();
  expect(trustedMediaUrl("https://user:pass@configured.example.com/a.png")).toBeNull();
  expect(trustedMediaUrl("not a url")).toBeNull();
 });
});

describe("fetchReferenceImages — Visual Reference Intelligence's trusted reference-screenshot fetch", () => {
 it("fetches a trusted JPEG/PNG reference and returns it as real provider-ready image bytes, with no warnings", async () => {
  const bytes = new TextEncoder().encode("fixture-image-bytes");
  const transport = vi.fn(async (url: string | URL) => {
   expect(String(url)).toBe("https://project-ref.supabase.co/storage/v1/object/public/site-assets/a.png");
   return new Response(bytes, { status: 200, headers: { "content-type": "image/png" } });
  });
  vi.stubGlobal("fetch", transport);
  const result = await fetchReferenceImages(["https://project-ref.supabase.co/storage/v1/object/public/site-assets/a.png"]);
  expect(result.warnings).toEqual([]);
  expect(result.images).toEqual([{ data: Buffer.from(bytes).toString("base64"), mediaType: "image/png" }]);
  expect(transport).toHaveBeenCalledTimes(1);
 });
 it("turns an untrusted host, a download failure and a wrong content type into warnings rather than throwing, so a usable reference among them still proceeds", async () => {
  const good = new TextEncoder().encode("ok");
  const transport = vi.fn(async (url: string | URL) => {
   const href = String(url);
   if (href.endsWith("ok.png")) return new Response(good, { status: 200, headers: { "content-type": "image/png" } });
   if (href.endsWith("missing.png")) return new Response("not found", { status: 404 });
   if (href.endsWith("wrong-type.png")) return new Response(good, { status: 200, headers: { "content-type": "text/html" } });
   throw new Error("unexpected url in test");
  });
  vi.stubGlobal("fetch", transport);
  const result = await fetchReferenceImages([
   "https://project-ref.supabase.co/a/ok.png",
   "https://unknown.invalid/a/untrusted.png",
   "https://project-ref.supabase.co/a/missing.png",
   "https://project-ref.supabase.co/a/wrong-type.png",
  ]);
  expect(result.images).toEqual([{ data: Buffer.from(good).toString("base64"), mediaType: "image/png" }]);
  expect(result.warnings).toHaveLength(3);
  expect(result.warnings.some(w => w.includes("untrusted.png") && w.includes("trusted media host"))).toBe(true);
  expect(result.warnings.some(w => w.includes("missing.png") && w.includes("downloaded"))).toBe(true);
  expect(result.warnings.some(w => w.includes("wrong-type.png") && w.includes("JPEG or PNG"))).toBe(true);
 });
 it("turns an empty body and an oversized body into warnings rather than throwing", async () => {
  const transport = vi.fn(async (url: string | URL) => {
   const href = String(url);
   if (href.endsWith("empty.png")) return new Response(new Uint8Array(0), { status: 200, headers: { "content-type": "image/png" } });
   if (href.endsWith("too-big.png")) return new Response(new Uint8Array(1_600_000), { status: 200, headers: { "content-type": "image/jpeg" } });
   throw new Error("unexpected url in test");
  });
  vi.stubGlobal("fetch", transport);
  const result = await fetchReferenceImages([
   "https://project-ref.supabase.co/a/empty.png",
   "https://project-ref.supabase.co/a/too-big.png",
  ]);
  expect(result.images).toEqual([]);
  expect(result.warnings).toHaveLength(2);
  expect(result.warnings.some(w => w.includes("empty.png") && w.includes("empty"))).toBe(true);
  expect(result.warnings.some(w => w.includes("too-big.png") && w.includes("MB"))).toBe(true);
 });
 it("caps reference images at the provider's own limit of 4 and warns about the rest, rather than silently dropping them or erroring", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(new TextEncoder().encode("ok"), { status: 200, headers: { "content-type": "image/jpeg" } })));
  const urls = Array.from({ length: 6 }, (_, i) => `https://project-ref.supabase.co/a/${i}.jpg`);
  const result = await fetchReferenceImages(urls);
  expect(result.images).toHaveLength(4);
  expect(result.warnings).toEqual(["Only the first 4 reference images were used."]);
 });
 it("never throws for a transport failure such as a timeout or a network error", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network down")));
  const result = await fetchReferenceImages(["https://project-ref.supabase.co/a/a.jpg"]);
  expect(result.images).toEqual([]);
  expect(result.warnings).toEqual(["https://project-ref.supabase.co/a/a.jpg: could not be used."]);
 });
});
