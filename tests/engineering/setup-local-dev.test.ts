import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { afterEach, expect, it } from "vitest";

const roots: string[] = [];
const secret = "fixture-private-role-key";
const anon = "fixture-public-local-key";
afterEach(() => roots.splice(0).forEach(root => rmSync(root, { recursive: true, force: true })));

function localSetup(apiUrl: string, injected: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), "kebu-local-setup-"));
  roots.push(root);
  const scripts = join(root, "scripts");
  const bin = join(root, "bin");
  mkdirSync(scripts);
  mkdirSync(bin);
  const script = join(scripts, "setup-local-dev.mjs");
  copyFileSync(resolve("scripts/setup-local-dev.mjs"), script);
  writeFileSync(join(bin, "docker"), "#!/bin/sh\nexit 0\n", { mode: 0o700 });
  writeFileSync(join(bin, "supabase"), '#!/bin/sh\nif [ "$1" = status ]; then printf "%s\\n" "$KEBU_FIXTURE_STATUS"; fi\n', { mode: 0o700 });
  writeFileSync(join(bin, "curl"), '#!/bin/sh\n[ "$*" != "${*#*fixture-public-local-key}" ] && exit 1\nprintf "200"\n', { mode: 0o700 });
  const result = spawnSync(process.execPath, [script, "--env-only"], {
    cwd: root, encoding: "utf8",
    env: {
      PATH: bin + delimiter + process.env.PATH,
      KEBU_FIXTURE_STATUS: JSON.stringify({ API_URL: apiUrl, ANON_KEY: anon, SERVICE_ROLE_KEY: secret }),
      ...injected,
      NODE_ENV: "test",
    },
  });
  return { result, output: result.stdout + result.stderr, envPath: join(root, ".env.local") };
}

it("refuses an exported role key without printing its value", () => {
  const run = localSetup("http://127.0.0.1:54321", { SUPABASE_SERVICE_ROLE_KEY: secret });
  expect(run.result.status).toBe(1);
  expect(run.output).toContain("SUPABASE_SERVICE_ROLE_KEY is already exported");
  expect(run.output).not.toContain(secret);
  expect(existsSync(run.envPath)).toBe(false);
});

it("rejects a hosted status response without disclosing its credentials", () => {
  const run = localSetup("https://example.invalid");
  expect(run.result.status).toBe(1);
  expect(run.output).not.toContain(secret);
  expect(run.output).not.toContain(anon);
  expect(existsSync(run.envPath)).toBe(false);
});

it("writes loopback settings to an owner-only file", () => {
  const run = localSetup("http://127.0.0.1:54321");
  expect(run.result.status).toBe(0);
  expect(statSync(run.envPath).mode & 0o777).toBe(0o600);
  expect(readFileSync(run.envPath, "utf8")).toContain(`SUPABASE_SERVICE_ROLE_KEY=${secret}`);
  expect(run.output).not.toContain(secret);
  expect(run.output).not.toContain(anon);
  expect(run.output).toContain("OK  GoTrue (Auth) health");
});
