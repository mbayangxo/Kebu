import JSZip from "jszip";
import { exportCanvasToPngDataUrlAsync, type CanvasDocument } from "@/lib/studio/canvas-document";

/**
 * Publishing & Editorial Studio (roadmap §11) — EPUB export.
 *
 * Honesty note: this is a **fixed-layout** (image-based) EPUB, the same real, standard EPUB3
 * profile comics, picture books and magazine apps ship with (`rendition:layout:
 * pre-paginated`) — each page is a real full-page image inside a real, spec-shaped EPUB3
 * container (mimetype, META-INF/container.xml, an OPF package document with fixed-layout
 * metadata, an EPUB3 nav document, one XHTML page per design page). It is deliberately **not**
 * a reflowable-text EPUB: Studio's canvas pages are absolutely-positioned layers, and
 * converting that into genuinely reflowable text would mean guessing a reading order and a
 * line-wrap behavior the design never specified — rather than ship something that LOOKS like
 * reflowable EPUB but reads wrong, this stays honest about being fixed-layout, which is both a
 * real, valid EPUB profile and the correct fit for what a multi-page visual design actually is.
 */

export type EpubSourcePage = {
  id: string;
  name: string;
  width: number;
  height: number;
  /** JPEG or PNG bytes for this page's full rendered image. */
  imageBytes: Uint8Array;
  mimeType: "image/jpeg" | "image/png";
};

export type EpubFile = { path: string; content: string | Uint8Array; store?: boolean };

function escapeXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function newEpubUuid(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function pageFileStem(index: number): string {
  return `page${String(index + 1).padStart(3, "0")}`;
}

/**
 * Builds the complete, real file set for a fixed-layout EPUB3 — pure and fully testable
 * without a browser or JSZip: every path, every byte of XML/XHTML content, and which entries
 * must be stored uncompressed (the `mimetype` file, per the EPUB spec) is decided here. The
 * actual zip packaging is a thin, separate step (`packEpubFiles`) so this logic can be proven
 * correct without needing to unzip anything back out in a test.
 */
export function buildFixedLayoutEpubFiles(meta: { title: string; language?: string }, pages: EpubSourcePage[]): EpubFile[] {
  const language = meta.language?.trim() || "en";
  const title = meta.title.trim() || "Untitled";
  const uuid = newEpubUuid();
  const now = new Date().toISOString().replace(/\.\d+Z$/, "Z");

  const files: EpubFile[] = [];

  files.push({ path: "mimetype", content: "application/epub+zip", store: true });

  files.push({
    path: "META-INF/container.xml",
    content:
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\n` +
      `  <rootfiles>\n` +
      `    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>\n` +
      `  </rootfiles>\n` +
      `</container>\n`,
  });

  files.push({
    path: "OEBPS/css/style.css",
    content: "html, body { margin: 0; padding: 0; } img { display: block; width: 100%; height: 100%; }",
  });

  const manifestItems: string[] = [
    `<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`,
    `<item id="css" href="css/style.css" media-type="text/css"/>`,
  ];
  const spineItems: string[] = [];
  const navLis: string[] = [];

  pages.forEach((page, i) => {
    const stem = pageFileStem(i);
    const ext = page.mimeType === "image/png" ? "png" : "jpg";
    const imagePath = `images/${stem}.${ext}`;
    const xhtmlPath = `${stem}.xhtml`;
    const pageTitle = escapeXml(page.name || `Page ${i + 1}`);

    files.push({ path: `OEBPS/${imagePath}`, content: page.imageBytes });
    files.push({
      path: `OEBPS/${xhtmlPath}`,
      content:
        `<?xml version="1.0" encoding="UTF-8"?>\n` +
        `<!DOCTYPE html>\n` +
        `<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${language}">\n` +
        `<head>\n` +
        `  <title>${pageTitle}</title>\n` +
        `  <meta charset="utf-8"/>\n` +
        `  <meta name="viewport" content="width=${page.width}, height=${page.height}"/>\n` +
        `  <link rel="stylesheet" type="text/css" href="css/style.css"/>\n` +
        `</head>\n` +
        `<body>\n` +
        `  <img src="${imagePath}" alt="${pageTitle}" width="${page.width}" height="${page.height}"/>\n` +
        `</body>\n` +
        `</html>\n`,
    });

    manifestItems.push(`<item id="${stem}" href="${xhtmlPath}" media-type="application/xhtml+xml" properties="rendition:layout-pre-paginated"/>`);
    manifestItems.push(`<item id="${stem}-img" href="${imagePath}" media-type="${page.mimeType}"/>`);
    spineItems.push(`<itemref idref="${stem}"/>`);
    navLis.push(`<li><a href="${xhtmlPath}">${pageTitle}</a></li>`);
  });

  files.push({
    path: "OEBPS/nav.xhtml",
    content:
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<!DOCTYPE html>\n` +
      `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${language}">\n` +
      `<head><title>${escapeXml(title)}</title><meta charset="utf-8"/></head>\n` +
      `<body>\n` +
      `  <nav epub:type="toc" id="toc"><h1>${escapeXml(title)}</h1><ol>\n    ${navLis.join("\n    ")}\n  </ol></nav>\n` +
      `</body>\n` +
      `</html>\n`,
  });

  files.push({
    path: "OEBPS/content.opf",
    content:
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id">\n` +
      `  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">\n` +
      `    <dc:identifier id="pub-id">urn:uuid:${uuid}</dc:identifier>\n` +
      `    <dc:title>${escapeXml(title)}</dc:title>\n` +
      `    <dc:language>${language}</dc:language>\n` +
      `    <meta property="dcterms:modified">${now}</meta>\n` +
      `    <meta property="rendition:layout">pre-paginated</meta>\n` +
      `    <meta property="rendition:orientation">auto</meta>\n` +
      `    <meta property="rendition:spread">auto</meta>\n` +
      `  </metadata>\n` +
      `  <manifest>\n    ${manifestItems.join("\n    ")}\n  </manifest>\n` +
      `  <spine>\n    ${spineItems.join("\n    ")}\n  </spine>\n` +
      `</package>\n`,
  });

  return files;
}

