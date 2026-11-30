import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { SiteImage } from "@/app/components/create/site-image";
import { nextImageUrl, rewriteCssImageUrls } from "@/lib/create/image-transforms";
import { SiteRenderer } from "@/app/components/create/site-renderer";
import { TEMPLATE_SEEDS } from "@/lib/create/templates-seed";
import { KdirectionHomeLayout, type KdirectionHomeProps } from "@/app/components/create/kdirection-layout";
import { defaultKdirectionHomeProps } from "@/lib/create/kdirection-defaults";
import { KDIRECTION_PORTRAIT } from "@/lib/create/kdirection-local-assets";

/**
 * Regression coverage for the image-optimization-pipeline fix.
 *
 * Root cause: Builder-generated sites requested full-resolution source files
 * (e.g. an 819x1024, 132KB portrait.jpg) for small display slots (e.g. a
 * 150x199 collage tile) and shrank them down purely with CSS, because
 * `lib/create/image-transforms.ts` existed but nothing imported it, and
 * `next/image` had zero usage anywhere under `app/components/create`.
 *
 * These tests assert the real fix — `next/image`'s built-in optimizer is
 * actually wired up and producing `/_next/image?...&w=...` URLs for real
 * page content — not just that the code changed.
 */

const CREATE_DIR = join(process.cwd(), "app", "components", "create");

/**
 * Files that are allowed to keep a plain `<img>` element, each for a
 * specific, reviewed reason. Any `<img` found OUTSIDE this list fails the
 * test below — a new template layout must use `SiteImage`/`next/image`
 * (or be added here with a reason, after review).
 */
const ALLOWED_PLAIN_IMG: Record<string, string> = {
  "site-renderer.tsx":
    "one case only (product list layout) deliberately keeps the photo's natural height (`sm:h-auto`) — there is no fixed box `fill` could size against.",
  "kcd/primitive-subtree.tsx":
    "unboxed native image nodes have no mandatory frame — \"the saved element owns its own natural aspect ratio\" by design; boxed image nodes already use SiteImage/fill.",
  "legally-blonde-edit-canvas.tsx":
    "the pixel-percentage pan/zoom/crop canvas reads this <img>'s decoded intrinsic size directly and positions a second copy with inline transforms — incompatible with next/image's `fill` box model. Bytes are still capped via supabaseImgUrl() real resizing for Supabase-hosted photos.",
  "creative-world.tsx":
    "portfolio media intentionally keeps its authored/natural dimensions in a masonry-style wall (no fixed crop box) — see the file's own eslint-disable comment. Bytes are still capped via supabaseImgUrl() real resizing for Supabase-hosted photos.",
  "site-image.tsx":
    "the shared SiteImage wrapper itself — only mentions <img> in a comment.",
  "site-image-upload.tsx": "Builder editor-only upload control; never rendered on a published site.",
  "site-media-upload.tsx": "Builder editor-only upload control; never rendered on a published site.",
  "site-assets-panel.tsx": "Builder editor-only asset library grid; never rendered on a published site.",
  "site-products-panel.tsx": "Builder editor-only product-row thumbnail; never rendered on a published site.",
};

function listTsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) out.push(...listTsxFiles(full));
    else if (entry.endsWith(".tsx")) out.push(full);
  }
  return out;
}

