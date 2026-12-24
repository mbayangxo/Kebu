/**
 * Captures real Playwright video recordings of May Lècor's actual scroll choreography (see
 * tests/create/maylecor-scroll-recording.local.spec.ts) against a real local `next dev` server —
 * same approach as verify-parallax-local-ui.mjs/verify-maylecor-biography-local-ui.mjs, with
 * Playwright's own video recording turned on (`use: { video: "on" }`) instead of a pass/fail
 * assertion gate. Prints each saved .webm path on completion.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, existsSync, readFileSync, writeFileSync, rmSync, createWriteStream, readdirSync } from "node:fs";
import { resolve, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

const sourceRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const executablePath = process.env.KEBU_CHROMIUM_EXECUTABLE_PATH;
if (!executablePath) throw Error("Set KEBU_CHROMIUM_EXECUTABLE_PATH; no provider fallback.");
const output = process.env.KEBU_UI_OUTPUT_DIR ?? mkdtempSync(join(tmpdir(), "kebu-maylecor-scroll-"));
mkdirSync(output, { recursive: true });
const port = Number(process.env.KEBU_MAYLECOR_SCROLL_PORT ?? 38520);

const env = {
  ...process.env,
  NODE_ENV: "development",
  NEXT_PUBLIC_SUPABASE_URL: "", NEXT_PUBLIC_SUPABASE_ANON_KEY: "", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "",
  SUPABASE_SERVICE_ROLE_KEY: "", SUPABASE_SECRET_KEY: "", SUPABASE_URL: "", DATABASE_URL: "",
  ANTHROPIC_API_KEY: "", KEBU_REAL_PROVIDER_TEST: "", VERCEL_ENV: "",
};
const temporaryConfig = join(sourceRoot, "scripts/maylecor-scroll-ui-temporary.config.mjs");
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

function findVideos(dir) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...findVideos(full));
    else if (entry.name.endsWith(".webm")) found.push(full);
  }
  return found;
}

try {
  const traces = join(output, "traces");
  writeFileSync(
    temporaryConfig,
    `import {defineConfig} from "playwright/test"; export default defineConfig({testDir:${JSON.stringify(join(sourceRoot, "tests/create"))},testMatch:"maylecor-scroll-recording.local.spec.ts",timeout:120000,workers:1,retries:0,reporter:[["list"],["json",{outputFile:${JSON.stringify(join(output, "results.json"))}}]],outputDir:${JSON.stringify(traces)},use:{baseURL:${JSON.stringify(`http://127.0.0.1:${port}`)},video:"on",actionTimeout:15000,launchOptions:{executablePath:${JSON.stringify(executablePath)},args:["--no-sandbox","--disable-gpu","--disable-dev-shm-usage"]}}});`,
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
  console.log("MAYLECOR_SCROLL_RECORDING_RESULT", JSON.stringify(report.stats));
  const videos = findVideos(traces);
  for (const v of videos) console.log("MAYLECOR_SCROLL_VIDEO", v);
  if (code !== 0 || videos.length < 3) throw Error("Recording run did not produce the expected videos");
  if (interrupted) throw Error("Recording run interrupted");
  process.exitCode = 0;
} finally {
  await stopChild(tests);
  await stopChild(server);
  if (log && !log.writableFinished) await new Promise((done) => log.end(done));
  rmSync(temporaryConfig, { force: true });
  console.log("MAYLECOR_SCROLL_OUTPUT", output);
}
