// Run with the candidate's Preview environment loaded. Never prints values.
const issues = [];
const env = process.env;
const qaRef = "skqnxyaeimvbyrmdfzvk";
const browserKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
const serverKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();

function keyMatches(key, prefix, role) {
  if (key?.startsWith(prefix) && key.length > prefix.length) return true;
  try {
    const parts = key?.split(".") ?? [];
    if (parts.length !== 3 || parts.some((part) => !part)) return false;
    const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return claims.role === role && claims.ref === qaRef;
  } catch {
    return false;
  }
}

if (env.VERCEL_ENV !== "preview" && env.VERCEL_TARGET_ENV !== "staging" && env.KEBU_PAYMENT_MODE !== "test") issues.push("Use Preview, Staging, or an explicit nonproduction test deployment.");
if (env.VERCEL_ENV === "production" || env.VERCEL_TARGET_ENV === "production") issues.push("Never run the commerce QA gate against production.");
for (const name of ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_URL"]) {
  if (name === "SUPABASE_URL" && !env[name]) continue;
  const url = env[name]?.trim();
  if (url !== `https://${qaRef}.supabase.co` && url !== `https://${qaRef}.supabase.co/`) {
    issues.push(`${name} must point to Kebu QA.`);
  }
}
if (!keyMatches(browserKey, "sb_publishable_", "anon")) {
  issues.push("The browser key must be publishable or a Kebu QA anon JWT.");
}
if (!keyMatches(serverKey, "sb_secret_", "service_role")) {
  issues.push("The server key must be secret or a Kebu QA service-role JWT.");
}
const stripe = env.STRIPE_SECRET_KEY?.trim() ?? "";
const stripeWebhook = env.STRIPE_WEBHOOK_SECRET?.trim() ?? "";
const paystack = env.PAYSTACK_SECRET_KEY?.trim() ?? "";
const testKey = /^sk_test_[A-Za-z0-9]+$/;
const stripeTestKey = /^(?:sk|rk)_test_[A-Za-z0-9]+$/;
if (stripe && !stripeTestKey.test(stripe)) issues.push("Stripe must use a test-mode secret key.");
if (paystack && !testKey.test(paystack)) issues.push("Paystack must use a test-mode secret key.");
if (stripe && !/^whsec_[A-Za-z0-9]+$/.test(stripeWebhook)) {
  issues.push("Stripe requires a Preview webhook signing secret.");
}
if (!(stripeTestKey.test(stripe) && /^whsec_[A-Za-z0-9]+$/.test(stripeWebhook)) && !testKey.test(paystack)) {
  issues.push("Configure at least one complete Stripe or Paystack test rail.");
}
if (process.argv.includes("--code-checkout") && Buffer.byteLength(env.KEBU_CODE_CHECKOUT_SIGNING_KEY ?? "") < 32) {
  issues.push("Code checkout requires a Preview signing key of at least 32 bytes.");
}

if (issues.length) {
  for (const issue of issues) console.error(issue);
  process.exitCode = 1;
} else {
  console.log("Commerce QA configuration shape passed. Verify Supabase key binding, preview protection, provider mode and signed webhook delivery before any test order.");
}
