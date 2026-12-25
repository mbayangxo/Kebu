import { CLOUD_STATIC_CSP } from "@/lib/cloud/constants";
import { type NextRequest, NextResponse } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";
import { resolveSubdomainForCustomHost, resolveCustomDomainRedirect } from "@/lib/create/resolve-custom-domain";
import { hostOnly, MAIN_HOSTS, resolveMiddlewareRewrite } from "@/lib/create/middleware-routing";
import { ADMIN_SESSION_COOKIE, verifyAdminSessionToken } from "@/lib/admin/admin-session";

import { effectiveSiteVisibility } from "@/lib/create/site-visibility";
import { hasSiteAccess, loadSiteVisibility } from "@/lib/create/site-visibility-access";
import { contentSecurityPolicy } from "@/lib/security/content-security-policy";

const CAMERA_MIC_PATHS = [/^\/rooms\/[^/]+\/call\/?$/];
const GEOLOCATION_PATHS = [/^\/map\/?$/];

function withSecurityHeaders(response: NextResponse, pathname = ""): NextResponse {
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "SAMEORIGIN");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  const cameraMic = CAMERA_MIC_PATHS.some((re) => re.test(pathname));
  const geolocation = GEOLOCATION_PATHS.some((re) => re.test(pathname));
  response.headers.set(
    "Permissions-Policy",
    `camera=${cameraMic ? "(self)" : "()"}, microphone=${cameraMic ? "(self)" : "()"}, geolocation=${geolocation ? "(self)" : "()"}`,
  );
  response.headers.set("Content-Security-Policy", contentSecurityPolicy(process.env.NODE_ENV, process.env.VERCEL_ENV));
  response.headers.set("Cache-Control", "private, no-cache, no-store, max-age=0, must-revalidate");
  if (process.env.NODE_ENV === "production") {
    response.headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
  }
  return response;
}

/** Seed Data Saver cookie on first visit so SSR + client share Africa-first default. */
function withDataModeCookie(request: NextRequest, response: NextResponse): NextResponse {
  if (!request.cookies.get("kebu_data_mode")?.value) {
    response.cookies.set("kebu_data_mode", "data_saver", {
      path: "/",
      maxAge: 31_536_000,
      sameSite: "lax",
    });
  }
  return response;
}

const CSRF_MUTATION_METHODS = new Set(["POST", "PATCH", "PUT", "DELETE"]);

/** Enforce same-origin on authenticated account/business browser mutations. */
function csrfMutationCheck(request: NextRequest): NextResponse | null {
  const { pathname } = request.nextUrl;
  const protectedMutation = pathname.startsWith("/api/businesses/") || pathname.startsWith("/api/me/");
  if (!protectedMutation) return null;
  if (!CSRF_MUTATION_METHODS.has(request.method.toUpperCase())) return null;

  const origin = request.headers.get("origin");
  if (!origin) return NextResponse.json({ error: "Origin required." }, { status: 403 });

  const hostHeader = request.headers.get("host") ?? "";
  const requestHost = hostHeader.split(":")[0]?.toLowerCase() ?? "";
  let originHost = "";
  try {
    originHost = new URL(origin).hostname.toLowerCase();
  } catch {
    return NextResponse.json({ error: "Forbidden origin." }, { status: 403 });
  }

  if (originHost === requestHost) return null;

  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (appUrl) {
    try {
      if (originHost === new URL(appUrl).hostname.toLowerCase()) return null;
    } catch { /* ignore */ }
  }

  return NextResponse.json({ error: "Forbidden origin." }, { status: 403 });
}