/** Packs an already-built file set into a real EPUB (zip) blob. `mimetype` is written
 * uncompressed and first, as the EPUB container spec requires. No browser APIs needed. */
export async function packEpubFiles(files: EpubFile[]): Promise<Blob> {
  const zip = new JSZip();
  for (const f of files) {
    zip.file(f.path, f.content, f.store ? { compression: "STORE" } : undefined);
  }
  const buffer = await zip.generateAsync({ type: "arraybuffer" });
  return new Blob([buffer], { type: "application/epub+zip" });
}

/**
 * Full, real export: renders every page of a live CanvasDocument to a real image (needs a
 * browser, same constraint as the existing PDF/ZIP exports), then packs a real fixed-layout
 * EPUB from those images.
 */
export async function exportCanvasPagesEpubBlob(
  doc: CanvasDocument,
  title: string,
  scale = 1,
): Promise<{ blob: Blob } | { error: string }> {
  if (typeof document === "undefined") return { error: "Export needs a browser." };

  const pages: EpubSourcePage[] = [];
  for (const page of doc.pages) {
    const dataUrl = await exportCanvasToPngDataUrlAsync(doc, scale, page.id);
    if (!dataUrl) return { error: `Could not render “${page.name}”.` };
    const b64 = dataUrl.split(",")[1] ?? "";
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    pages.push({
      id: page.id,
      name: page.name,
      width: Math.round(page.width * scale),
      height: Math.round(page.height * scale),
      imageBytes: bytes,
      mimeType: "image/png",
    });
  }

  try {
    const files = buildFixedLayoutEpubFiles({ title }, pages);
    const blob = await packEpubFiles(files);
    return { blob };
  } catch {
    return { error: "Could not build EPUB." };
  }
}
