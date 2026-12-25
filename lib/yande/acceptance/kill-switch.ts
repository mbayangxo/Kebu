/**
 * A real, two-layer safeguard against uncontrolled live-AI spend (queue item #13, §3):
 *
 * 1. An environment-variable hard override (`YANDE_ACCEPTANCE_KILL_SWITCH=1`) — the owner can
 *    stop every future acceptance-suite call across any process just by setting this, without
 *    touching code or redeploying. Checked fresh on every call, not cached, so flipping it
 *    takes effect immediately.
 * 2. An in-process programmatic trip — for the suite's own orchestrator (lib/yande/acceptance/
 *    suite.ts) to stop itself mid-run if something looks wrong (e.g. the budget guard throws
 *    repeatedly), without needing an external env change.
 *
 * Either one tripped is enough to refuse. Resetting the in-process trip never clears the env
 * override — only the owner changing the environment does that, which is deliberate: a
 * process restart must not silently un-trip an owner-set kill switch.
 */

const ENV_VAR = "YANDE_ACCEPTANCE_KILL_SWITCH";

let programmaticallyTripped = false;
let tripReason: string | null = null;

export function envKillSwitchActive(): boolean {
  return process.env[ENV_VAR] === "1" || process.env[ENV_VAR] === "true";
}

export function trip(reason: string): void {
  programmaticallyTripped = true;
  tripReason = reason;
}

export function reset(): void {
  programmaticallyTripped = false;
  tripReason = null;
}

export function isTripped(): boolean {
  return programmaticallyTripped || envKillSwitchActive();
}

export function trippedReason(): string | null {
  if (envKillSwitchActive()) return `Environment kill switch ${ENV_VAR} is set.`;
  return tripReason;
}

export class KillSwitchTrippedError extends Error {
  constructor(reason: string | null) {
    super(`Live-AI acceptance suite kill switch is tripped${reason ? `: ${reason}` : "."}`);
    this.name = "KillSwitchTrippedError";
  }
}

/** Throws if either layer is tripped — call this immediately before every real (non-dry-run)
 * attempt, not just once at suite start, so a mid-run trip stops the very next call. */
export function assertNotTripped(): void {
  if (isTripped()) throw new KillSwitchTrippedError(trippedReason());
}
