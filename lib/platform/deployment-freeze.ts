import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Reads the SAME file `scripts/vercel-ignore-build.mjs` (Vercel's Ignored
 * Build Step) reads, so the Deployment Control admin console can never show
 * a freeze state that disagrees with what actually controls builds. There is
 * deliberately no second, parallel freeze mechanism — see
 * scripts/deployment-freeze.json's own "note" field.
 */
export type DeploymentFreezeState = {
  frozen: boolean;
  reason: string | null;
  since: string | null;
  reauthorizeAfter: string | null;
  scope: string | null;
  manualDeploysAllowed: boolean;
  note: string | null;
  /** True when the config file itself could not be read/parsed. */
  configError: string | null;
};

export function readDeploymentFreezeState(): DeploymentFreezeState {
  const configPath = join(process.cwd(), "scripts", "deployment-freeze.json");
  try {
    const raw = readFileSync(configPath, "utf8");
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      frozen: Boolean(parsed.frozen),
      reason: typeof parsed.reason === "string" ? parsed.reason : null,
      since: typeof parsed.since === "string" ? parsed.since : null,
      reauthorizeAfter: typeof parsed.reauthorizeAfter === "string" ? parsed.reauthorizeAfter : null,
      scope: typeof parsed.scope === "string" ? parsed.scope : null,
      manualDeploysAllowed: parsed.manualDeploysAllowed !== false,
      note: typeof parsed.note === "string" ? parsed.note : null,
      configError: null,
    };
  } catch (err) {
    // Same fail-safe stance as the build-step script: an unreadable config
    // reads as frozen, never silently as "not frozen."
    return {
      frozen: true,
      reason: "deployment-freeze.json unreadable — defaulting to frozen for safety",
      since: null,
      reauthorizeAfter: null,
      scope: null,
      manualDeploysAllowed: true,
      note: null,
      configError: err instanceof Error ? err.message : String(err),
    };
  }
}
