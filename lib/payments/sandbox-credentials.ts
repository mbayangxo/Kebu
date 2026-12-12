export function paymentsRequireSandbox(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.KEBU_PAYMENT_MODE === "test" || env.VERCEL_ENV === "preview" || env.VERCEL_TARGET_ENV === "staging";
}

/** Apply the same rule at checkout, webhook verification and Paystack transfers. */
export function paymentSecret(value: string | undefined, provider: "stripe" | "paystack", env: NodeJS.ProcessEnv = process.env): string | null {
  const key = value?.trim();
  if (!key) return null;
  if (!paymentsRequireSandbox(env)) return key;
  const testKey = provider === "stripe" ? /^(?:sk|rk)_test_[A-Za-z0-9]+$/ : /^sk_test_[A-Za-z0-9]+$/;
  return testKey.test(key) ? key : null;
}
