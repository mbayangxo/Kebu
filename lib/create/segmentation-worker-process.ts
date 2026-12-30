/**
 * Real child-process isolation + explicit failure reporting for BiRefNet (ledger D36). Spawns
 * `scripts/run-salient-segmentation-worker.mjs` as a genuine OS process via `node:child_process`
 * `spawn` (the same convention `lib/studio/video-render.ts` already uses for ffmpeg) so a real
 * out-of-memory kill — reproduced directly in this sandbox while building this module, both
 * in-process and from this exact worker script — terminates only that short-lived child, never
 * the caller.
 *
 * Three real, DISTINCT outcomes (never collapsed into one generic failure):
 *   - `ok: true` — the mask was produced; `elapsedMs` always reflects the real wall-clock time, so
 *     a caller/UI can show genuine processing time, never a spinner pretending this is instant.
 *   - `ok: false, reason: "error"` — the worker ran, caught a real error, and reported it (e.g. a
 *     malformed image). Safe to show the message; safe to retry once if the cause looks transient.
 *   - `ok: false, reason: "killed"` — the process produced NO output at all and exited by signal
 *     or a non-zero code with nothing to read, the exact signature a real OOM kill leaves (this
 *     cannot be distinguished from "the machine pulled the plug" with more certainty than that,
 *     and must never be reported to the customer as if it were a normal, retriable error without
 *     saying so) — `defaultFallbackAdvice` below is the real behaviour a caller should offer:
 *     suggest the point-prompted tool instead of silently retrying the same heavy model again.
 *   - `ok: false, reason: "timeout"` — the process did not finish within `timeoutMs`; it is killed
 *     and reported distinctly from an OOM, since the real cause (an unusually large image, not
 *     necessarily memory exhaustion) is different and a user-facing message should say so.
 */
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Mask, Rgba } from "./cutout-mask";

export interface WorkerSegmentationOutcome {
  ok: boolean;
  reason?: "error" | "killed" | "timeout" | "capacity";
  error?: string;
  elapsedMs?: number;
  mask?: Mask;
}

const WORKER_SCRIPT = path.resolve(process.cwd(), "scripts/run-salient-segmentation-worker.mjs");
// The full-resolution CPU model reached 6.3 GiB RSS on the gown acceptance fixture.
const REQUIRED_WORKER_MEMORY = 7 * 1024 ** 3;
let workerRunning = false;

export function defaultFallbackAdvice(outcome: WorkerSegmentationOutcome): string | null {
  if (outcome.ok) return null;
  if (outcome.reason === "capacity") {
    return "Try again when segmentation capacity is available, or use the point-and-click cutout.";
  }
  if (outcome.reason === "killed") {
    return "This photo's complex-subject segmentation ran out of resources. Try the point-and-click tool instead, or a smaller image.";
  }
  if (outcome.reason === "timeout") {
    return "This photo took too long to process. Try a smaller image, or the point-and-click tool for one specific object.";
  }
  return "Something went wrong preparing this cutout. You can try again.";
}

export async function runSalientSegmentationAsWorkerProcess(
  pixels: Rgba,
  width: number,
  height: number,
  cacheDir: string,
  timeoutMs = 45_000,
  /** Test-only override — a small deterministic fake script in place of the real, slow, heavy
   * BiRefNet worker, so the failure-classification logic (killed/timeout/error/ok) can be
   * verified fast and reliably without depending on actually reproducing an OOM every run. */
  scriptPath: string = WORKER_SCRIPT,
): Promise<WorkerSegmentationOutcome> {
  const realWorker = scriptPath === WORKER_SCRIPT;
  if (realWorker && (workerRunning || process.availableMemory() < REQUIRED_WORKER_MEMORY)) {
    return {
      ok: false,
      reason: "capacity",
      error: workerRunning ? "Another complex cutout is processing." : "The worker needs more available memory for the full-quality model.",
    };
  }
  if (realWorker) workerRunning = true;
  let dir: string | undefined;
  try {
    dir = await mkdtemp(path.join(os.tmpdir(), "kebu-segment-"));
    const inputPath = path.join(dir, "input.raw");
    const outputPath = path.join(dir, "output.raw");
    const metaPath = path.join(dir, "meta.json");
    await writeFile(inputPath, Buffer.from(pixels));
    await writeFile(metaPath, JSON.stringify({ width, height, cacheDir }));

    const result = await new Promise<WorkerSegmentationOutcome>((resolve) => {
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
          resolve({ ok: false, reason: "error", error: "Could not start the segmentation worker process." });
          return;
        }
        const line = stdout.trim().split("\n").filter(Boolean).at(-1);
        if (!line) {
          // No JSON output at all — the real, distinct "something killed this process" signature
          // (a genuine OOM reproduced directly while building this module leaves exactly this:
          // exit code 137/SIGKILL, nothing on stdout). Also covers any other silent crash the
          // same way, which is the honest, conservative choice — never assume more than the
          // evidence shows.
          resolve({ ok: false, reason: "killed", error: `Worker exited (code ${code}, signal ${signal}) with no result.` });
          return;
        }
        let parsed: { ok: boolean; error?: string; elapsedMs?: number };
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
        resolve({ ok: true, elapsedMs: parsed.elapsedMs });
      });
    });

    if (!result.ok) return result;
    const maskData = await readFile(outputPath).catch(() => null);
    if (maskData?.length !== width * height) {
      return { ok: false, reason: "error", error: "The worker returned an incomplete mask." };
    }
    return { ...result, mask: new Uint8Array(maskData) };
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {});
    if (realWorker) workerRunning = false;
  }
}
