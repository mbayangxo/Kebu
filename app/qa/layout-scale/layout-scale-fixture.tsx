"use client";

import { useMemo, useState } from "react";
import { SiteRenderer } from "@/app/components/create/site-renderer";
import { themeToCssVars } from "@/lib/create/site-aesthetics";
import { themeSchema, type ThemeTokens, type WebsiteDefinition } from "@/lib/create/website-schema";

function definitionFor(theme: ThemeTokens): WebsiteDefinition {
  return {
    schemaVersion: "website-v1",
    title: "Layout scale fixture",
    theme,
    pages: [
      {
        slug: "home",
        title: "Home",
        sections: [
          {
            id: "layout-copy",
            type: "text",
            props: {
              heading: "Layout scale",
              body: "This fixture renders the reusable grid, spacing, and type scale on a real SiteRenderer.",
            },
          },
          {
            id: "layout-features",
            type: "features",
            props: {
              heading: "Services",
              layout: "grid",
              items: [
                { title: "One", body: "First card" },
                { title: "Two", body: "Second card" },
                { title: "Three", body: "Third card" },
              ],
            },
          },
          {
            id: "layout-products",
            type: "products",
            props: {
              heading: "Shop",
              layout: "grid",
              columns: 3,
              items: [
                { name: "Canvas tote", priceLabel: "12 000 F" },
                { name: "Studio print", priceLabel: "8 000 F" },
                { name: "Lookbook", priceLabel: "5 000 F" },
              ],
            },
          },
          {
            id: "layout-gallery",
            type: "gallery",
            props: {
              heading: "Photos",
              layout: "grid",
              columns: 3,
              items: [
                { src: "/templates/spaces/media/work-1.svg", alt: "Gallery one" },
                { src: "/templates/spaces/media/work-2.svg", alt: "Gallery two" },
                { src: "/templates/spaces/media/work-3.svg", alt: "Gallery three" },
              ],
            },
          },
        ],
      },
    ],
  };
}

export function LayoutScaleFixture() {
  const [columns, setColumns] = useState<8 | 12 | 16>(12);
  const [gutter, setGutter] = useState<"tight" | "normal" | "loose">("normal");
  const [ratio, setRatio] = useState<"compact" | "balanced" | "dramatic">("balanced");
  const theme = useMemo(
    () =>
      themeSchema.parse({
        primary: "#0F0D33",
        accent: "#FF5500",
        background: "#FFFBF7",
        text: "#0F0D33",
        fontDisplay: "Fraunces",
        fontBody: "system-ui",
        spacing: "comfortable",
        headingScale: "md",
        bodySize: "md",
        gridColumns: columns,
        gridGutter: gutter,
        typeRatio: ratio,
      }),
    [columns, gutter, ratio],
  );

  return (
    <main data-testid="layout-scale-fixture" className="min-h-screen bg-[#111] p-4 text-white">
      <p className="mb-3 text-xs text-white/70">QA fixture only. No customer data.</p>
      <div className="mb-4 flex flex-wrap gap-2 text-xs">
        {([8, 12, 16] as const).map((value) => (
          <button key={value} type="button" aria-pressed={columns === value} onClick={() => setColumns(value)}>
            {value} columns
          </button>
        ))}
        {(["tight", "normal", "loose"] as const).map((value) => (
          <button key={value} type="button" aria-pressed={gutter === value} onClick={() => setGutter(value)}>
            {value} gutter
          </button>
        ))}
        {(["compact", "balanced", "dramatic"] as const).map((value) => (
          <button key={value} type="button" aria-pressed={ratio === value} onClick={() => setRatio(value)}>
            {value} type
          </button>
        ))}
      </div>
      <div className="overflow-hidden rounded-xl bg-white text-black">
        <SiteRenderer definition={definitionFor(theme)} mode="preview" pageSlug="home" />
        <div className="kebu-site p-4" data-testid="layout-scale-grid-host" style={themeToCssVars(theme)}>
          <div className="kebu-layout-grid" data-testid="layout-scale-grid">
            <div className="kebu-span-6 kebu-stack" data-testid="layout-scale-span-a">
              <p className="kebu-type-display">Display</p>
              <h1>Heading one</h1>
              <h2>Heading two</h2>
              <p className="kebu-type-caption">Caption</p>
            </div>
            <div className="kebu-span-6" data-testid="layout-scale-span-b">
              Second column
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
