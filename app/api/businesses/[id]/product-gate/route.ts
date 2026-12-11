import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { requireUser, logCreate } from "@/lib/create/auth";
import { loadBusinessCapabilityStatus } from "@/lib/entitlements/business-capabilities";
import {
  canManageProductGate,
  certificateTypeSchema,
  PRODUCT_GATE_BUCKET,
} from "@/lib/business/product-gate";
import { ALLOWED_DOCUMENT_MIMES, MAX_DOCUMENT_BYTES, sanitizeFileName } from "@/lib/kebu-id/business-documents";
import { sanitizeApiError } from "@/lib/sanitize-error";

const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
type Context = { params: Promise<{ id: string }> };

async function access(ctx: Context) {
  const auth = await requireUser();
  if ("error" in auth) return { error: auth.error };
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return { error: json({ error: "Business not found." }, 404) };
  const { data, error } = await auth.supabase
    .from("business_members")
    .select("role")
    .eq("business_id", id)
    .eq("user_id", auth.user.id)
    .eq("status", "active")
    .maybeSingle();
  if (error) return { error: json({ error: "Could not verify Product Gate access." }, 503) };
  if (!canManageProductGate(data?.role)) return { error: json({ error: "Product Gate is available to founders and administrators." }, 403) };
  return { db: auth.supabase, userId: auth.user.id, id };
}

export async function GET(_req: Request, ctx: Context) {
  const acc = await access(ctx);
  if ("error" in acc) return acc.error;
  const { db, id } = acc;

  const capability = await loadBusinessCapabilityStatus(db, id, "product_gate");
  if (capability !== "active") {
    // Real denial, not a hidden button: no certificate/product data is ever
    // fetched for a business without an active Product Gate grant (RLS backs
    // this up independently — product_gate_certificates_read requires
    // business_has_capability(...,'product_gate')).
    return json({ capability, certificates: [], products: [] });
  }

  // project_products is read through the same security-definer RPC
  // Inventory Lots/Recipe Lab already use, for the same reason (its own
  // RLS is owner_id-only — see inventory_lot_eligible_products' comment).
  const [certificates, products] = await Promise.all([
    db
      .from("product_gate_certificates")
      .select(
        "id,business_id,product_id,ingredient_name,certificate_type,issuing_body,certificate_number,file_name,mime_type,size_bytes,expires_at,status,reviewed_at,reviewed_note,created_at",
      )
      .eq("business_id", id)
      .order("created_at", { ascending: false }),
    db.rpc("inventory_lot_eligible_products", { p_business: id }),
  ]);
  if (certificates.error || products.error) return json({ error: "Product Gate could not load." }, 503);
  return json({ capability, certificates: certificates.data, products: products.data });
}

const uploadFieldsSchema = z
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
  .refine((v) => Boolean(v.productId) || Boolean(v.ingredientName), { message: "Choose a product or name the ingredient.", path: ["ingredientName"] });

export async function POST(req: Request, ctx: Context) {
  const blocked = assertSameOriginMutation(req) ?? builderRateLimit(req);
  if (blocked) return blocked;
  const acc = await access(ctx);
  if ("error" in acc) return acc.error;
  const { db, id, userId } = acc;

  const capability = await loadBusinessCapabilityStatus(db, id, "product_gate");
  if (capability !== "active") return json({ error: "This business does not have the Product Gate capability." }, 403);

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return json({ error: "Expected multipart form upload." }, 400);
  }

  const file = formData.get("file");
  if (!(file instanceof File)) return json({ error: "Missing certificate file." }, 400);
  if (file.size <= 0 || file.size > MAX_DOCUMENT_BYTES) return json({ error: "File must be between 1 byte and 10 MB." }, 400);
  const mime = file.type || "application/octet-stream";
  if (!ALLOWED_DOCUMENT_MIMES.has(mime)) return json({ error: "Use PDF, JPEG, PNG, or WebP." }, 400);

  const parsed = uploadFieldsSchema.safeParse({
    certificateType: formData.get("certificateType"),
    productId: formData.get("productId") || undefined,
    ingredientName: formData.get("ingredientName") || undefined,
    issuingBody: formData.get("issuingBody") || undefined,
    certificateNumber: formData.get("certificateNumber") || undefined,
    expiresAt: formData.get("expiresAt") || undefined,
  });
  if (!parsed.success) return json({ error: "Choose a certificate type and either a product or an ingredient name." }, 400);
  const f = parsed.data;

  const certId = crypto.randomUUID();
  const safeName = sanitizeFileName(file.name);
  const storagePath = `${id}/${certId}-${safeName}`;

  const buffer = Buffer.from(await file.arrayBuffer());
  const { error: uploadErr } = await db.storage.from(PRODUCT_GATE_BUCKET).upload(storagePath, buffer, { contentType: mime, upsert: false });
  if (uploadErr) return json({ error: "Upload failed.", detail: sanitizeApiError(uploadErr.message, "Upload failed.") }, 500);

  const { data: row, error: insertErr } = await db
    .from("product_gate_certificates")
    .insert({
      id: certId,
      business_id: id,
      product_id: f.productId ?? null,
      ingredient_name: f.ingredientName ?? null,
      certificate_type: f.certificateType,
      issuing_body: f.issuingBody ?? null,
      certificate_number: f.certificateNumber ?? null,
      storage_path: storagePath,
      file_name: safeName,
      mime_type: mime,
      size_bytes: file.size,
      expires_at: f.expiresAt ?? null,
      submitted_by: userId,
    })
    .select(
      "id,business_id,product_id,ingredient_name,certificate_type,issuing_body,certificate_number,file_name,mime_type,size_bytes,expires_at,status,reviewed_at,reviewed_note,created_at",
    )
    .single();

  if (insertErr || !row) {
    await db.storage.from(PRODUCT_GATE_BUCKET).remove([storagePath]);
    return json({ error: "Could not save the certificate record.", detail: sanitizeApiError(insertErr?.message, "Could not save the certificate record.") }, 500);
  }

  logCreate("business.product_gate_certificate_submitted", { userId, businessId: id, certificateType: f.certificateType });
  return json({ certificate: row }, 201);
}
