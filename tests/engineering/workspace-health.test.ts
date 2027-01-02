import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const lockPath = path.join(tmpdir(), "kebu-full-suite.lock");

function liveSuiteLock(): boolean {
  if (!existsSync(lockPath)) return false;
  try {
    const current = JSON.parse(readFileSync(lockPath, "utf8")) as { pid?: number };
    if (!current.pid) return false;
    process.kill(current.pid, 0);
    return true;
  } catch {
    return false;
  }
}

const script = path.resolve("scripts/workspace-health-check.mjs");

describe("workspace health disk gate", { timeout: 30000 }, () => {
  it("passes when the free-space requirement is already met", () => {
    const result = spawnSync(process.execPath, [script, "--require-free-gb=0.01"], {
      encoding: "utf8",
    });
    expect(result.status).toBe(0);
  });

  it("fails closed when the free-space requirement cannot be met", () => {
    const result = spawnSync(process.execPath, [script, "--require-free-gb=99999"], {
      encoding: "utf8",
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/needs at least 99999GB/);
  });

  it("acquires and releases the full-suite lock without walking worktrees", () => {
    const started = Date.now();
    const heldByLiveSuite = liveSuiteLock();
    const acquire = spawnSync(process.execPath, [script, "--acquire-test-lock"], { encoding: "utf8" });
    expect(acquire.stdout).not.toMatch(/Worktrees:/);
    if (heldByLiveSuite) {
      expect(acquire.status).toBe(1);
      expect(acquire.stderr).toMatch(/already running/);
    } else {
      expect(acquire.status).toBe(0);
      const release = spawnSync(process.execPath, [script, "--release-test-lock"], { encoding: "utf8" });
      expect(release.status).toBe(0);
    }
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it("reports disk and worktrees without retiring anything", () => {
    const result = spawnSync(process.execPath, [script, "--json"], {
      encoding: "utf8",
    });
    expect(result.status).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.disk.availKb).toBeGreaterThan(0);
    expect(Array.isArray(report.worktrees)).toBe(true);
    expect(report.retired).toBeNull();
    expect(report.worktrees.some((wt: { isMain?: boolean }) => wt.isMain)).toBe(true);
    const current = report.worktrees.find((wt: { isCurrent?: boolean }) => wt.isCurrent);
    expect(current).toBeTruthy();
    expect(String(current.recommendation)).toMatch(/preserve/);
  }, 180000);
});
