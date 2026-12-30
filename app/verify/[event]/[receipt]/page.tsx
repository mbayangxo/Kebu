import { createHash } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { registrationConfirmationCode, registrationSeat, type RegistrationValues } from "@/lib/create/space-registration";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ event: string; receipt: string }> };

const EVENT_RE = /^[a-z0-9][a-z0-9-]{0,79}$/i;
const RECEIPT_RE = /^[0-9a-f-]{32,36}$/i;

/**
 * Generic, real physical-event verification page (ledger D26/D27
 * follow-up — "a QR code on the pass for physical-event verification.
 * Nothing exists anywhere in the codebase yet"). Not K-Direction-
 * specific: works for any `event` scope this registration primitive is
 * used for, looked up the same way the pass's own "reopen" flow already
 * does.
 *
 * Scanning the pass's QR code (app/components/create/registration-pass-qr.tsx)
 * opens this URL directly — staff read "Valid"/the registrant's own
 * submitted fields on the page itself, no app, login or extra API call
 * needed. The real secret (the raw receipt) still never appears
 * anywhere except this URL and the registrant's own device/pass —
 * unchanged from the already-audited design, just given a second real
 * use (verification) in addition to "reopen".
 */
export default async function VerifyRegistrationPage({ params }: Params) {
  const { event, receipt } = await params;
  const shapeOk = EVENT_RE.test(event) && RECEIPT_RE.test(receipt);

  let values: RegistrationValues | null = null;
  let unavailable = false;
  if (shapeOk) {
    try {
      const db = createAdminClient();
      const receiptDigest = createHash("sha256").update(receipt).digest("hex");
      const { data: link } = await db
        .from("complimentary_registration_receipts")
        .select("registration_id")
        .match({ event_key: event, receipt_digest: receiptDigest })
        .maybeSingle();
      if (link) {
        const { data: reg } = await db
          .from("complimentary_registrations")
          .select("answers")
          .eq("id", link.registration_id)
          .maybeSingle();
        if (reg) values = reg.answers as RegistrationValues;
      }
    } catch {
      unavailable = true;
    }
  }

  if (unavailable) {
    return (
      <main style={{ fontFamily: "system-ui, sans-serif", padding: "48px 24px", textAlign: "center" }}>
        <h1>Verification unavailable</h1>
        <p>Could not reach the registration desk. Please retry.</p>
      </main>
    );
  }

  if (!values) {
    return (
      <main style={{ fontFamily: "system-ui, sans-serif", padding: "48px 24px", textAlign: "center" }}>
        <h1 style={{ color: "#b91c1c" }}>Pass not found</h1>
        <p>This code does not match a registered pass for this event.</p>
      </main>
    );
  }

  const code = registrationConfirmationCode(values);
  const seat = registrationSeat(values);
  const name = typeof values.name === "string" ? values.name : null;

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", padding: "48px 24px", textAlign: "center" }}>
      <h1 style={{ color: "#15803d" }}>Valid pass</h1>
      {name && <p style={{ fontSize: 28, fontWeight: 700, margin: "8px 0" }}>{name}</p>}
      <p>
        Confirmation {code} · Seat {seat}
      </p>
      <dl style={{ display: "inline-grid", gap: "4px 16px", gridTemplateColumns: "auto auto", textAlign: "left", marginTop: 24 }}>
        {Object.entries(values)
          .filter(([key]) => key !== "name")
          .map(([key, value]) => (
            <div key={key} style={{ display: "contents" }}>
              <dt style={{ opacity: 0.7, textTransform: "capitalize" }}>{key}</dt>
              <dd>{value}</dd>
            </div>
          ))}
      </dl>
    </main>
  );
}
