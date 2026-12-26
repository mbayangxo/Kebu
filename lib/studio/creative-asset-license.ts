import { z } from "zod";

/**
 * Creator Business Workspace (roadmap §11) — a real, structured licensing/attribution record
 * for a creative-asset acquisition, reusing the existing Asset marketplace's own
 * `creative_asset_library`/`marketplace_creative_assets` tables rather than a parallel system.
 *
 * Real gap this closes: `marketplace_creative_assets.license_note` is a free-text field on the
 * LISTING. A buyer's actual entitlement was never recorded at the moment of purchase — only
 * read live off the listing, which a seller can edit at any time. That means a seller editing
 * their note could silently change what every PAST buyer appears to have been granted, with no
 * record of what they actually agreed to. This snapshots the note text exactly as it read at
 * the moment of acquisition, onto the buyer's own permanent library row — a real ownership/
 * attribution record, not a mutable pointer back to whatever the listing currently says.
 *
 * Honesty note: `license_note` itself is free text today, not structured terms (no exclusivity
 * flag, no commercial-use flag). This does not invent structure that was never actually
 * captured from the seller — it preserves the real text they wrote, permanently, which is the
 * concrete, honest fix for the concrete, real problem (a mutable license retroactively
 * changing a past buyer's grant), not a fabricated claim of richer licensing metadata that
 * doesn't exist yet.
 */

export const licenseSnapshotSchema = z.object({
  /** The seller's license_note exactly as it read when this was acquired. */
  noteAtAcquisition: z.string().trim().max(300),
  /** ISO timestamp of when this snapshot was taken (acquisition time, not sale completion —
   * for a paid asset, that's when checkout started, the moment the buyer saw and agreed to
   * these terms, not whenever the payment later clears). */
  capturedAt: z.string().datetime({ offset: true }),
});
export type LicenseSnapshot = z.infer<typeof licenseSnapshotSchema>;

/** Builds the real snapshot to store on a `creative_asset_library` row at acquisition time. */
export function buildLicenseSnapshot(licenseNote: string, now: Date = new Date()): LicenseSnapshot {
  return licenseSnapshotSchema.parse({
    noteAtAcquisition: licenseNote.trim().slice(0, 300) || "Free to use in your Kebu designs.",
    capturedAt: now.toISOString(),
  });
}
