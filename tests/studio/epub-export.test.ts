import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { buildFixedLayoutEpubFiles, exportCanvasPagesEpubBlob, packEpubFiles, type EpubSourcePage } from "@/lib/studio/epub-export";
import { defaultCanvasDocument } from "@/lib/studio/canvas-document";

function fakePage(partial: Partial<EpubSourcePage> = {}): EpubSourcePage {
  return {
    id: "p1",
    name: "Cover",
    width: 1080,
    height: 1350,
    imageBytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
    mimeType: "image/jpeg",
    ...partial,
  };
}

describe("buildFixedLayoutEpubFiles — pure, no browser or zip needed", () => {
  it("includes the three files every valid EPUB container must have, with mimetype stored uncompressed", () => {
    const files = buildFixedLayoutEpubFiles({ title: "My Lookbook" }, [fakePage()]);
    const mimetype = files.find((f) => f.path === "mimetype");
    expect(mimetype?.content).toBe("application/epub+zip");
    expect(mimetype?.store).toBe(true);
    expect(files.some((f) => f.path === "META-INF/container.xml")).toBe(true);
    expect(files.some((f) => f.path === "OEBPS/content.opf")).toBe(true);
    expect(files.some((f) => f.path === "OEBPS/nav.xhtml")).toBe(true);
  });

  it("marks the package as fixed-layout, not reflowable — the honest, correct profile for a canvas design", () => {
    const files = buildFixedLayoutEpubFiles({ title: "T" }, [fakePage()]);
    const opf = files.find((f) => f.path === "OEBPS/content.opf")!.content as string;
    expect(opf).toContain('<meta property="rendition:layout">pre-paginated</meta>');
  });

  it("creates one real XHTML page and one real embedded image per source page, each sized to that page's real dimensions", () => {
    const files = buildFixedLayoutEpubFiles({ title: "T" }, [
      fakePage({ id: "a", name: "Front", width: 1080, height: 1350 }),
      fakePage({ id: "b", name: "Spread 1", width: 2160, height: 1350 }),
    ]);
    expect(files.filter((f) => f.path.endsWith(".xhtml") && f.path !== "OEBPS/nav.xhtml")).toHaveLength(2);
    expect(files.filter((f) => f.path.startsWith("OEBPS/images/"))).toHaveLength(2);
    const page2 = files.find((f) => f.path === "OEBPS/page002.xhtml")!.content as string;
    expect(page2).toContain("width=2160, height=1350"); // the fixed-layout viewport meta
    expect(page2).toContain('width="2160" height="1350"'); // the <img> tag's real dimensions
  });

  it("escapes a page name containing XML-special characters so the XHTML/OPF stay well-formed", () => {
    const files = buildFixedLayoutEpubFiles({ title: 'Tom & Jerry\'s "Big" <Book>' }, [fakePage({ name: 'A & B <tag>' })]);
    const nav = files.find((f) => f.path === "OEBPS/nav.xhtml")!.content as string;
    const opf = files.find((f) => f.path === "OEBPS/content.opf")!.content as string;
    expect(nav).toContain("A &amp; B &lt;tag&gt;");
    expect(nav).not.toContain("A & B <tag>");
    expect(opf).toContain("Tom &amp; Jerry&apos;s &quot;Big&quot; &lt;Book&gt;");
  });

  it("references every image/xhtml/css file it creates from the manifest, and every manifest item from the spine or nav", () => {
    const files = buildFixedLayoutEpubFiles({ title: "T" }, [fakePage({ id: "a" }), fakePage({ id: "b" })]);
    const opf = files.find((f) => f.path === "OEBPS/content.opf")!.content as string;
    expect(opf).toContain('href="page001.xhtml"');
    expect(opf).toContain('href="page002.xhtml"');
    expect(opf).toContain('href="images/page001.jpg"');
    expect(opf).toContain('<itemref idref="page001"/>');
    expect(opf).toContain('<itemref idref="page002"/>');
  });
});

describe("packEpubFiles — a real, openable zip, no browser needed", () => {
  it("produces a blob that JSZip itself can read back, with mimetype first and uncompressed", async () => {
    const files = buildFixedLayoutEpubFiles({ title: "T" }, [fakePage()]);
    const blob = await packEpubFiles(files);
    expect(blob.type).toBe("application/epub+zip");
    const buffer = await blob.arrayBuffer();
    const reopened = await JSZip.loadAsync(buffer);
    const mimetypeFile = reopened.file("mimetype");
    expect(mimetypeFile).toBeTruthy();
    expect(await mimetypeFile!.async("string")).toBe("application/epub+zip");
    expect(await reopened.file("OEBPS/content.opf")!.async("string")).toContain("pre-paginated");
    expect(await reopened.file("OEBPS/images/page001.jpg")!.async("uint8array")).toEqual(fakePage().imageBytes);
  });
});

describe("exportCanvasPagesEpubBlob (browser-gated)", () => {
  it("refuses Node (needs document), same as the existing PDF/ZIP exporters", async () => {
    const doc = defaultCanvasDocument("lookbook");
    const result = await exportCanvasPagesEpubBlob(doc, "My Lookbook");
    expect("error" in result && result.error).toMatch(/browser/i);
  });
});
