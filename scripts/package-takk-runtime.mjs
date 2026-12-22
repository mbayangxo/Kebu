import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { resolve } from "node:path";

// Build from an independently configured QA workspace. The artifact's public
// environment is compiled in; never package it with production public settings.
const backend = process.env.NEXT_PUBLIC_SUPABASE_URL;
const allowedBackend = process.env.KEBU_TAKK_QA_BACKEND_ORIGIN;
if (!backend || !allowedBackend || backend !== allowedBackend || process.env.VERCEL_ENV === "production") {
  throw new Error("Set the QA backend URL and matching KEBU_TAKK_QA_BACKEND_ORIGIN before packaging.");
}
const url = new URL(backend);
const loopback = url.protocol === "http:" && ["127.0.0.1", "localhost"].includes(url.hostname);
if (!(url.protocol === "https:" || loopback) || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
  throw new Error("Use an HTTPS QA backend origin (HTTP is limited to loopback).");
}

// Next output assets live in separate directories and need to travel together.
const artifact = resolve(".next/standalone");
rmSync(artifact, { recursive: true, force: true });
const result = spawnSync(process.execPath, [resolve("node_modules/next/dist/bin/next"), "build"], {
  stdio: "inherit", env: { ...process.env, KEBU_STANDALONE: "1" },
});
if (result.status !== 0 || !existsSync(resolve(artifact, "server.js"))) {
  rmSync(artifact, { recursive: true, force: true });
  throw new Error("No verified standalone server artifact was built.");
}
// Never ship Next's copied dotenv files or local Vercel metadata.
for (const name of [".env", ".env.local", ".env.production", ".env.production.local", ".vercel"]) {
  rmSync(resolve(artifact, name), { recursive: true, force: true });
}
mkdirSync(resolve(artifact, ".next"), { recursive: true });
cpSync(resolve(".next/static"), resolve(artifact, ".next/static"), { recursive: true });
cpSync(resolve("public"), resolve(artifact, "public"), { recursive: true });
console.log("Standalone QA artifact: .next/standalone. Supply the QA environment at runtime and start server.js behind TAKK's private HTTPS proxy.");
