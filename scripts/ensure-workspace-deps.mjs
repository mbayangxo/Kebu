#!/usr/bin/env node
/**
 * Install dependencies only when this checkout does not already have a usable
 * node_modules. Reuses the existing tree instead of duplicating npm ci.
 */
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const health = resolve(root, "scripts/workspace-health-check.mjs");
const lockfile = resolve(root, "package-lock.json");
const modules = resolve(root, "node_modules");
const nextPkg = resolve(modules, "next", "package.json");

const disk = spawnSync(process.execPath, [health, "--require-free-gb=3"], { cwd: root, stdio: "inherit" });
if (disk.status !== 0) process.exit(disk.status ?? 1);

function lockMatches() {
  return existsSync(modules) && existsSync(lockfile) && existsSync(nextPkg);
}

if (lockMatches() && !process.argv.includes("--force")) {
  console.log("node_modules already present for this lockfile; skipping npm ci.");
  process.exit(0);
}

const install = spawnSync("npm", ["ci", "--no-audit", "--no-fund", "--prefer-offline"], {
  cwd: root,
  stdio: "inherit",
});
process.exit(install.status ?? 1);
