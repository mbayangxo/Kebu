import Stripe from "stripe";
import { afterEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/opportunity/admin", () => ({ createServiceClient: () => ({ rpc }) }));
import { POST } from "@/app/api/webhooks/yanmay-stripe/route";

const tenant = "33400000-0000-4000-8000-000000000023";
const checkout = "33400000-0000-4000-8000-000000000028";
const secret = "whsec_fixture";
const stripe = new Stripe("sk_test_fixture");

function send(overrides = {}, signingSecret = secret) {
  vi.stubEnv("YANMAY_STRIPE_TEST_SECRET_KEY", "sk_test_fixture");
  vi.stubEnv("YANMAY_STRIPE_WEBHOOK_SECRET", secret);
  vi.stubEnv("YANMAY_CHECKOUT_ORIGIN", "https://preview.example.com");
  vi.stubEnv("YANMAY_QA_BUSINESS_ID", tenant);
  vi.stubEnv("YANMAY_QA_SUPABASE_URL", "https://qa.example.com");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://qa.example.com");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "fixture");
  const payload = JSON.stringify({
    type: "checkout.session.completed", livemode: false,
    data: { object: {
      livemode: false, mode: "payment", payment_status: "paid", currency: "usd",
      client_reference_id: checkout, metadata: { source: "yanmay_retail_qa", tenant },
      amount_total: 1088, payment_intent: "pi_fixture", ...overrides,
    } },
  });
  const signature = stripe.webhooks.generateTestHeaderString({ payload, secret: signingSecret });
  return POST(new Request("https://preview.example.com/api/webhooks/yanmay-stripe", {
    method: "POST", body: payload, headers: { "stripe-signature": signature },
  }));
}

afterEach(() => {
  vi.unstubAllEnvs();
  rpc.mockReset();
});

describe("YANMAY Stripe checkout webhook", () => {
  it("sends only verified paid sandbox events to settlement", async () => {
    rpc.mockResolvedValue({ data: true });
    expect((await send()).status).toBe(204);
    expect(rpc).toHaveBeenCalledWith("retail_record_stripe_payment", {
      tenant, checkout, reference: "pi_fixture", cents: 1088,
    });
  });

  it("rejects invalid signatures and ignores unpaid or live sessions", async () => {
    expect((await send({}, "wrong-secret")).status).toBe(400);
    expect((await send({ payment_status: "unpaid" })).status).toBe(204);
    expect((await send({ livemode: true })).status).toBe(204);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("signals transient failures to allow delivery retries", async () => {
    rpc.mockResolvedValue({ error: { code: "connection_failure" } });
    expect((await send()).status).toBe(503);
  });
});
