"use client";

import { useEffect, useRef, useState } from "react";
import { isKebuCodePreviewMessage, makeRunnablePreview } from "@/lib/kebu-code/preview";
import type { CodeFiles } from "@/lib/kebu-code/workspace";

/**
 * Dev-only fixture: mounts the real Kebu Code preview (lib/kebu-code/preview.ts)
 * with fixed, original sample source — no real customer/app source is used —
 * so a real browser (Playwright) can verify actual script execution, the
 * postMessage error/console/ready protocol, and the sandbox's opaque-origin
 * isolation, without needing an authenticated /code workspace.
 */
const FIXTURE_FILES: CodeFiles = {
  "index.html": '<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8"><link rel="stylesheet" href="styles.css"></head>\n<body><main><h1 id="count">0</h1><button id="inc">Increment</button></main><script src="app.js"></script></body>\n</html>',
  "styles.css": "body{font:16px system-ui;margin:0;padding:24px}#count{font-size:48px}",
  "app.js": [
    "console.log('fixture app.js running');",
    "var n = 0;",
    "document.getElementById('inc').addEventListener('click', function(){ n++; document.getElementById('count').textContent = String(n); });",
    "try { localStorage.setItem('x','1'); console.log('storage:allowed'); } catch (e) { console.error('storage:blocked:' + e.name); }",
    "if (window.__kebuFixtureThrow) { throw new Error('fixture deliberate error'); }",
  ].join("\n"),
};

type LogEntry = { level: "error" | "warn" | "log"; message: string };

export function KebuCodePreviewFixture() {
  const [withError, setWithError] = useState(false);
  const [preview, setPreview] = useState("");
  const [log, setLog] = useState<LogEntry[]>([]);
  const [ready, setReady] = useState<{ errorCount: number } | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.source !== frame.current?.contentWindow) return;
      const data = event.data as unknown;
      if (!isKebuCodePreviewMessage(data)) return;
      if (data.type === "ready") { setReady({ errorCount: data.errorCount }); return; }
      if (data.type === "error") { setLog((l) => [...l, { level: "error", message: data.message }]); return; }
      setLog((l) => [...l, { level: data.level, message: data.message }]);
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  function run() {
    setLog([]);
    setReady(null);
    const files: CodeFiles = withError
      ? { ...FIXTURE_FILES, "app.js": "window.__kebuFixtureThrow = true;\n" + FIXTURE_FILES["app.js"] }
      : FIXTURE_FILES;
    setPreview(makeRunnablePreview(files));
  }

  return (
    <main data-fixture="kebu-code-preview" style={{ padding: 24, fontFamily: "system-ui" }}>
      <label>
        <input type="checkbox" checked={withError} onChange={(e) => setWithError(e.target.checked)} data-testid="with-error" />
        {" "}Include a deliberate runtime error
      </label>
      <div>
        <button type="button" onClick={run} data-testid="run-preview">Run preview</button>
      </div>
      {preview ? <iframe ref={frame} sandbox="allow-scripts" title="Isolated app preview" srcDoc={preview} style={{ width: 480, height: 220, border: "1px solid #ccc" }} /> : null}
      <p data-testid="ready-status">{ready === null ? "Loading…" : `ready:${ready.errorCount}`}</p>
      <ul data-testid="log">
        {log.map((entry, i) => (
          <li key={i} data-level={entry.level} data-testid="log-entry">{entry.message}</li>
        ))}
      </ul>
    </main>
  );
}
