import { z } from "zod";

/**
 * Product Gate (Food & Manufacturing Capabilities Plan, Slice 2) — a thin,
 * honest, human-reviewed document-upload gate. Kebu has no integration with
 * any real certifying body's registry: a submitted certificate is evidence
 * for a human Kebu Record reviewer to judge, never an automated "verified"
 * claim. See supabase/migrations/20261204020000_recipe_lab_and_product_gate.sql
 * for the real gate (business_has_capability('product_gate') +
 * product_gate_subject_approved()).
 */
export function canManageProductGate(role: string | null | undefined) {
  return role === "founder" || role === "administrator";
}

export const PRODUCT_GATE_BUCKET = "product-gate-certificates";

export const CERTIFICATE_TYPES = [
  { type: "organic", label: "Organic certification" },
  { type: "halal", label: "Halal certification" },
  { type: "kosher", label: "Kosher certification" },
  { type: "fair_trade", label: "Fair trade certification" },
  { type: "food_safety", label: "Food safety certification (e.g. HACCP)" },
  { type: "other", label: "Other certificate" },
] as const;
export type CertificateType = (typeof CERTIFICATE_TYPES)[number]["type"];

export const CERTIFICATE_STATUSES = ["pending", "approved", "rejected"] as const;
export type CertificateStatus = (typeof CERTIFICATE_STATUSES)[number];

export const certificateTypeSchema = z.enum(CERTIFICATE_TYPES.map((c) => c.type) as [CertificateType, ...CertificateType[]]);

export const submitCertificateFieldsSchema = z
  .object({
    certificateType: certificateTypeSchema,
    productId: z.uuid().optional(),
    ingredientName: z.string().trim().min(1).max(160).optional(),
    issuingBody: z.string().trim().min(1).max(160).optional(),
    certificateNumber: z.string().trim().min(1).max(80).optional(),
    expiresAt: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
  })
  .refine((v) => Boolean(v.productId) || Boolean(v.ingredientName), {
    message: "Choose a product or name the ingredient this certificate is for.",
    path: ["ingredientName"],
  });
export type SubmitCertificateFields = z.infer<typeof submitCertificateFieldsSchema>;

export type ProductGateCertificateRow = {
  id: string;
  business_id: string;
  product_id: string | null;
  ingredient_name: string | null;
  certificate_type: CertificateType;
  issuing_body: string | null;
  certificate_number: string | null;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  expires_at: string | null;
  status: CertificateStatus;
  reviewed_at: string | null;
  reviewed_note: string | null;
  created_at: string;
};
