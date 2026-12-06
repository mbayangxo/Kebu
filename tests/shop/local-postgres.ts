import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, rmSync, chownSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";

/**
 * Tests only: private fresh cluster, TCP loopback, no hosted credentials.
 *
 * `initdb`/`postgres` refuse to run as root (they must own the data
 * directory's files and root ownership would make every file "owned by
 * everyone"), which is also why the `postgres` server process underneath
 * most package managers always runs as its own dedicated user. A root-based
 * sandbox/CI container — this one included — hits that refusal on every
 * call. `scripts/run-local-postgres-tests.mjs` already established the
 * fix for this exact situation: when running as root, drop to the
 * unprivileged `nobody` identity (65534:65534) for both processes. `initdb`
 * also insists on actually *owning* the data directory (it chmod 0700s it
 * as its first safety action, which only the owner may do) — a plain
 * world-writable permission from the still-root-owned mkdtemp directory is
 * not enough, so the directory is chown'd to that identity too. Behavior
 * for a non-root caller is unchanged.
 */
export async function startCartPostgres(bin: string) {
  const data = mkdtempSync(join(tmpdir(), "kebu-cart-db-"));
  const identity = process.getuid?.() === 0 ? { uid: 65534, gid: 65534 } : undefined;
  if (identity) chownSync(data, identity.uid, identity.gid);
  const port = await new Promise<number>((resolve, reject) => {
    const server = createServer(); server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") return reject(new Error("No TCP port"));
      server.close(() => resolve(address.port));
    });
  });
  execFileSync(join(bin, "initdb"), ["-D", data, "-A", "trust", "-U", "postgres", "--no-locale", "-E", "UTF8"], { stdio: "pipe", ...identity });
  const child = spawn(join(bin, "postgres"), ["-D", data, "-h", "127.0.0.1", "-p", String(port), "-c", "unix_socket_directories="], { stdio: ["ignore", "pipe", "pipe"], ...identity });
  let logs = "";
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { child.kill("SIGTERM"); reject(new Error(`Postgres startup timed out: ${logs}`)); }, 10000);
    child.on("error", error => { clearTimeout(timer); reject(error); });
    child.on("exit", code => { clearTimeout(timer); reject(new Error(`Postgres exited ${code}: ${logs}`)); });
    child.stderr.on("data", chunk => {
      logs += String(chunk);
      if (logs.includes("ready to accept connections")) { clearTimeout(timer); resolve(); }
    });
  });
  return {
    url: `postgres://postgres@127.0.0.1:${port}/postgres`,
    stop: async () => {
      await new Promise<void>(resolve => { child.once("exit", () => resolve()); child.kill("SIGTERM"); });
      rmSync(data, { recursive: true, force: true });
    },
  };
}
