import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";

it("allows local HTTP and records external TCP and HTTPS before connecting", () => {
  const temp = mkdtempSync(join(tmpdir(), "kebu-studio-egress-"));
  try {
    const code = `
      import assert from "node:assert/strict";
      import { once } from "node:events";
      import { readFile } from "node:fs/promises";
      import { createServer, get } from "node:http";
      import { connect } from "node:net";

      const server = createServer((_, response) => response.end("local"));
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      try {
        const page = await fetch("http://127.0.0.1:" + server.address().port);
        assert.equal(await page.text(), "local");
        assert.throws(() => connect(80, "192.0.2.1"), /loopback connections only/);
        assert.throws(() => get("http://provider.example.invalid"), /loopback connections only/);
        await assert.rejects(fetch("https://provider.example.invalid"),
          error => /loopback connections only/.test(error.cause?.message));
        const denials = await readFile(process.env.KEBU_LOCAL_OUTBOUND_DENIAL_FILE, "utf8");
        assert.equal(denials, "Non-loopback socket denied\\n".repeat(3));
      } finally {
        server.closeAllConnections();
        await new Promise(resolve => server.close(resolve));
      }
    `;
    const run = spawnSync(process.execPath, [
      "--import", resolve("scripts/require-loopback.mjs"), "--input-type=module", "--eval", code,
    ], {
      encoding: "utf8",
      env: { NODE_ENV: "test", KEBU_LOCAL_OUTBOUND_DENIAL_FILE: join(temp, "denials") },
      timeout: 10_000,
    });
    expect(run.status, run.error?.message ?? run.stderr).toBe(0);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
