import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Real coverage for ledger D26/D27's "optional email delivery of the
 * pass" follow-up. Mirrors how lib/shop/checkout-email-otp.ts's own
 * convention is tested: never fakes a send — reports a clear, honest
 * { ok: false } when RESEND_API_KEY / a from address are not
 * configured (the real state of this sandbox), and only calls the
 * shared sendCampaignEmail primitive when they are.
 */
type CampaignEmailArgs = { to: string; from: string; subject: string; html: string; text?: string; idempotencyKey?: string };
const sendCampaignEmail = vi.fn(async (args: CampaignEmailArgs) => Boolean(args) && true);
vi.mock("@/lib/email/send-campaign", () => ({ sendCampaignEmail: (args: CampaignEmailArgs) => sendCampaignEmail(args) }));

afterEach(() => {
  vi.unstubAllEnvs();
  sendCampaignEmail.mockClear();
});

describe("sendRegistrationPassEmail", () => {
  it("never fakes a send: reports ok:false with a clear reason when RESEND_API_KEY is not configured", async () => {
    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("RESEND_FROM_EMAIL", "");
    vi.stubEnv("NOTIFY_FROM_EMAIL", "");
    vi.stubEnv("EMAIL_FROM", "");
    const { sendRegistrationPassEmail } = await import("@/lib/create/registration-email");
    const result = await sendRegistrationPassEmail({
      to: "erin@example.com",
      event: "kd001",
      confirmationCode: "KBU-00001",
      values: { name: "Erin" },
    });
    expect(result).toEqual({ ok: false, error: expect.stringContaining("not configured") });
    expect(sendCampaignEmail).not.toHaveBeenCalled();
  });

  it("sends a real, generic email (not a fixed {name} shape) rendering whatever fields the registrant actually submitted, once configured", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM_EMAIL", "events@example.com");
    const { sendRegistrationPassEmail } = await import("@/lib/create/registration-email");
    const result = await sendRegistrationPassEmail({
      to: "erin@example.com",
      event: "kd001",
      confirmationCode: "KBU-00001",
      values: { name: "Erin", email: "erin@example.com", table: "12" },
    });
    expect(result).toEqual({ ok: true });
    expect(sendCampaignEmail).toHaveBeenCalledTimes(1);
    const call = sendCampaignEmail.mock.calls[0]![0];
    expect(call.to).toBe("erin@example.com");
    expect(call.from).toBe("events@example.com");
    // The registrant's own `email` field is never repeated back into the
    // body (it's the delivery address, not a field to display), but any
    // OTHER field they configured — here "table" — is a generic business
    // could configure something this module has never heard of.
    expect(call.text).toContain("table: 12");
    expect(call.text).not.toContain("email: erin@example.com");
    expect(call.html).toContain("KBU-00001");
  });

  it("reports ok:false when the underlying send genuinely fails, without throwing", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM_EMAIL", "events@example.com");
    sendCampaignEmail.mockResolvedValueOnce(false);
    const { sendRegistrationPassEmail } = await import("@/lib/create/registration-email");
    const result = await sendRegistrationPassEmail({
      to: "erin@example.com",
      event: "kd001",
      confirmationCode: "KBU-00001",
      values: { name: "Erin" },
    });
    expect(result.ok).toBe(false);
  });
});