describe("Builder site images are real next/image, not full-resolution <img>", () => {
  it("has no plain <img> element in app/components/create outside the reviewed allowlist", () => {
    const offenders: string[] = [];
    for (const file of listTsxFiles(CREATE_DIR)) {
      const rel = file.slice(CREATE_DIR.length + 1);
      const source = readFileSync(file, "utf8");
      if (!/<img[\s/>]/.test(source)) continue;
      if (Object.prototype.hasOwnProperty.call(ALLOWED_PLAIN_IMG, rel)) continue;
      offenders.push(rel);
    }
    expect(offenders).toEqual([]);
  });

  it("every allowlisted file still has a documented reason (catches stale/renamed entries)", () => {
    for (const rel of Object.keys(ALLOWED_PLAIN_IMG)) {
      const full = join(CREATE_DIR, rel);
      expect(() => statSync(full)).not.toThrow();
      const source = readFileSync(full, "utf8");
      expect(/<img[\s/>]/.test(source)).toBe(true);
    }
  });

  it("SiteImage renders through next/image's real optimizer (fill mode)", () => {
    const html = renderToStaticMarkup(
      createElement(SiteImage, { src: KDIRECTION_PORTRAIT, alt: "", fill: true, sizes: "100vw" }),
    );
    expect(html).toContain("/_next/image?url=");
    expect(html).toContain("w=");
    // The raw asset path must only ever appear url-encoded inside the optimizer
    // query string — never as a literal, unoptimized `src="/templates/...`.
    expect(html).not.toContain(`src="${KDIRECTION_PORTRAIT}"`);
  });

  it("SiteImage falls back to fallbackSrc only on a real load error, not up front", () => {
    const html = renderToStaticMarkup(
      createElement(SiteImage, {
        src: "/templates/kdirection/missing.jpg",
        fallbackSrc: KDIRECTION_PORTRAIT,
        alt: "",
        width: 100,
        height: 100,
      }),
    );
    // Server-rendered markup reflects the primary src; recovery is client-side (onError).
    expect(html).toContain("missing.jpg");
  });

  it("the K-Direction home collage — the exact measured bug (819x1024 portrait.jpg in a ~150x199 slot) — requests a real next/image-optimized URL, not the full-resolution file", () => {
    const props = defaultKdirectionHomeProps();
    expect(props.collagePhotos.length).toBeGreaterThanOrEqual(4);
    expect(props.collagePhotos.every((p) => p.src === KDIRECTION_PORTRAIT)).toBe(true);

    const html = renderToStaticMarkup(
      createElement(KdirectionHomeLayout, {
        props: props as unknown as KdirectionHomeProps,
      }),
    );

    // Every collage tile must go through the real optimizer...
    const optimizedCount = (html.match(/\/_next\/image\?url=/g) ?? []).length;
    expect(optimizedCount).toBeGreaterThanOrEqual(props.collagePhotos.length);
    // ...and the raw 132KB full-resolution file must never be requested directly.
    expect(html).not.toContain(`src="${KDIRECTION_PORTRAIT}"`);
  });

  it("nextImageUrl snaps to a Next-configured width and leaves data:/already-optimized src alone", () => {
    expect(nextImageUrl("/templates/kdirection/portrait.jpg", 150)).toBe(
      "/_next/image?url=%2Ftemplates%2Fkdirection%2Fportrait.jpg&w=256&q=75",
    );
    // Snaps UP to the next real configured width, never an arbitrary pixel value
    // the optimizer would 400 on.
    expect(nextImageUrl("/x.jpg", 1).includes("w=32")).toBe(true);
    expect(nextImageUrl("data:image/png;base64,AA==", 200)).toBe("data:image/png;base64,AA==");
    const already = "/_next/image?url=%2Fx.jpg&w=640&q=75";
    expect(nextImageUrl(already, 200)).toBe(already);
  });

  it("rewriteCssImageUrls resizes a raw CSS background instead of leaving the full-resolution original", () => {
    const css = `.kebu-site { background-image: url('/templates/maylecor/paper-texture-bg.png') !important; background-size: 900px !important; }`;
    const rewritten = rewriteCssImageUrls(css, 1080);
    expect(rewritten).toContain("/_next/image?url=%2Ftemplates%2Fmaylecor%2Fpaper-texture-bg.png");
    expect(rewritten).not.toContain("url('/templates/maylecor/paper-texture-bg.png')");
    expect(rewritten).toContain("background-size: 900px !important");
    // External hosts not configured in images.remotePatterns are left untouched
    // (the optimizer would 400 on them) — same for CSS that has no image url at all.
    expect(rewriteCssImageUrls("a { color: red; }", 1080)).toBe("a { color: red; }");
    expect(rewriteCssImageUrls("a { background: url(https://evil.example/x.png); }", 1080)).toContain(
      "url(https://evil.example/x.png)",
    );
  });

  it("the May Lecor home's site-wide paper-texture background (theme.customCss) renders through the real optimizer, not the 1.7MB original", () => {
    const seed = TEMPLATE_SEEDS.find((t) => t.slug === "musician-maylecor-ksendr");
    expect(seed).toBeTruthy();
    const html = renderToStaticMarkup(
      createElement(SiteRenderer, { definition: seed!.definition, mode: "preview", pageSlug: "home" }),
    );
    expect(html).toContain("/_next/image?url=%2Ftemplates%2Fmaylecor%2Fpaper-texture-bg.png");
    expect(html).not.toContain("url('/templates/maylecor/paper-texture-bg.png')");
    expect(html).not.toContain('url("/templates/maylecor/paper-texture-bg.png")');
  });
});
