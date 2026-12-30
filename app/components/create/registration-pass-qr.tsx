"use client";
import { QRCodeSVG } from "qrcode.react";

export function RegistrationPassQR({ event, verification, size = 96 }: {
  event: string;
  verification: string;
  size?: number;
}) {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const query = new URLSearchParams({ event, verify: verification });
  return (
    <div className="kebu-pass-qr">
      <QRCodeSVG value={`${origin}/api/create/registrations?${query}`} size={size} level="M" />
      <small>Scan to verify</small>
    </div>
  );
}
