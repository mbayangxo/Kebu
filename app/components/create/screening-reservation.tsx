"use client";
import { RegistrationGate, GeneratedPassDownload } from "./registration-gate";
import type { RegistrationField, RegistrationValues } from "@/lib/create/space-registration";

const fields: RegistrationField[] = [{ id: "name", label: "Your name", type: "text", required: true }];

/**
 * A real screening's reservations are scoped by WHICH film is showing,
 * not one shared bucket — reserving a seat for Film A and Film B are
 * genuinely two different registrations (and, before D26's cross-
 * session dedup follow-up, could have been deduped together
 * incorrectly). Derived from the film's own title since the TV room's
 * channel list has no other stable per-film identifier.
 */
export function screeningEventKey(film: string): string {
  const slug = film
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `ndaoan-screening-${slug || "film"}`;
}

/**
 * NDAOAN House's own thin configuration of the shared, generic
 * `RegistrationGate` (ledger D26/D27 — proves the primitive generic by
 * actual reuse at a SECOND real site, not only K-Direction's cabin).
 */
export function ScreeningReservation({
  film,
  onPass,
}: {
  film: string;
  onPass: (values: RegistrationValues, verification: string) => void;
}) {
  const event = screeningEventKey(film);
  return (
    <RegistrationGate
      event={event}
      fields={fields}
      storageKey={`kebu.${event}.receipt`}
      submitLabel="Reserve my seat"
      reopenLabel="Reopen my ticket"
      onPass={onPass}
    />
  );
}

export function ScreeningPassDownload({ name, film }: { name: string; film: string }) {
  return (
    <GeneratedPassDownload
      label="Download ticket PDF"
      build={async () => {
        const [{ downloadGeneratedPass }, { registrationConfirmationCode, registrationSeat }] = await Promise.all([
          import("@/lib/create/boarding-pass-pdf"),
          import("@/lib/create/space-registration"),
        ]);
        const values = { name, film };
        const code = registrationConfirmationCode(values);
        await downloadGeneratedPass({
          brandLine: "NDAOAN HOUSE     /     SCREENING TICKET",
          name,
          fields: [
            { label: "FILM", value: film },
            { label: "SEAT", value: registrationSeat(values) },
            { label: "REFERENCE", value: code },
          ],
          footer: "Advance screening · Doors open 30 minutes before showtime",
          pdfTitle: "NDAOAN House · Screening · " + code,
          filenamePrefix: "NDAOAN",
          code,
        });
      }}
    />
  );
}
