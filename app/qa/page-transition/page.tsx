import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { pageTransitionCss, type PageTransition } from "@/lib/creative-core";

export const dynamic = "force-dynamic";

/** Real cross-document View Transition QA fixture: two dev-only routes (this one and
 * /qa/page-transition/b) linked by a plain `<a href>` — a genuine full-page navigation, the same
 * kind every published Kebu site page uses. Proves the actual mechanism
 * (lib/creative-core/page-transition.ts's CSS + the opt-in meta tag) really triggers the
 * browser's own cross-document view transition, not a simulation. */
const transition: PageTransition = { version: 1, kind: "slide-left", durationMs: 500 };

export function generateMetadata(): Metadata {
  if (process.env.NODE_ENV !== "development" && process.env.VERCEL_ENV !== "preview") return {};
  return { other: { "view-transition": "same-origin" } };
}

export default function PageTransitionQaA() {
  if (process.env.NODE_ENV !== "development" && process.env.VERCEL_ENV !== "preview") notFound();
  return (
    <div style={{ background: "#0b1626", color: "#fff", minHeight: "100vh", margin: 0, padding: 24 }}>
      <style dangerouslySetInnerHTML={{ __html: pageTransitionCss(transition) }} />
      <h1 data-testid="page-transition-marker">Page A</h1>
      <a href="/qa/page-transition/b" data-testid="go-to-b">Go to page B</a>
    </div>
  );
}
