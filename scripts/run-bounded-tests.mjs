#!/usr/bin/env node
/**
 * Bounded Vitest runner for D60. Checks free disk, refuses a second concurrent
 * full suite, caps workers, and always releases the lock.
 */
import { spawnSync } from "node:child_process";
import { cpus, freemem, totalmem } from "node:os";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const health = resolve(root, "scripts/workspace-health-check.mjs");
const extra = process.argv.slice(2);

function runHealth(args) {
  return spawnSync(process.execPath, [health, ...args], { cwd: root, stdio: "inherit" });
}

const disk = runHealth(["--require-free-gb=2"]);
if (disk.status !== 0) process.exit(disk.status ?? 1);

const lock = runHealth(["--acquire-test-lock"]);
if (lock.status !== 0) process.exit(lock.status ?? 1);

const cpuCap = Math.max(1, Math.min(4, cpus().length - 2));
const memGb = totalmem() / 1024 ** 3;
const freeGb = freemem() / 1024 ** 3;
const workers = process.env.KEBU_TEST_MAX_WORKERS
  ? Number(process.env.KEBU_TEST_MAX_WORKERS)
  : freeGb < 2 || memGb <= 16
    ? Math.min(2, cpuCap)
    : cpuCap;

const vitestArgs = ["vitest", "run", `--maxWorkers=${workers}`, ...extra];
const result = spawnSync("npx", vitestArgs, {
  cwd: root,
  stdio: "inherit",
  env: process.env,
});

runHealth(["--release-test-lock"]);
process.exit(result.status ?? 1);
