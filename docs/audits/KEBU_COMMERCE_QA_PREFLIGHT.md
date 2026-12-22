# Kebu private commerce QA preflight

Run `node scripts/check-commerce-qa-env.mjs` with the exact candidate's branch-scoped Vercel Preview environment loaded through an approved runner. Add `--code-checkout` when testing a Kebu Code app's checkout. The check prints configuration issues without printing values. It refuses non-Preview environments, non-QA Supabase URLs, mismatched legacy Supabase roles/project claims, and live or incomplete card-provider configuration. Modern Supabase keys are opaque; a passing result checks their format only, not project binding.

Before a test purchase, verify the exact deployment commit, anonymous preview denial, the candidate's ability to authenticate and reach QA with both Supabase clients, and test-provider mode and signed webhook delivery. Use a dedicated disposable QA merchant and test stock. Verify store closed/open behavior, recover after disconnect, compare expected tax and total to the provider, confirm that retries preserve a single order, then match a provider-confirmed refund to Kebu and the seller balance. The existing admin refund route records a refund made at the provider; it does not send it.

Keep the isolated reconciliation branch's automatic deployment disabled until its Preview configuration is reviewed. Do not change shared Preview variables, production, DNS, or payment mode to satisfy this check.
