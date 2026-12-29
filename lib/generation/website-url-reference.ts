import "server-only";
import { existsSync } from "node:fs";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { Browser } from "playwright";
import { assertSafePublicUrl, isPrivateIp } from "@/lib/browser/url-safety";
import type { ReviewImage } from "./provider";

/**
 * Website-URL-as-reference: §3 of
 * docs/product/KEBU-UNIVERSAL-BUILDER-AND-SCREENSHOT-TO-WEBSITE.md names
 * "website URLs" as a Visual Reference Intelligence input, and §7's audit
 * note is explicit that this is materially different from
 * lib/generation/reference-images.ts's job (fetching a customer's own
 * already-uploaded file from Kebu's own trusted storage) — this instead
 * fetches and visually renders someone else's live, third-party page, which
 * is a real, different trust boundary and a real SSRF surface, not just a
 * bigger version of the same fetch.
 *
 * Security model, stated plainly (two independent layers, neither
 * optional):
 *
 * 1. The top-level URL is checked with the exact same
 *    `assertSafePublicUrl` app/api/browser/reader/route.ts already uses for
 *    Kebu Browser's own "fetch a page" feature — https(s) only, no
 *    credentials in the URL, and a real DNS resolution confirming the host
 *    does not resolve to a private/loopback/link-local/multicast address.
 *    Reused, not duplicated.
 *
 * 2. Because a real browser does its own independent DNS resolution and
 *    can be redirected, or made to load subresources (images, scripts,
 *    XHR/fetch), at *any* point during rendering — including after the
 *    initial check passed (DNS rebinding) — every single network request
 *    the loaded page itself makes is independently re-validated the same
 *    way, in the browser context's own request router, before Playwright's
 *    network stack is ever allowed to open that connection. The one-time
 *    top-level check is necessary but not sufficient; the per-request
 *    router is the real defense.
 *
 * Honest limitation, stated rather than silently ignored: Playwright's
 * `context.route` does not intercept WebSocket connections in the
 * installed version here. A page that opens a WebSocket to a private
 * address would not be caught by this router. No capability in this
 * codebase currently needs outbound WebSocket support for a reference
 * render, so this is scoped-but-real, not a believed-complete claim.
 */

const RENDER_TIMEOUT_MS = 20_000;
const MAX_IMAGE_BYTES = 1_500_000; // matches reference-images.ts's own per-image cap exactly
const MAX_PAGE_HEIGHT_PX = 16_000; // matches lib/generation/browser.ts's own render-budget threshold
const VIEWPORTS = [
  { width: 1280, height: 900 }, // desktop — spec §2.1's "desktop and mobile reference images"
  { width: 390, height: 844 }, // mobile
] as const;

/**
 * Resolves a real local Chromium executable for THIS capability. Reuses the
 * same two env var names lib/generation/browser.ts's `browserConfiguration`
 * already reads (`CREATIVE_CHROMIUM_EXECUTABLE_PATH` /
 * `KEBU_CHROMIUM_EXECUTABLE_PATH`) for one consistent configuration
 * surface, without changing that existing, separately-gated function (it
 * also requires `CREATIVE_GENERATION_APP_URL`/`CREATIVE_PREVIEW_SECRET`,
 * which are about the app's OWN candidate-preview origin — irrelevant
 * here, where the target is always a third-party URL).
 *
 * Deliberately narrower than `browserConfiguration`: this does not yet add
 * the Vercel/@sparticuz/chromium lazy-load branch, since no sandbox this
 * session can exercise that path and no production deployment is
 * authorized. Add it the same way `browserConfiguration` already does, once
 * this capability is actually exercised in that environment.
 */
function resolveChromiumExecutable(): string | null {
  const executable = process.env.CREATIVE_CHROMIUM_EXECUTABLE_PATH ?? process.env.KEBU_CHROMIUM_EXECUTABLE_PATH;
  return executable && existsSync(executable) ? executable : null;
}

async function hostIsSafe(hostname: string): Promise<boolean> {
  if (isIP(hostname)) return !isPrivateIp(hostname);
  try {
    const records = await lookup(hostname, { all: true, verbatim: true });
    return records.length > 0 && records.every((entry) => !isPrivateIp(entry.address));
  } catch {
    return false; // DNS failure -> fail closed, never let the browser try to connect to an unresolved host.
  }
}

