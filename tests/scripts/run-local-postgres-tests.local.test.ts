import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { resolve, join } from "node:path";

// scripts/run-local-postgres-tests.mjs boots a disposable native PostgreSQL and streams its
// startup log to evidence/3j/native-postgres.log. On a fresh checkout — no evidence/3j
// directory yet — `createWriteStream` does not create missing parent directories, so the
// script used to crash with ENOENT before PostgreSQL ever started. This test reproduces that
// exact fresh-checkout condition and asserts the script now runs to completion.
const nativeRoot = process.env.KEBU_POSTGRES_NATIVE_ROOT;
const hasNativePostgres = !!nativeRoot && existsSync(join(nativeRoot, "bin/postgres")) && existsSync(join(nativeRoot, "bin/initdb"));

describe.skipIf(!hasNativePostgres)("scripts/run-local-postgres-tests.mjs", () => {
  it("creates evidence/3j before writing its log, even when the directory does not exist yet", () => {
    const evidenceDir = resolve("evidence/3j");
    const logPath = join(evidenceDir, "native-postgres.log");
    // Reproduce the fresh-checkout state that originally triggered the ENOENT crash.
    rmSync(evidenceDir, { recursive: true, force: true });
    expect(existsSync(evidenceDir)).toBe(false);

    const fixtureDir = resolve("tests/scripts/.tmp-fixtures");
    const fixturePath = join(fixtureDir, "trivial.test.ts");
    mkdirSync(fixtureDir, { recursive: true });
    writeFileSync(fixturePath, 'import { it, expect } from "vitest";\nit("is a no-op fixture for the native-postgres launcher regression test", () => { expect(1).toBe(1); });\n');

    try {
      const result = spawnSync(process.execPath, ["scripts/run-local-postgres-tests.mjs", "tests/scripts/.tmp-fixtures/trivial.test.ts"], {
        cwd: resolve("."),
        env: process.env,
        encoding: "utf8",
      });

      expect(result.error, String(result.error)).toBeUndefined();
      expect(result.status, `exit ${result.status}\n--- stdout ---\n${result.stdout}\n--- stderr ---\n${result.stderr}`).toBe(0);
      expect(existsSync(logPath)).toBe(true);
      expect(readFileSync(logPath, "utf8").length).toBeGreaterThan(0);
    } finally {
      rmSync(fixtureDir, { recursive: true, force: true });
    }
  }, 60000);
});