async function siteVisibilityResponse(request: NextRequest, routedPath: string) {
  const api = routedPath.match(/^\/api\/public\/sites\/([^/]+)(?:\/|$)/i);
  const page = routedPath.match(/^\/sites\/([^/]+)(?:\/|$)/i);
  const raw = (api ?? page)?.[1];
  if (!raw || (page && /^\/sites\/order-(thanks|cancel)\/?$/.test(routedPath))) return null;
  let slug: string;
  try { slug = decodeURIComponent(raw).trim().toLowerCase(); } catch { slug = ""; }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return new NextResponse("Not found", { status: 404 });
  try {
    const site = await loadSiteVisibility(slug);
    if (!site) return new NextResponse("Not found", { status: 404 });
    const mode = effectiveSiteVisibility(site);
    if (mode === "public") return null;
    if (mode === "private" && !/\.(?:xml|txt|ico)$|\/opengraph-image(?:\/|$)/i.test(routedPath) &&
        await hasSiteAccess(request, slug, site.site_password_hash)) {
      if (!api || ["GET", "HEAD"].includes(request.method)) return null;
    }
    if (api) return NextResponse.json({ error: "This site is not accepting public requests." }, { status: 403 });
    if (/\.(?:xml|txt|ico)$|\/opengraph-image(?:\/|$)/i.test(routedPath)) {
      return new NextResponse("Not found", { status: 404 });
    }
    const url = request.nextUrl.clone();
    url.pathname = "/site-status";
    url.search = "";
    url.searchParams.set("mode", mode);
    url.searchParams.set("site", slug);
    url.searchParams.set("title", site.title);
    if (site.site_visibility_message) url.searchParams.set("message", site.site_visibility_message);
    if (site.site_launch_at) url.searchParams.set("launch", site.site_launch_at);
    return NextResponse.rewrite(url);
  } catch {
    return new NextResponse("Site temporarily unavailable.", { status: 503 });
  }
}

