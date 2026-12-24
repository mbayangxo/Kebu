import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { pageTransitionCss, type PageTransition } from "@/lib/creative-core";

export const dynamic = "force-dynamic";

const transition: PageTransition = { version: 1, kind: "slide-left", durationMs: 500 };

export function generateMetadata(): Metadata {
  if (process.env.NODE_ENV !== "development" && process.env.VERCEL_ENV !== "preview") return {};
  return { other: { "view-transition": "same-origin" } };
}

export default function PageTransitionQaB() {
  if (process.env.NODE_ENV !== "development" && process.env.VERCEL_ENV !== "preview") notFound();
  return (
    <div style={{ background: "#21331f", color: "#fff", minHeight: "100vh", margin: 0, padding: 24 }}>
      <style dangerouslySetInnerHTML={{ __html: pageTransitionCss(transition) }} />
      <h1 data-testid="page-transition-marker">Page B</h1>
      <a href="/qa/page-transition" data-testid="go-to-a">Back to page A</a>
    </div>
  );
}
