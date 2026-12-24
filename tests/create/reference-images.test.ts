/**
 * Unit tests for lib/create/reference-images.ts — the owner-uploaded
 * style/design-reference fetcher used by Build-It-For-Me's multimodal
 * generation input (lib/create/ai-generate.ts). Global `fetch` is mocked
 * directly; no real network call is made.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { fetchTrustedReferenceImages, MAX_STYLE_REFERENCES } from "@/lib/create/reference-images";

function imageResponse(opts: { bytes: Uint8Array; contentType?: string; contentLength?: number }) {
  const headers = new Map<string, string>();
  headers.set("content-type", opts.contentType ?? "image/jpeg");
  headers.set("content-length", String(opts.contentLength ?? opts.bytes.byteLength));
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(opts.bytes);
      controller.close();
    },
  });
  return {
    ok: true,
    body: stream,
    headers: { get: (key: string) => headers.get(key.toLowerCase()) ?? null },
  } as unknown as Response;
}

describe("fetchTrustedReferenceImages", () => {
  const originalFetch = globalThis.fetch;
  const originalSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://my-project.supabase.co";
  });
  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalSupabaseUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = originalSupabaseUrl;
  });

  it("fetches a real trusted-host image and base64-encodes it", async () => {
    const bytes = new Uint8Array([1, 2, 3, 4, 5]);
    globalThis.fetch = vi.fn(async () => imageResponse({ bytes })) as never;
    const { images, warnings } = await fetchTrustedReferenceImages([
      "https://my-project.supabase.co/storage/v1/object/public/site-assets/abc.jpg",
    ]);
    expect(warnings).toEqual([]);
    expect(images).toHaveLength(1);
    expect(images[0]!.mediaType).toBe("image/jpeg");
    expect(Buffer.from(images[0]!.data, "base64")).toEqual(Buffer.from(bytes));
  });

  it("also trusts the generic *.supabase.co pattern even when it differs from the configured project", async () => {
    const bytes = new Uint8Array([9, 9]);
    globalThis.fetch = vi.fn(async () => imageResponse({ bytes })) as never;
    const { images, warnings } = await fetchTrustedReferenceImages([
      "https://another-project.supabase.co/storage/v1/object/public/site-assets/x.png".replace("project.supabase.co", "project.supabase.co"),
    ]);
    // image/jpeg default from the mock; media type itself isn't the point of this case
    expect(warnings).toEqual([]);
    expect(images).toHaveLength(1);
  });

  it("skips (with a warning, never a throw) a URL on an untrusted host", async () => {
    globalThis.fetch = vi.fn(async () => { throw new Error("should never be called"); }) as never;
    const { images, warnings } = await fetchTrustedReferenceImages(["https://evil.example.com/x.jpg"]);
    expect(images).toEqual([]);
    expect(warnings).toHaveLength(1);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("skips a relative path — cannot safely allowlist-check it — rather than guessing an origin", async () => {
    globalThis.fetch = vi.fn(async () => { throw new Error("should never be called"); }) as never;
    const { images, warnings } = await fetchTrustedReferenceImages(["/create-photos/abc.jpg"]);
    expect(images).toEqual([]);
    expect(warnings).toHaveLength(1);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("skips a non-image content type", async () => {
    globalThis.fetch = vi.fn(async () => imageResponse({ bytes: new Uint8Array([1]), contentType: "text/html" })) as never;
    const { images, warnings } = await fetchTrustedReferenceImages(["https://my-project.supabase.co/x"]);
    expect(images).toEqual([]);
    expect(warnings).toHaveLength(1);
  });

  it("skips an oversized reference (declared content-length)", async () => {
    globalThis.fetch = vi.fn(async () => imageResponse({ bytes: new Uint8Array([1]), contentLength: 50_000_000 })) as never;
    const { images, warnings } = await fetchTrustedReferenceImages(["https://my-project.supabase.co/x.jpg"]);
    expect(images).toEqual([]);
    expect(warnings).toHaveLength(1);
  });

  it("never fetches more than MAX_STYLE_REFERENCES, even if more are supplied", async () => {
    const calls: string[] = [];
    globalThis.fetch = vi.fn(async (url: string) => { calls.push(url); return imageResponse({ bytes: new Uint8Array([1]) }); }) as never;
    const urls = Array.from({ length: 6 }, (_, i) => `https://my-project.supabase.co/x${i}.jpg`);
    await fetchTrustedReferenceImages(urls);
    expect(calls).toHaveLength(MAX_STYLE_REFERENCES);
  });

  it("a fetch error on one reference does not throw — it becomes a warning", async () => {
    globalThis.fetch = vi.fn(async () => { throw new Error("network down"); }) as never;
    const { images, warnings } = await fetchTrustedReferenceImages(["https://my-project.supabase.co/x.jpg"]);
    expect(images).toEqual([]);
    expect(warnings).toHaveLength(1);
  });
});
