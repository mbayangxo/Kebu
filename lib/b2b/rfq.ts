import { z } from "zod";

/** Askaan B2B request-for-quote (RFQ) — negotiation on top of the B2B directory.
 * Not Exchange (narrower, software-only, no counter-offer rounds — see
 * docs/product/KEBU-ASKAAN-EXCHANGE-RELATIONSHIP.md). */

const brief = z.object({
  mode: z.enum(["White label", "Private label", "Custom manufacturing", "Co-packing", "Packaging only"]),
  specification: z.string().trim().min(5).max(400),
  packaging: z.string().trim().min(5).max(300),
  sample: z.boolean(),
  proof: z.boolean(),
  negotiateMinimum: z.boolean(),
}).strict();

export const createRfqSchema = z.object({
  buyerBusinessId: z.string().uuid(),
  sellerKebuId: z.string().trim().min(1).max(100),
  manufacturing: brief.optional(),
  product: z.string().trim().min(2).max(160),
  quantity: z.number().int().positive().max(1_000_000_000),
  unit: z.string().trim().max(40).optional().or(z.literal("")),
  targetPriceMinor: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  currency: z
    .string()
    .trim()
    .length(3)
    .default("XOF")
    .transform((v) => v.toUpperCase()),
  terms: z.string().trim().min(10).max(2000),
  note: z.string().trim().max(1000).optional().or(z.literal("")),
}).transform(({ manufacturing: m, ...request }) => {
  if (!m) return request;
  // The first offer remains readable in the existing RFQ history, including older clients.
  const terms = [
    m.mode,
    "Specification · " + m.specification,
    "Packaging · " + m.packaging,
    m.sample && "Quote a physical sample for approval before production.",
    m.proof && "Submit artwork for approval before printing.",
    m.negotiateMinimum && "Include your minimum order quantity and price breaks.",
    request.terms,
  ].filter(Boolean).join("\n");
  return { ...request, terms };
}).refine((request) => request.terms.length <= 2000, {
  message: "Shorten the combined specifications and terms.", path: ["terms"],
});
export type CreateRfqInput = z.infer<typeof createRfqSchema>;

export const respondRfqSchema = z
  .object({
    actingBusinessId: z.string().uuid(),
    action: z.enum(["counter", "accept", "decline"]),
    quantity: z.number().int().positive().max(1_000_000_000).optional(),
    unit: z.string().trim().max(40).optional().or(z.literal("")),
    targetPriceMinor: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
    currency: z
      .string()
      .trim()
      .length(3)
      .optional()
      .transform((v) => (v ? v.toUpperCase() : v)),
    terms: z.string().trim().max(2000).optional().or(z.literal("")),
    note: z.string().trim().max(1000).optional().or(z.literal("")),
  })
  .refine(
    (v) =>
      v.action !== "counter" ||
      (v.quantity != null && v.targetPriceMinor != null && (v.terms ?? "").trim().length > 0),
    { message: "A counter-offer needs quantity, target price and terms.", path: ["action"] },
  );
export type RespondRfqInput = z.infer<typeof respondRfqSchema>;

export type RfqThreadRow = {
  id: string;
  buyer_business_id: string;
  seller_business_id: string;
  product_or_service: string;
  status: "open" | "accepted" | "declined";
  round_count: number;
  last_sender_business_id: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  last_message_at: string;
};

export type RfqMessageRow = {
  id: string;
  thread_id: string;
  round_number: number;
  sender_business_id: string;
  sender_user_id: string;
  kind: "request" | "counter" | "accept" | "decline";
  quantity: number | null;
  unit: string | null;
  target_price_minor: number | string | null;
  currency: string;
  terms: string | null;
  note: string | null;
  created_at: string;
};

export function rowToRfqThread(row: RfqThreadRow) {
  return {
    id: row.id,
    buyerBusinessId: row.buyer_business_id,
    sellerBusinessId: row.seller_business_id,
    product: row.product_or_service,
    status: row.status,
    roundCount: row.round_count,
    lastSenderBusinessId: row.last_sender_business_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastMessageAt: row.last_message_at,
  };
}

export function rowToRfqMessage(row: RfqMessageRow) {
  return {
    id: row.id,
    threadId: row.thread_id,
    round: row.round_number,
    senderBusinessId: row.sender_business_id,
    kind: row.kind,
    quantity: row.quantity,
    unit: row.unit,
    targetPriceMinor: row.target_price_minor == null ? null : Number(row.target_price_minor),
    currency: row.currency,
    terms: row.terms,
    note: row.note,
    createdAt: row.created_at,
  };
}

/** Whichever side has NOT just spoken may act next, while the thread is still open. */
export function waitingOnBusinessId(thread: { status: string; buyer_business_id: string; seller_business_id: string; last_sender_business_id: string }): string | null {
  if (thread.status !== "open") return null;
  return thread.last_sender_business_id === thread.buyer_business_id ? thread.seller_business_id : thread.buyer_business_id;
}
