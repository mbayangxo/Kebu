/**
 * Real /login UI -> real primary signed-in app shell (AppShell +
 * KebuNavShell) -> real Sign out control -> real @supabase/ssr
 * supabase.auth.signOut() -> real Next.js *middleware* re-check on the next
 * navigation (not a client-side assumption).
 *
 * Regresses the crash-test finding that no reachable "Sign out" control
 * existed anywhere in Dashboard/Business/Liguey/Studio/Shop — only the
 * secondary/marketing Nav (app/components/nav.tsx) had one, and
 * KebuAppSidebar/KebuSidebarAuthFooter were dead code. See
 * tests/platform/sign-out.local.spec.ts.
 *
 * No hosted Supabase project. Loopback HTTP fixture only, same convention
 * as scripts/verify-login-session-local-ui.mjs / verify-mail-local-ui.mjs.
 */
import { spawn } from "node:child_process";
import { createServer, request as httpRequest } from "node:http";
import { connect as netConnect } from "node:net";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { resolve, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const chromium = process.env.KEBU_CHROMIUM_EXECUTABLE_PATH;
if (!chromium) throw Error("Set KEBU_CHROMIUM_EXECUTABLE_PATH to an installed local Chromium executable.");

const userId = "99999999-9999-4999-8999-999999999999";
const email = "founder@example.test";
const password = "correct-horse-battery-staple";

function makeToken(exp) {
  const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ sub: userId, email, exp })).toString("base64url");
  return `${header}.${payload}.fixture`;
}

let lastIssuedToken = null;
// Distinct ports from verify-login-session-local-ui.mjs so the two gates
// can never collide if a prior run's process is still winding down.
const NEXT_PORT = 38473;
const EDGE_PORT = 38470;

