// @vitest-environment jsdom
/**
 * Unit tests for lib/kebu-code/preview.ts's pure HTML-assembly logic —
 * the string the sandboxed iframe is given. Needs a real DOM
 * (document.createElement("template")), hence jsdom, not the default
 * "node" environment every plain .test.ts file runs under.
 *
 * What actually executes app.js inside a real sandboxed iframe and
 * verifies the postMessage protocol end to end is a separate Playwright
 * spec (tests/kebu-code/e2e-preview-isolation.spec.ts) against a
 * dev-only fixture — jsdom does not reliably execute scripts inside an
 * `<iframe srcDoc>`, so that real-execution claim is not tested here.
 */
import { describe, expect, it } from "vitest";
import { isKebuCodePreviewMessage, makeRunnablePreview } from "@/lib/kebu-code/preview";
import type { CodeFiles } from "@/lib/kebu-code/workspace";

function files(overrides: Partial<CodeFiles> = {}): CodeFiles {
  return {
    "index.html": '<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8"><link rel="stylesheet" href="styles.css"></head>\n<body><main><h1>My app</h1></main><script defer src="app.js"></script></body>\n</html>',
    "styles.css": "body { color: red; }",
    "app.js": "console.log('hello');",
    ...overrides,
  };
}

describe("makeRunnablePreview", () => {
  it("inlines the real styles.css and app.js — no longer a layout-only sketch", () => {
    const html = makeRunnablePreview(files());
    expect(html).toContain("body { color: red; }");
    expect(html).toContain("console.log('hello')");
  });

  it("removes the original styles.css link and app.js script tags (they would 404 as external files)", () => {
    const html = makeRunnablePreview(files());
    expect(html).not.toContain('href="styles.css"');
    expect(html).not.toContain('src="app.js"');
    expect(html).not.toContain("./styles.css");
    expect(html).not.toContain("./app.js");
  });

  it("preserves arbitrary real markup and attributes — no more tag/attribute allowlist", () => {
    const html = makeRunnablePreview(files({
      "index.html": '<!doctype html><html><head><link rel="stylesheet" href="styles.css"></head><body><img src="https://example.test/a.jpg" alt="x"><button onclick="doThing()">Go</button><form><input type="text"></form><script src="app.js"></script></body></html>',
    }));
    expect(html).toContain('<img src="https://example.test/a.jpg" alt="x">');
    expect(html).toContain('<button onclick="doThing()">Go</button>');
    expect(html).toContain("<form><input type=\"text\"></form>");
  });

  it("serves a real, restrictive Content-Security-Policy — not an afterthought", () => {
    const html = makeRunnablePreview(files());
    expect(html).toMatch(/<meta http-equiv="Content-Security-Policy" content="[^"]*default-src 'none'/);
    expect(html).toContain("base-uri 'none'");
    expect(html).toContain("form-action 'none'");
  });

  it("injects Kebu's own runtime shim before the user's app.js, so it can catch the user's own errors", () => {
    const html = makeRunnablePreview(files());
    const shimIndex = html.indexOf("kebu-code-preview");
    const userScriptIndex = html.indexOf("console.log('hello')");
    expect(shimIndex).toBeGreaterThan(-1);
    expect(userScriptIndex).toBeGreaterThan(-1);
    expect(shimIndex).toBeLessThan(userScriptIndex);
  });

  it("escapes a literal </script> inside the user's own app.js so it cannot break out of its script tag", () => {
    const html = makeRunnablePreview(files({ "app.js": "var x = '</script><script>alert(1)</script>';" }));
    expect(html).not.toContain("</script><script>alert(1)</script>");
    expect(html).toContain("<\\/script>");
  });

  it("escapes a literal </style> inside the user's own styles.css", () => {
    const html = makeRunnablePreview(files({ "styles.css": "body{}</style><script>alert(1)</script>" }));
    expect(html).not.toContain("</style><script>alert(1)</script>");
  });

  it("tolerates a missing stylesheet link or script tag without throwing", () => {
    expect(() => makeRunnablePreview(files({ "index.html": "<p>Plain body, no head links at all.</p>" }))).not.toThrow();
  });
});

describe("isKebuCodePreviewMessage", () => {
  it("accepts only messages carrying the exact source tag", () => {
    expect(isKebuCodePreviewMessage({ source: "kebu-code-preview", type: "ready", errorCount: 0 })).toBe(true);
    expect(isKebuCodePreviewMessage({ type: "ready" })).toBe(false);
    expect(isKebuCodePreviewMessage({ source: "something-else", type: "ready" })).toBe(false);
    expect(isKebuCodePreviewMessage(null)).toBe(false);
    expect(isKebuCodePreviewMessage("a string")).toBe(false);
    expect(isKebuCodePreviewMessage(42)).toBe(false);
  });
});
