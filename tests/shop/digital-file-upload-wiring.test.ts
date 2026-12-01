/**
 * Regression test for a real gap found during the Dec 1, 2026 security sweep:
 * app/components/create/product-digital-file-upload.tsx (ProductDigitalFileUpload) is a
 * complete, working component calling a real route
 * (app/api/projects/[id]/products/[productId]/digital-file/route.ts), but it was never
 * mounted anywhere in app/components/create/site-products-panel.tsx — merchants had no UI
 * to mark a product digital or upload its file, even though the whole backend (route,
 * storage bucket convention, download link, consume_digital_download RPC) was real and
 * working underneath it.
 *
 * Fixed by mounting ProductDigitalFileUpload into the product-editing form (next to the
 * existing ProductVariantsEditor, which only renders once a product is being edited — a
 * digital file is uploaded per existing productId), and by extending
 * lib/create/project-products.ts's PRODUCT_SELECT to read back is_digital/digital_file_name
 * so the editor can show current state.
 *
 * This test guards both ends:
 * 1. Source-inspection: site-products-panel.tsx actually imports and renders
 *    ProductDigitalFileUpload when a product is being edited (can't silently regress back
 *    to unreachable).
 * 2. A real render (react-dom/server, no reimplementation) of ProductDigitalFileUpload
 *    proves the actual controls appear: the empty-state drop zone when no file is set yet,
 *    and the "active" file state once one is.
 */
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProductDigitalFileUpload } from "@/app/components/create/product-digital-file-upload";

describe("Digital file upload — reachable from the Shop products panel", () => {
  it("site-products-panel.tsx imports and mounts ProductDigitalFileUpload while editing a product", () => {
    const source = readFileSync("app/components/create/site-products-panel.tsx", "utf8");

    expect(source).toMatch(
      /import\s*\{\s*ProductDigitalFileUpload\s*\}\s*from\s*"@\/app\/components\/create\/product-digital-file-upload"/,
    );
    // Mounted inside the `editingId ? ... : null` block (a digital file is uploaded per
    // existing product, the same gating ProductVariantsEditor already uses).
    expect(source).toMatch(/editingId\s*\?\s*\(\s*<ProductDigitalFileUpload\b/);
    expect(source).toMatch(/productId=\{editingId\}/);
  });

  it("renders the empty-state drop zone for a product with no digital file yet", () => {
    const html = renderToStaticMarkup(
      createElement(ProductDigitalFileUpload, {
        projectId: "project-1",
        productId: "product-1",
        currentIsDigital: false,
        currentFileName: null,
      }),
    );
    expect(html).toContain("Fichier numérique");
    expect(html).toContain("Déposer ou cliquer pour choisir");
    expect(html).not.toContain("ACTIF");
  });

  it("renders the active-file state with the real file name once a digital file is set", () => {
    const html = renderToStaticMarkup(
      createElement(ProductDigitalFileUpload, {
        projectId: "project-1",
        productId: "product-1",
        currentIsDigital: true,
        currentFileName: "guide-du-vendeur.pdf",
      }),
    );
    expect(html).toContain("ACTIF");
    expect(html).toContain("guide-du-vendeur.pdf");
    expect(html).toContain("Remplacer le fichier");
  });
});
