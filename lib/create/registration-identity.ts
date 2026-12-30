import "server-only";
import { createHash } from "node:crypto";
import { registrationKey, type RegistrationValues } from "./space-registration";

/**
 * A deterministic identity digest for a registrant, scoped to one
 * event/capability — ledger D26/D27 follow-up. This is what makes a
 * registration submission durable across sessions and devices (the
 * same identifying values always resolve to the same stored row,
 * whichever browser or device presents them) rather than only a
 * per-device secret.
 *
 * Deliberately server-only and never exported from `space-registration`
 * (the shared module client components import): widening who can
 * compute this digest would make it double as a guessable lookup key,
 * which is exactly the property the private, random per-device receipt
 * (computed and checked only in the API route) exists to avoid. Keeping
 * them in separate modules keeps that boundary enforceable by import
 * graph, not just by convention.
 *
 * Generic across any business/event using the registration primitive —
 * `event` is any capability's own free-form scope string, `values` is
 * whatever fields that business configured. Nothing K-Direction-specific.
 */
export function registrationIdentityDigest(event: string, values: RegistrationValues): string {
  return createHash("sha256").update(`${event}|${registrationKey(values)}`).digest("hex");
}
