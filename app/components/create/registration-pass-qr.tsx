"use client";
import { QRCodeSVG } from "qrcode.react";

/**
 * A generic QR code for physical-event verification of any registration
 * pass (ledger D26/D27 follow-up — "a QR code on the pass for physical-
 * event verification. Nothing exists anywhere in the codebase yet").
 * Not K-Direction-specific: any business using the registration
 * primitive can render this next to its own generated pass.
 *
 * Encodes a link to the real verification page
 * (app/verify/[event]/[receipt]/page.tsx), which looks the pass up the
 * same way its own "reopen last pass" flow already does. `receipt` is
 * the same private, per-device secret the pass already holds — printing
 * it as a scannable code is the same real-world convention as any
 * physical boarding pass's own barcode (a bearer record locator), not a
 * new exposure: the secret already left the browser in the original
 * registration request, and was only ever meant to be hidden from OTHER
 * visitors, never from the registrant's own pass.
 */
export function RegistrationPassQR({ event, receipt, size = 96 }: { event: string; receipt: string; size?: number }) {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const url = `${origin}/verify/${encodeURIComponent(event)}/${encodeURIComponent(receipt)}`;
  return (
    <div className="kebu-pass-qr">
      <QRCodeSVG value={url} size={size} level="M" />
      <small>Scan to verify</small>
    </div>
  );
}
