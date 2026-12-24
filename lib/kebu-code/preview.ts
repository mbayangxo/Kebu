import type { CodeFiles } from "./workspace";

/**
 * Kebu Code's real, isolated, in-browser preview.
 *
 * Before this: the preview ran the user's index.html through an attribute
 * allowlist that removed every tag outside a small text-formatting set
 * (no img, no script, no form controls) into an `<iframe sandbox="">`,
 * which disables scripts entirely. The result was a layout sketch, never
 * the actual app — the owner's own JavaScript was never run anywhere
 * inside Kebu ("the ZIP includes your JavaScript for development in a
 * separate environment").
 *
 * This preview actually runs the saved index.html, styles.css and app.js
 * together, in an iframe sandboxed to `allow-scripts` only — no
 * `allow-same-origin`, no `allow-top-navigation`, no `allow-popups`, no
 * `allow-forms`. Per the HTML sandbox spec, that combination gives the
 * document a unique, opaque origin: scripts run, but they cannot read
 * Kebu's cookies/localStorage/session, cannot call Kebu's authenticated
 * APIs as the viewer, cannot navigate the parent page, and cannot open
 * windows. A restrictive CSP inside the served document adds a second,
 * independent layer bounding what the script can load or connect to. This
 * is real browser-level isolation — not a new server, container or
 * process sandbox, and not claimed as one.
 *
 * The only thing Kebu's own runtime shim does is forward runtime errors,
 * unhandled promise rejections and console output to the parent via
 * `postMessage` (which works across the opaque-origin boundary) so the
 * workspace can show a genuine "does this app run without errors" signal
 * — real automated feedback on the saved source, not a fabricated pass.
 */

export type KebuCodePreviewMessage =
  | { source: "kebu-code-preview"; type: "error"; message: string }
  | { source: "kebu-code-preview"; type: "console"; level: "log" | "warn" | "error"; message: string }
  | { source: "kebu-code-preview"; type: "ready"; errorCount: number };

export function isKebuCodePreviewMessage(value: unknown): value is KebuCodePreviewMessage {
  return Boolean(value) && typeof value === "object" && (value as { source?: unknown }).source === "kebu-code-preview";
}

const PREVIEW_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src https: data:",
  "font-src https: data:",
  "connect-src https:",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

function escapeScriptClose(source: string): string {
  return source.replace(/<\/script/gi, "<\\/script");
}
function escapeStyleClose(source: string): string {
  return source.replace(/<\/style/gi, "<\\/style");
}

/** Kebu's own runtime shim — forwards errors/console/readiness to the parent. Never user-authored. */
const RUNTIME_SHIM = `(function(){
  function send(msg){ try{ parent.postMessage(Object.assign({source:"kebu-code-preview"},msg), "*"); }catch(e){} }
  var errorCount = 0;
  window.addEventListener("error", function(e){ errorCount++; send({type:"error", message:String((e&&e.message)||"Script error")}); });
  window.addEventListener("unhandledrejection", function(e){ errorCount++; send({type:"error", message:"Unhandled promise rejection: "+String(e&&e.reason)}); });
  ["log","warn","error"].forEach(function(level){
    var original = console[level];
    console[level] = function(){
      try{ send({type:"console", level: level, message: Array.prototype.slice.call(arguments).map(String).join(" ")}); }catch(e){}
      return original.apply(console, arguments);
    };
  });
  window.addEventListener("DOMContentLoaded", function(){ send({type:"ready", errorCount: errorCount}); });
})();`;

/**
 * Builds the single HTML document served to the sandboxed preview iframe.
 * Requires a DOM (`document.createElement`) — browser or jsdom only.
 */
export function makeRunnablePreview(files: CodeFiles): string {
  const template = document.createElement("template");
  template.innerHTML = files["index.html"];

  for (const link of Array.from(template.content.querySelectorAll('link[rel="stylesheet"]'))) {
    const href = link.getAttribute("href") ?? "";
    if (href === "styles.css" || href === "./styles.css") link.remove();
  }
  for (const script of Array.from(template.content.querySelectorAll("script[src]"))) {
    const src = script.getAttribute("src") ?? "";
    if (src === "app.js" || src === "./app.js") script.remove();
  }

  const body = escapeScriptClose(template.innerHTML);
  const css = escapeStyleClose(files["styles.css"]);
  const appJs = escapeScriptClose(files["app.js"]);

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}"><style>${css}</style><script>${RUNTIME_SHIM}</script></head><body>${body}<script>${appJs}</script></body></html>`;
}