export async function middleware(request: NextRequest) {
  const csrfReject = csrfMutationCheck(request);
  if (csrfReject) return csrfReject;

  if (/^\/cloud-sites(?:\/|$)/.test(request.nextUrl.pathname)) return new NextResponse("Not found", { status: 404 });
  const hostname = request.headers.get("host") ?? "";
  const host = hostOnly(hostname);
  const proto = request.headers.get("x-forwarded-proto");
  const isProduction = process.env.NODE_ENV === "production";

  if (isProduction && proto === "http" && !hostname.includes("localhost")) {
    const secure = request.nextUrl.clone();
    secure.protocol = "https:";
    return withDataModeCookie(request, withSecurityHeaders(NextResponse.redirect(secure, 308)));
  }

  if (request.nextUrl.pathname === "/templates/maylecor/for-the-mayjor-good.html") {
    return withSecurityHeaders(NextResponse.next());
  }
  // Exact public artwork only. Browser reuse without shared caching of HTML or gated media.
  const artwork = () => {
    const response=withSecurityHeaders(NextResponse.next());
    if(isProduction && (request.method==="GET"||request.method==="HEAD") &&
       !request.nextUrl.pathname.includes("press-photoshoot")){
      response.headers.set("Cache-Control","private, max-age=3600, must-revalidate");
    }
    return response;
  };
  // Public template artwork must resolve before custom-domain page rewrites.
  if ((host === "maylecor.com" || host === "www.maylecor.com") &&
      /^\/templates\/maylecor\/(?:may-figure|logo-stacked|logo-small|logo-circle-seal|hero-collage|city-skyline|portrait|yaw-laa-taan-cover|press-photoshoot)\.(?:png|jpg)$/.test(request.nextUrl.pathname)) {
    return artwork();
  }
  if ((host==="www.k-direction.com"||host==="k-direction.com"||host==="maylecor.com"||host==="www.maylecor.com") &&
    ["/templates/kd-cabin.webp","/templates/day.webp","/templates/maylecor/portrait.jpg","/templates/maylecor/press-photoshoot.png"].includes(request.nextUrl.pathname)) return artwork();
  const isCustomDomainCandidate =
    !MAIN_HOSTS.has(host) &&
    !host.endsWith(".kebu.africa") &&
    !host.endsWith(".vercel.app") &&
    !host.includes("localhost") &&
    !host.endsWith(".alkebulan.com") &&
    !host.endsWith(".alkebulan.co");

  // A custom domain's redirect target (lib/create/resolve-custom-domain.ts) lets a
  // verified custom domain be set to 301 elsewhere instead of serving its project's
  // content — e.g. a rebrand moving traffic from an old domain to a new one. Checked
  // before the subdomain lookup so a redirect always wins; path and query string are
  // preserved via nextUrl.clone().
  if (isCustomDomainCandidate) {
    const redirectTarget = await resolveCustomDomainRedirect(host);
    if (redirectTarget) {
      const target = request.nextUrl.clone();
      target.protocol = "https:";
      target.hostname = redirectTarget;
      target.port = "";
      return withDataModeCookie(request, withSecurityHeaders(NextResponse.redirect(target, 301)));
    }
  }

  const customSlug = isCustomDomainCandidate ? await resolveSubdomainForCustomHost(host) : null;

  const rewrite = resolveMiddlewareRewrite({
    host,
    pathname: request.nextUrl.pathname,
    customDomainSlug: customSlug,
  });

  if (rewrite.kind === "cloud-deployment") {
    // Served from a distinct <slug>.cloud.kebu.africa origin: never falls through to
    // updateSession() below, so an uploaded deployment's page can never see a Kebu
    // auth cookie (there isn't one on this host) or the main app's session.
    // The serving route itself requires x-kebu-cloud-site, set only here, so a
    // direct request to /cloud-sites/... on the MAIN app's own origin (which would
    // defeat the whole point of the isolation) is refused rather than served.
    const url = request.nextUrl.clone();
    url.pathname = rewrite.pathname;
    const reqHeaders = new Headers(request.headers);
    reqHeaders.delete("cookie");
    reqHeaders.delete("authorization");
    reqHeaders.set("x-kebu-cloud-site", "1");
    const response = withSecurityHeaders(NextResponse.rewrite(url, { request: { headers: reqHeaders } }));
    response.headers.set("Content-Security-Policy", CLOUD_STATIC_CSP);
    return response;
  }

  const path = request.nextUrl.pathname;
  const isSiteApi = /^\/api\/(?:public\/)?sites\//i.test(path);
  if (isSiteApi && rewrite.slug && (rewrite.kind === "kebu-subdomain" || rewrite.kind === "custom-domain")) {
    const scope = path.match(/^\/api\/(?:public\/)?sites\/([^/]+)/i)?.[1];
    if (scope !== rewrite.slug) return new NextResponse("Not found", { status: 404 });
  }
  const gated = await siteVisibilityResponse(request, isSiteApi ? path : rewrite.pathname);
  // Site-owned static paths must pass the same gate; app assets need no session refresh.
  if (!gated && rewrite.kind === "none" && !isSiteApi && !path.startsWith("/sites/") &&
      /\.(?:svg|png|jpg|jpeg|gif|webp|json|ico)$/.test(path)) return NextResponse.next();
  if (gated) {
    gated.headers.set("X-Robots-Tag", "noindex, nofollow");
    return withSecurityHeaders(gated);
  }
  if (isSiteApi && rewrite.kind !== "none") {
    return withSecurityHeaders(NextResponse.next());
  }

  if (rewrite.kind === "kebu-subdomain" || rewrite.kind === "custom-domain") {
    const url = request.nextUrl.clone();
    url.pathname = rewrite.pathname;
    const reqHeaders = new Headers(request.headers);
    reqHeaders.set("x-kebu-is-public-site", "1");
    return withDataModeCookie(
      request,
      withSecurityHeaders(NextResponse.rewrite(url, { request: { headers: reqHeaders } })),
    );
  }

  if (rewrite.kind === "legacy-alkebulan-store") {
    const url = request.nextUrl.clone();
    url.pathname = rewrite.pathname;
    return withDataModeCookie(request, withSecurityHeaders(NextResponse.rewrite(url)));
  }

  const { pathname } = request.nextUrl;
  if (pathname.startsWith("/admin") && pathname !== "/admin/login") {
    const cookie = request.cookies.get(ADMIN_SESSION_COOKIE);
    if (!(await verifyAdminSessionToken(cookie?.value))) {
      const url = request.nextUrl.clone();
      url.pathname = "/admin/login";
      url.searchParams.set("next", pathname);
      return withDataModeCookie(request, withSecurityHeaders(NextResponse.redirect(url)));
    }
  }

  return withDataModeCookie(request, withSecurityHeaders(await updateSession(request), pathname));
}

export const config = {
  matcher: [
    // _next/hmr (webpack's dev HMR websocket endpoint) is excluded like _next/static/_next/image:
    // this middleware wrapping the upgrade request as an ordinary NextResponse corrupts the
    // WebSocket handshake (observed directly: `ws://.../_next/hmr` failing with
    // net::ERR_INVALID_HTTP_RESPONSE, every few seconds, until webpack's dev client gives up
    // and force-reloads the page — resetting any in-progress client state). Dev-only; this path
    // does not exist in production, so excluding it changes no production behavior.
    "/((?!_next/static|_next/image|_next/hmr|favicon.ico).*)",
  ],
};
