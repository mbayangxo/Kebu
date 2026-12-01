import type { Metadata, Viewport } from "next";

type Params = { params: Promise<{ businessId: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { businessId } = await params;
  return {
    title: "Kebu POS",
    description: "Ring up in-person sales — they land straight in your Kebu Shop dashboard.",
    manifest: `/pos/${businessId}/manifest.webmanifest`,
    appleWebApp: {
      capable: true,
      title: "Kebu POS",
      statusBarStyle: "black-translucent",
    },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#0F172A",
};

export default function PosLayout({ children }: { children: React.ReactNode }) {
  return children;
}