export type WebsiteReferenceResult = { images: ReviewImage[]; warnings: string[] };

/** True exactly when this capability's one required piece of local configuration is present. Lets a caller give a specific, honest "not configured" message rather than a generic failure. */
export function websiteReferenceRenderingConfigured(): boolean {
  return resolveChromiumExecutable() !== null;
}

/**
 * Renders a real, live, third-party website URL into one or two JPEG
 * screenshots (desktop + mobile, when the render budget allows both),
 * shaped as `ReviewImage[]` so it feeds directly into the exact same
 * `PipelineData.referenceImages` field §28's own screenshot-upload path
 * already built — never a second reference-image pipeline. Every failure
 * mode becomes a warning, never a thrown error, mirroring
 * `fetchReferenceImages`'s own convention, so a usable subset (or a clear
 * reason there wasn't one) is always returned.
 */
export async function renderWebsiteUrlReference(rawUrl: string): Promise<WebsiteReferenceResult> {
  let target: URL;
  try {
    target = await assertSafePublicUrl(rawUrl);
  } catch {
    return { images: [], warnings: [`${rawUrl}: not a safe, public website address.`] };
  }

  const executablePath = resolveChromiumExecutable();
  if (!executablePath) return { images: [], warnings: ["Website reference rendering is not configured here."] };

  const { chromium } = await import("playwright");
  const images: ReviewImage[] = [];
  const warnings: string[] = [];
  let browser: Browser | undefined;
  const deadline = Date.now() + RENDER_TIMEOUT_MS;
  const timer = setTimeout(() => { void browser?.close(); }, RENDER_TIMEOUT_MS);
  try {
    browser = await chromium.launch({ executablePath, args: ["--no-sandbox", "--disable-dev-shm-usage"], headless: true });
    const context = await browser.newContext({ serviceWorkers: "block", acceptDownloads: false });
    context.setDefaultTimeout(Math.max(1000, deadline - Date.now()));
    // The real defense: every request the loaded page itself makes is
    // independently re-validated before Playwright is allowed to open it.
    await context.route("**/*", async (route) => {
      let url: URL;
      try { url = new URL(route.request().url()); } catch { return route.abort("blockedbyclient"); }
      if ((url.protocol !== "https:" && url.protocol !== "http:") || route.request().method() !== "GET") return route.abort("blockedbyclient");
      return (await hostIsSafe(url.hostname)) ? route.continue() : route.abort("blockedbyclient");
    });
    const page = await context.newPage();
    page.on("dialog", (dialog) => void dialog.dismiss());
    for (const viewport of VIEWPORTS) {
      if (Date.now() >= deadline) { warnings.push("The reference render time budget was reached."); break; }
      await page.setViewportSize(viewport);
      try {
        await page.goto(target.href, { waitUntil: "domcontentloaded", timeout: Math.max(1000, deadline - Date.now()) });
      } catch {
        warnings.push(`${rawUrl}: could not be loaded.`);
        break; // The first viewport failing to load means the target is unreachable; later viewports would fail identically.
      }
      await page.waitForTimeout(500); // Let late layout/images settle, without "networkidle"'s own footgun on slow third-party analytics/trackers.
      const fullPage = await page.evaluate(() => document.documentElement.scrollHeight).then((height) => height <= MAX_PAGE_HEIGHT_PX).catch(() => false);
      let shot = await page.screenshot({ type: "jpeg", quality: 70, fullPage });
      if (shot.byteLength > MAX_IMAGE_BYTES) shot = await page.screenshot({ type: "jpeg", quality: 35, fullPage });
      if (shot.byteLength > MAX_IMAGE_BYTES) shot = await page.screenshot({ type: "jpeg", quality: 35, fullPage: false });
      if (shot.byteLength > MAX_IMAGE_BYTES) { warnings.push(`${rawUrl}: the ${viewport.width}px view was too large to use.`); continue; }
      images.push({ data: shot.toString("base64"), mediaType: "image/jpeg" });
    }
  } catch {
    warnings.push(`${rawUrl}: could not be rendered.`);
  } finally {
    clearTimeout(timer);
    await browser?.close();
  }
  if (!images.length && !warnings.length) warnings.push(`${rawUrl}: could not be used.`);
  return { images, warnings };
}
