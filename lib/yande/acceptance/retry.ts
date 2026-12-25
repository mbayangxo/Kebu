/**
 * Bounded retry with backoff for the live-AI acceptance suite (queue item #13, §3): "no
 * unbounded retry loop against a paid API; a fixed, small retry count with backoff, then a
 * clean failure." Generic over any async function — this module never imports the Yandé
 * gateway or any provider, so it cannot itself make a live call; it only wraps one the caller
 * supplies.
 */

export type RetryOptions = {
  /** Total attempts including the first — not "retries on top of" the first, to avoid the
   * classic off-by-one where "3 retries" quietly means 4 real calls. */
  maxAttempts: number;
  baseDelayMs: number;
  /** Injectable for tests — real callers never need to pass this. */
  sleep?: (ms: number) => Promise<void>;
  /** Decides whether a given error is worth retrying at all (e.g. a 429/503 is, a validation
   * error on the caller's own input never is). Defaults to "retry everything" — the caller
   * should narrow this for a real provider's real error shapes once one is wired in. */
  isRetryable?: (error: unknown) => boolean;
};

export class RetryExhaustedError extends Error {
  constructor(
    public readonly attempts: number,
    public readonly lastError: unknown,
  ) {
    super(`Gave up after ${attempts} attempt(s). Last error: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
    this.name = "RetryExhaustedError";
  }
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Exponential backoff: baseDelayMs, then ×2, ×4, ... — real, bounded, never infinite. */
export async function withBoundedRetry<T>(fn: () => Promise<T>, opts: RetryOptions): Promise<T> {
  if (opts.maxAttempts < 1) throw new Error("maxAttempts must be at least 1.");
  const sleep = opts.sleep ?? defaultSleep;
  const isRetryable = opts.isRetryable ?? (() => true);
  let lastError: unknown;
  let attemptsMade = 0;
  for (let attempt = 1; attempt <= opts.maxAttempts; attempt++) {
    attemptsMade = attempt;
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const isLastAttempt = attempt === opts.maxAttempts;
      if (isLastAttempt || !isRetryable(error)) break;
      await sleep(opts.baseDelayMs * 2 ** (attempt - 1));
    }
  }
  throw new RetryExhaustedError(attemptsMade, lastError);
}
