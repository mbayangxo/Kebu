/**
 * Real local-browser gate for the generic (non-May) Cutout Studio outline capability
 * (D79's real finding, closed this round). Same approach as
 * verify-maylecor-decorative-cutouts-local-ui.mjs: starts `next dev` against the actual
 * working checkout (the fixture at /qa/generic-cutout-outline is synthetic/in-memory, so no
 * PGlite database and no temporary source copy), runs
 * tests/create/generic-cutout-outline-browser.local.spec.ts with a real Chromium, and
 * fails loudly if the server or the browser gate did not pass. No remote credentials, no
 * hosted writes, no production build.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, existsSync, readFileSync, writeFileSync, rmSync, createWriteStream } from "node:fs";
import { resolve, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

const sourceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const executablePath = process.env.KEBU_CHROMIUM_EXECUTABLE_PATH;
if (!executablePath) throw Error("Set KEBU_CHROMIUM_EXECUTABLE_PATH; no provider fallback.");
const output = process.env.KEBU_UI_OUTPUT_DIR ?? mkdtempSync(join(tmpdir(), "kebu-generic-cutout-outline-ui-"));
mkdirSync(output, { recursive: true });
const port = Number(process.env.KEBU_GENERIC_CUTOUT_OUTLINE_UI_PORT ?? 38542);

const env = {
  ...process.env,
  NODE_ENV: "development",
  NEXT_PUBLIC_SUPABASE_URL: "", NEXT_PUBLIC_SUPABASE_ANON_KEY: "", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
  SUPABASE_SERVICE_ROLE_KEY: "", SUPABASE_SECRET_KEY: "", SUPABASE_URL: "", DATABASE_URL: "",
  ANTHROPIC_API_KEY: "", KEBU_REAL_PROVIDER_TEST: "", VERCEL_ENV: "",
};
const temporaryConfig = join(sourceRoot, "scripts/generic-cutout-outline-ui-temporary.config.mjs");
if (existsSync(temporaryConfig)) throw Error("Existing temporary browser config; remove it before running.");

let server, tests, log;
let interrupted = false;
async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise((done) => {
    const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
    child.once("close", () => { clearTimeout(timer); done(); });
    child.kill("SIGTERM");
  });
}
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => { tests?.kill("SIGTERM"); server?.kill("SIGTERM"); interrupted = true; process.exitCode = 130; });
}

try {
  writeFileSync(
    temporaryConfig,
    `import {defineConfig} from "playwright/test"; export default defineConfig({testDir:${JSON.stringify(join(sourceRoot, "tests/create"))},testMatch:"generic-cutout-outline-browser.local.spec.ts",timeout:90000,maxFailures:1,workers:1,retries:0,reporter:[["list"],["json",{outputFile:${JSON.stringify(join(output, "results.json"))}}]],outputDir:${JSON.stringify(join(output, "traces"))},use:{baseURL:${JSON.stringify(`http://127.0.0.1:${port}`)},actionTimeout:20000,launchOptions:{executablePath:${JSON.stringify(executablePath)},args:["--no-sandbox","--disable-gpu","--disable-dev-shm-usage"]}}});`,
  );
  log = createWriteStream(join(output, "server.log"));
  server = spawn(process.execPath, [join(sourceRoot, "node_modules/next/dist/bin/next"), "dev", "--hostname", "127.0.0.1", "--port", String(port)], { cwd: sourceRoot, env, stdio: ["ignore", "pipe", "pipe"] });
  server.stdout.pipe(log);
  server.stderr.pipe(log);
  await new Promise((done, fail) => {
    const timer = setTimeout(() => fail(Error("Local server startup timeout")), 40000);
    server.stdout.on("data", (bytes) => { if (bytes.toString().includes("Ready")) { clearTimeout(timer); done(); } });
    server.on("exit", (code) => fail(Error("Server exited " + code)));
  });
  tests = spawn(process.execPath, [join(sourceRoot, "node_modules/playwright/cli.js"), "test", "--config", temporaryConfig], { cwd: sourceRoot, env, stdio: "inherit" });
  const code = await new Promise((done, fail) => { tests.on("exit", done); tests.on("error", fail); });
  const report = JSON.parse(readFileSync(join(output, "results.json"), "utf8"));
  console.log("GENERIC_CUTOUT_OUTLINE_UI_RESULT", JSON.stringify(report.stats));
  if (code !== 0 || report.stats.unexpected > 0 || report.stats.expected < 3) throw Error("Generic cutout outline browser gate did not pass");
  if (interrupted) throw Error("Generic cutout outline browser gate interrupted");
  process.exitCode = 0;
} finally {
  await stopChild(tests);
  await stopChild(server);
  if (log && !log.writableFinished) await new Promise((done) => log.end(done));
  rmSync(temporaryConfig, { force: true });
  console.log("GENERIC_CUTOUT_OUTLINE_UI_OUTPUT", output);
}
