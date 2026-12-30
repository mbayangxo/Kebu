import { afterEach, describe, expect, it } from "vitest";
import { assertNotTripped, envKillSwitchActive, isTripped, KillSwitchTrippedError, reset, trip, trippedReason } from "@/lib/yande/acceptance/kill-switch";

const ENV_VAR = "YANDE_ACCEPTANCE_KILL_SWITCH";
const original = process.env[ENV_VAR];

afterEach(() => {
  reset();
  if (original === undefined) delete process.env[ENV_VAR];
  else process.env[ENV_VAR] = original;
});

describe("kill switch", () => {
  it("is clear by default", () => {
    expect(isTripped()).toBe(false);
    expect(() => assertNotTripped()).not.toThrow();
  });

  it("a programmatic trip is observed immediately and names the real reason", () => {
    trip("budget guard threw repeatedly");
    expect(isTripped()).toBe(true);
    expect(trippedReason()).toBe("budget guard threw repeatedly");
    expect(() => assertNotTripped()).toThrow(KillSwitchTrippedError);
  });

  it("reset() clears a programmatic trip", () => {
    trip("test");
    reset();
    expect(isTripped()).toBe(false);
  });

  it("the environment override trips it regardless of the in-process state, and reset() cannot clear it", () => {
    process.env[ENV_VAR] = "1";
    expect(envKillSwitchActive()).toBe(true);
    expect(isTripped()).toBe(true);
    reset();
    expect(isTripped()).toBe(true); // env override survives an in-process reset — deliberate
  });

  it("accepts '1' or 'true' for the env override, nothing else", () => {
    process.env[ENV_VAR] = "yes";
    expect(envKillSwitchActive()).toBe(false);
    process.env[ENV_VAR] = "true";
    expect(envKillSwitchActive()).toBe(true);
  });

  it("the thrown error names which layer tripped it", () => {
    process.env[ENV_VAR] = "1";
    try {
      assertNotTripped();
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(KillSwitchTrippedError);
      expect((error as Error).message).toMatch(/environment kill switch/i);
    }
  });
});
