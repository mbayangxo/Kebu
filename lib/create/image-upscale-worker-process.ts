/**
 * Real child-process isolation for the image-upscale model, mirroring
 * segmentation-worker-process.ts's exact safety contract (ok / error / killed / timeout /
 * capacity) for the same real reason: a ~70s CPU-bound model call with real memory pressure must
 * not risk the parent process on an OOM or a hang.
 */
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export interface WorkerUpscaleOutcome {
  ok: boolean;
  reason?: "error" | "killed" | "timeout" | "capacity";
  error?: string;
  elapsedMs?: number;
  pixels?: Uint8ClampedArray;
  width?: number;
  height?: number;
}

const WORKER_SCRIPT = path.resolve(process.cwd(), "scripts/run-image-upscale-worker.mjs");
// Real-world-measured: Swin2SR held well under BiRefNet's 6.3 GiB RSS on the skyline fixture, but
// the same conservative floor is used until a larger real photo is measured too.
const REQUIRED_WORKER_MEMORY = 4 * 1024 ** 3;
let workerRunning = false;

export function defaultUpscaleFallbackAdvice(outcome: WorkerUpscaleOutcome): string | null {
  if (outcome.ok) return null;
  if (outcome.reason === "capacity") {
    return "Try again when restore capacity is available.";
  }
  if (outcome.reason === "killed") {
    return "This photo's restore ran out of resources. Try a smaller image.";
  }
  if (outcome.reason === "timeout") {
    return "This photo took too long to restore. Try a smaller image.";
  }
  return "Something went wrong restoring this photo. You can try again.";
}

export async function runImageUpscaleAsWorkerProcess(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  cacheDir: string,
  timeoutMs = 120_000,
  /** Test-only override — a small deterministic fake script in place of the real, slow, heavy
   * model, mirroring the segmentation worker's own test seam. */
  scriptPath: string = WORKER_SCRIPT,
): Promise<WorkerUpscaleOutcome> {
  const realWorker = scriptPath === WORKER_SCRIPT;
  if (realWorker && (workerRunning || process.availableMemory() < REQUIRED_WORKER_MEMORY)) {
    return {
      ok: false,
      reason: "capacity",
      error: workerRunning ? "Another photo restore is processing." : "The worker needs more available memory for the restore model.",
    };
  }
  if (realWorker) workerRunning = true;
  let dir: string | undefined;
  try {
    dir = await mkdtemp(path.join(os.tmpdir(), "kebu-upscale-"));
    const inputPath = path.join(dir, "input.raw");
    const outputPath = path.join(dir, "output.raw");
    const metaPath = path.join(dir, "meta.json");
    await writeFile(inputPath, Buffer.from(pixels));
    await writeFile(metaPath, JSON.stringify({ width, height, cacheDir }));

    const result = await new Promise<WorkerUpscaleOutcome>((resolve) => {
      const child = spawn(process.execPath, [scriptPath, metaPath, inputPath, outputPath], { stdio: ["ignore", "pipe", "pipe"] });
      let stdout = "";
      let timedOut = false;
      let couldNotStart = false;
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, timeoutMs);

      child.stdout.on("data", (chunk) => { stdout += chunk.toString("utf8"); });
      child.stderr.resume();
      child.on("error", () => { couldNotStart = true; });
      child.on("close", (code, signal) => {
        clearTimeout(timer);
        if (timedOut) {
          resolve({ ok: false, reason: "timeout" });
          return;
        }
        if (couldNotStart) {
          resolve({ ok: false, reason: "error", error: "Could not start the restore worker process." });
          return;
        }
        const line = stdout.trim().split("\n").filter(Boolean).at(-1);
        if (!line) {
          resolve({ ok: false, reason: "killed", error: `Worker exited (code ${code}, signal ${signal}) with no result.` });
          return;
        }
        let parsed: { ok: boolean; error?: string; elapsedMs?: number; width?: number; height?: number };
        try {
          parsed = JSON.parse(line);
        } catch {
          resolve({ ok: false, reason: "killed", error: "Worker produced unreadable output." });
          return;
        }
        if (!parsed.ok || code !== 0) {
          resolve({ ok: false, reason: "error", error: parsed.error ?? "Unknown worker error." });
          return;
        }
        resolve({ ok: true, elapsedMs: parsed.elapsedMs, width: parsed.width, height: parsed.height });
      });
    });

    if (!result.ok || !result.width || !result.height) return result;
    const data = await readFile(outputPath).catch(() => null);
    if (data?.length !== result.width * result.height * 4) {
      return { ok: false, reason: "error", error: "The worker returned an incomplete image." };
    }
    return { ...result, pixels: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength) };
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {});
    if (realWorker) workerRunning = false;
  }
}
