/**
 * Per-task cost estimates for the live-AI acceptance suite (queue item #13, §3). Deliberately
 * does NOT ship a hardcoded dollar-per-token price for any model: this codebase has no
 * verified-current Anthropic pricing for "claude-sonnet-5-5" to draw from, and a fabricated
 * number would be exactly the kind of fake-functionality this platform's own standing rules
 * forbid, just dressed up as a dollar figure instead of a feature. Pricing must be supplied
 * explicitly — by the owner, from the provider's own current published rate — before a call to
 * this module can ever report a dollar estimate. Without it, the estimate honestly reports
 * "pricing not configured" rather than a number nobody verified.
 */

export type ModelPricing = {
  /** USD per 1,000,000 input tokens. */
  inputPerMillionUsd: number;
  /** USD per 1,000,000 output tokens. */
  outputPerMillionUsd: number;
};

export type TokenEstimate = {
  /** A real, representative sample call's input token count for this task — measured from an
   * actual prior call where available, not guessed. */
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
};

export type CostEstimate =
  | { priced: true; estimatedUsd: number; inputUsd: number; outputUsd: number }
  | { priced: false; reason: string };

/**
 * A real, bounded registry the owner (or whoever is authorized to configure the acceptance
 * suite) fills in with the provider's own current published rate before trusting a dollar
 * estimate. Starts empty on purpose.
 */
const configuredPricing = new Map<string, ModelPricing>();

export function configureModelPricing(model: string, pricing: ModelPricing): void {
  if (pricing.inputPerMillionUsd < 0 || pricing.outputPerMillionUsd < 0) {
    throw new Error("Model pricing cannot be negative.");
  }
  configuredPricing.set(model, pricing);
}

export function clearConfiguredPricing(): void {
  configuredPricing.clear();
}

export function getConfiguredPricing(model: string): ModelPricing | null {
  return configuredPricing.get(model) ?? null;
}

/** Real arithmetic over a real token estimate and a real, explicitly-configured price — never
 * a made-up number. Reports honestly when pricing has not been configured for this model. */
export function estimateCost(model: string, tokens: TokenEstimate): CostEstimate {
  const pricing = configuredPricing.get(model);
  if (!pricing) {
    return { priced: false, reason: `No pricing configured for model "${model}" — confirm the provider's current published rate, then call configureModelPricing(), before trusting a dollar estimate.` };
  }
  const inputUsd = (tokens.estimatedInputTokens / 1_000_000) * pricing.inputPerMillionUsd;
  const outputUsd = (tokens.estimatedOutputTokens / 1_000_000) * pricing.outputPerMillionUsd;
  return { priced: true, estimatedUsd: inputUsd + outputUsd, inputUsd, outputUsd };
}