function handleAuthFixture(req, res) {
  if (process.env.KEBU_LOGIN_UI_DEBUG) console.error("[auth-fixture]", req.method, req.url);
  const headers = {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "*",
    "access-control-allow-methods": "POST, GET, OPTIONS",
    "content-type": "application/json",
  };
  if (req.method === "OPTIONS") { res.writeHead(204, headers); res.end(); return; }
  const url = new URL(req.url, "http://127.0.0.1");

  if (url.pathname === "/auth/v1/token" && req.method === "POST") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      let parsed = {};
      try { parsed = JSON.parse(body || "{}"); } catch { /* ignore */ }
      if (parsed.email !== email || parsed.password !== password) {
        res.writeHead(400, headers);
        res.end(JSON.stringify({ error: "invalid_grant", error_description: "Invalid login credentials" }));
        return;
      }
      const exp = Math.floor(Date.now() / 1000) + 3600;
      const token = makeToken(exp);
      lastIssuedToken = token;
      res.writeHead(200, headers);
      res.end(JSON.stringify({
        access_token: token,
        refresh_token: "fixture-refresh-" + Date.now(),
        expires_in: 3600,
        expires_at: exp,
        token_type: "bearer",
        user: { id: userId, email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {} },
      }));
    });
    return;
  }

  if (url.pathname === "/auth/v1/user") {
    const raw = (req.headers.authorization ?? "").split(" ")[1];
    const authorized = Boolean(raw) && raw !== "undefined" && raw === lastIssuedToken;
    if (!authorized) { res.writeHead(401, headers); res.end(JSON.stringify({ error: "invalid_token" })); return; }
    res.writeHead(200, headers);
    res.end(JSON.stringify({ id: userId, email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" }));
    return;
  }

  // Real logout round trip — the UI's "Sign out" control calls
  // supabase.auth.signOut(), which POSTs here with the real access token
  // before clearing local/cookie session state. Revoke it for real so a
  // reused token afterwards is genuinely invalid, not just locally forgotten.
  if (url.pathname === "/auth/v1/logout" && req.method === "POST") {
    const raw = (req.headers.authorization ?? "").split(" ")[1];
    if (raw && raw === lastIssuedToken) lastIssuedToken = null;
    res.writeHead(204, headers);
    res.end();
    return;
  }

  // Any other Supabase call (REST, etc.) the destination pages make: never
  // fake data — fail closed so a passing test can only mean the login/session
  // path itself worked, not that downstream data calls were quietly faked.
  res.writeHead(404, headers);
  res.end(JSON.stringify({ error: "fixture endpoint not implemented" }));
}

/**
 * The app's CSP sets `connect-src 'self' https:` (middleware.ts) — a real
 * browser login screen only ever needs to reach its own origin or a real
 * https Supabase project, so a plain-http, different-port fixture would be
 * (correctly) refused by the browser itself, before Playwright ever sees
 * the request. Rather than weakening the app's CSP for this test, this
 * single edge server IS the app's origin: it answers /auth/v1 + /rest/v1
 * itself and reverse-proxies every other request to the real `next dev`
 * process on an internal port, so NEXT_PUBLIC_SUPABASE_URL can legitimately
 * be this same origin.
 */
const edgeServer = createServer((req, res) => {
  if (/^\/(auth|rest)\/v1\//.test(req.url)) { handleAuthFixture(req, res); return; }
  const proxied = httpRequest(
    { host: "127.0.0.1", port: NEXT_PORT, path: req.url, method: req.method, headers: req.headers },
    (proxyRes) => { res.writeHead(proxyRes.statusCode, proxyRes.headers); proxyRes.pipe(res); },
  );
  proxied.on("error", (err) => { res.writeHead(502); res.end("Upstream unavailable: " + err.message); });
  req.pipe(proxied);
});

// Turbopack/webpack HMR needs a WebSocket upgrade to `next dev` itself —
// without forwarding it, the dev client's bootstrap can stall before it
// ever calls hydrateRoot(), which looks indistinguishable from a broken
// login page even though the real cause is this proxy, not the app.
edgeServer.on("upgrade", (req, clientSocket, head) => {
  const upstream = netConnect(NEXT_PORT, "127.0.0.1", () => {
    upstream.write(
      `${req.method} ${req.url} HTTP/1.1\r\n` +
        Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`).join("\r\n") +
        "\r\n\r\n",
    );
    upstream.write(head);
    upstream.pipe(clientSocket);
    clientSocket.pipe(upstream);
  });
  upstream.on("error", () => clientSocket.destroy());
  clientSocket.on("error", () => upstream.destroy());
});

await new Promise((done) => edgeServer.listen(EDGE_PORT, "127.0.0.1", done));

const output = mkdtempSync(join(tmpdir(), "kebu-sign-out-ui-"));
mkdirSync(output, { recursive: true });

const configPath = join(output, "playwright.config.mjs");
writeFileSync(
  configPath,
  `import { defineConfig } from ${JSON.stringify(join(root, "node_modules/playwright/test.mjs"))};
export default defineConfig({
  testDir: ${JSON.stringify(join(root, "tests/platform"))},
  testMatch: "sign-out.local.spec.ts",
  workers: 1,
  retries: 0,
  maxFailures: 1,
  timeout: 60000,
  reporter: [["list"], ["json", { outputFile: ${JSON.stringify(join(output, "results.json"))} }]],
  outputDir: ${JSON.stringify(join(output, "traces"))},
  use: {
    actionTimeout: 10000,
    baseURL: ${JSON.stringify(`http://127.0.0.1:${EDGE_PORT}`)},
    viewport: { width: 1440, height: 1000 },
    launchOptions: {
      executablePath: ${JSON.stringify(chromium)},
      args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--no-zygote"],
    },
  },
});
`,
  "utf8",
);

const edgeOrigin = `http://127.0.0.1:${EDGE_PORT}`;
const env = {
  ...process.env,
  NEXT_PUBLIC_SUPABASE_URL: edgeOrigin,
  KEBU_LOGIN_UI_SUPABASE_URL: edgeOrigin,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "isolated-local-fixture",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
  SUPABASE_SERVICE_ROLE_KEY: "",
  SUPABASE_SECRET_KEY: "",
  SUPABASE_URL: "",
  DATABASE_URL: "",
  NEXT_PUBLIC_APP_URL: edgeOrigin,
  VERCEL_ENV: "",
};

let server;
let tests;
try {
  rmSync(join(root, ".next/dev"), { recursive: true, force: true });
  server = spawn(process.execPath, [join(root, "node_modules/next/dist/bin/next"), "dev", "--hostname", "127.0.0.1", "--port", String(NEXT_PORT)], {
    cwd: root,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let serverOut = "";
  server.stdout.on("data", (d) => (serverOut += d));
  server.stderr.on("data", (d) => (serverOut += d));
  await new Promise((resolveReady, rejectReady) => {
    const started = Date.now();
    const poll = setInterval(() => {
      if (/Ready in|started server/i.test(serverOut)) { clearInterval(poll); resolveReady(); }
      else if (Date.now() - started > 60000) { clearInterval(poll); rejectReady(Error("next dev did not start: " + serverOut.slice(-2000))); }
    }, 200);
  });

  tests = spawn(process.execPath, [join(root, "node_modules/playwright/cli.js"), "test", "--config", configPath], {
    cwd: root,
    env,
    stdio: "inherit",
  });
  const code = await new Promise((done) => tests.once("exit", done));
  if (code !== 0) throw Error("Sign-out browser gate failed");
  console.log("SIGN_OUT_UI_RESULT { ok: true }");
} finally {
  if (server && server.exitCode === null) server.kill("SIGTERM");
  edgeServer.close();
}
