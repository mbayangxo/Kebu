import { NextResponse } from "next/server";

type Params = { params: Promise<{ businessId: string }> };

/**
 * Per-business installable manifest for the register. A dynamic Route
 * Handler rather than Next's root-level `app/manifest.ts` (which already
 * serves the main Kebu app's own manifest at scope "/") — this lets each
 * business's register install as its own distinct "Kebu POS" home-screen
 * app, scoped to /pos/{businessId}/, without touching the root manifest.
 */
export async function GET(_req: Request, { params }: Params) {
  const { businessId } = await params;
  const startUrl = `/pos/${businessId}`;
  return NextResponse.json(
    {
      name: "Kebu POS",
      short_name: "Kebu POS",
      description: "Ring up in-person sales — they land straight in your Kebu Shop dashboard.",
      start_url: startUrl,
      scope: `/pos/${businessId}/`,
      display: "standalone",
      orientation: "any",
      background_color: "#FFFBF7",
      theme_color: "#0F172A",
      categories: ["business", "shopping"],
      icons: [
        { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
        { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      ],
    },
    { headers: { "Content-Type": "application/manifest+json" } },
  );
}
