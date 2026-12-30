import { sendCampaignEmail } from "@/lib/email/send-campaign";
import type { RegistrationValues } from "./space-registration";

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Optional email delivery of a generated registration confirmation
 * (ledger D26/D27 follow-up — "optional email delivery of the pass. Not
 * built at all" is the gap this closes).
 *
 * Generic across any business/event using the registration primitive:
 * it renders whatever fields that business actually configured (not a
 * fixed {name} shape), keyed off nothing more specific than "does this
 * registrant have an `email` field" — never K-Direction-specific.
 * K-Direction's own cabin flow configures a name-only field and so never
 * triggers this path at all, which is the intended, genuinely optional
 * behaviour, not an oversight.
 *
 * Never fakes a send: mirrors lib/shop/checkout-email-otp.ts's
 * sendCheckoutOtpEmail convention of returning { ok: false } with a
 * clear reason when RESEND_API_KEY / a verified from-address are not
 * configured, which is the real, honest state of this sandbox.
 */
export async function sendRegistrationPassEmail(opts: {
  to: string;
  event: string;
  confirmationCode: string;
  values: RegistrationValues;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const from =
    process.env.RESEND_FROM_EMAIL?.trim() ||
    process.env.NOTIFY_FROM_EMAIL?.trim() ||
    process.env.EMAIL_FROM?.trim() ||
    "";
  if (!process.env.RESEND_API_KEY || !from) {
    return { ok: false, error: "Email delivery is not configured (RESEND_API_KEY / from address)." };
  }

  const rows = Object.entries(opts.values).filter(([key]) => key !== "email");
  const subject = `Your confirmation — ${opts.confirmationCode}`;
  const text = [`Confirmation: ${opts.confirmationCode}`, ...rows.map(([key, value]) => `${key}: ${value}`)].join(
    "\n",
  );
  const html = `<p>Your confirmation code:</p>
<p style="font-size:24px;font-weight:700;letter-spacing:0.1em">${escapeHtml(opts.confirmationCode)}</p>
<table>${rows
    .map(
      ([key, value]) =>
        `<tr><td style="opacity:0.7;padding-right:12px">${escapeHtml(key)}</td><td>${escapeHtml(value)}</td></tr>`,
    )
    .join("")}</table>`;

  const sent = await sendCampaignEmail({
    to: opts.to,
    from,
    subject,
    html,
    text,
    idempotencyKey: `registration-${opts.event}-${opts.confirmationCode}`,
  });
  if (!sent) return { ok: false, error: "Could not send the confirmation email. Try again." };
  return { ok: true };
}
