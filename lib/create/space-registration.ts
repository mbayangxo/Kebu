import { z } from "zod";

/**
 * A real, generic registration/ticketing capability (ledger D26's
 * complimentary path) — any business configures its own fields and
 * reads back its own generated confirmation; nothing here is
 * K-Direction-specific. Deliberately no payment/JOKO integration: a paid
 * path is a separate, larger piece, explicitly not attempted here.
 *
 * Built on the same real forms-on-a-3D-screen primitive as D34's
 * business-workflow integration (`lib/create/space-interactions.ts`'s
 * `open-panel` action, `SpaceSection`'s `onPanel`/`panel` props) — this
 * module supplies the data side (fields, values, a real per-registrant
 * confirmation code and seat), not a competing mechanism.
 */
export const registrationFieldSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/i),
  label: z.string().min(1).max(60),
  type: z.enum(["text", "email"]).default("text"),
  required: z.boolean().default(true),
});
export type RegistrationField = z.infer<typeof registrationFieldSchema>;

export type RegistrationValues = Record<string, string>;

function deterministicHash(seed: string, multiplier: number): number {
  let h = 0;
  for (const ch of seed) h = (h * multiplier + ch.charCodeAt(0)) >>> 0;
  return h;
}

/**
 * The canonical, order-independent key string for a set of registration
 * values — the single source of truth every derived identifier (the
 * confirmation code, the seat, and the server-only identity digest in
 * `registration-identity.ts`) is computed from, so "the same registrant"
 * always means the same thing everywhere.
 */
export function registrationKey(values: RegistrationValues): string {
  return Object.keys(values).sort().map((k) => `${k}=${values[k]}`).join("&");
}

/** Display label only. Collisions are possible. Never authorize retrieval or
 * admission with this label. The server issues separate verification IDs. */
export function registrationConfirmationCode(values: RegistrationValues, prefix = "KBU"): string {
  const h = deterministicHash(registrationKey(values), 31);
  return `${prefix}-${(h % 100000).toString().padStart(5, "0")}`;
}

/** Virtual seat decoration only. Physical seating requires reserved inventory. */
export function registrationSeat(values: RegistrationValues, rows = 24, lettersPerRow = "ABCDEF"): string {
  const h = deterministicHash(registrationKey(values), 131);
  const row = 1 + (h % rows);
  const letter = lettersPerRow[Math.floor(h / rows) % lettersPerRow.length];
  return `${row}${letter}`;
}
