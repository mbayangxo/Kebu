import { describe, expect, it, vi } from "vitest";
import { RetryExhaustedError, withBoundedRetry } from "@/lib/yande/acceptance/retry";

const noSleep = async () => undefined;

describe("withBoundedRetry", () => {
  it("returns the result on the first success without retrying", async () => {
    const fn = vi.fn().mockResolvedValue("ok");
    const result = await withBoundedRetry(fn, { maxAttempts: 3, baseDelayMs: 1, sleep: noSleep });
    expect(result).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("retries up to maxAttempts total — not maxAttempts additional retries on top of the first call", async () => {
    const fn = vi.fn().mockRejectedValue(new Error("fail"));
    await expect(withBoundedRetry(fn, { maxAttempts: 3, baseDelayMs: 1, sleep: noSleep })).rejects.toThrow(RetryExhaustedError);
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("succeeds on a later attempt after earlier failures, never exceeding maxAttempts", async () => {
    const fn = vi.fn().mockRejectedValueOnce(new Error("1")).mockRejectedValueOnce(new Error("2")).mockResolvedValueOnce("ok");
    const result = await withBoundedRetry(fn, { maxAttempts: 5, baseDelayMs: 1, sleep: noSleep });
    expect(result).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("never retries when isRetryable says no — a validation error on bad input shouldn't burn a paid retry", async () => {
    const fn = vi.fn().mockRejectedValue(new Error("bad input"));
    await expect(
      withBoundedRetry(fn, { maxAttempts: 5, baseDelayMs: 1, sleep: noSleep, isRetryable: () => false }),
    ).rejects.toThrow(RetryExhaustedError);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("backs off exponentially — delay doubles each retry", async () => {
    const fn = vi.fn().mockRejectedValue(new Error("fail"));
    const delays: number[] = [];
    await expect(
      withBoundedRetry(fn, { maxAttempts: 4, baseDelayMs: 100, sleep: async (ms) => { delays.push(ms); } }),
    ).rejects.toThrow();
    expect(delays).toEqual([100, 200, 400]);
  });

  it("rejects a maxAttempts below 1 before ever calling fn", async () => {
    const fn = vi.fn();
    await expect(withBoundedRetry(fn, { maxAttempts: 0, baseDelayMs: 1 })).rejects.toThrow(/maxAttempts/);
    expect(fn).not.toHaveBeenCalled();
  });

  it("the thrown error reports the real number of attempts actually made and the last real error", async () => {
    const fn = vi.fn().mockRejectedValue(new Error("real reason"));
    try {
      await withBoundedRetry(fn, { maxAttempts: 2, baseDelayMs: 1, sleep: noSleep });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(RetryExhaustedError);
      const e = error as RetryExhaustedError;
      expect(e.attempts).toBe(2);
      expect(e.lastError).toBeInstanceOf(Error);
      expect((e.lastError as Error).message).toBe("real reason");
    }
  });
});
