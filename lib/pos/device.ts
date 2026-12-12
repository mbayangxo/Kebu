import { createHash } from "node:crypto";

/**
 * Device-cookie naming and fingerprinting shared by the POS enrollment page
 * (app/business/[id]/pos/page.tsx), the register app (app/pos/[businessId]),
 * and the checkout/catalog API routes. Same shape as the prior
 * retail-integration device cookie (lib/retail-ops/retail-locations.ts /
 * app/business/[id]/retail/staff/page.tsx on branch
 * yanmay/food-intelligence-retail, not yet merged here): the raw 32-byte
 * token lives only in this cookie; only its SHA-256 hash is ever sent to the
 * database (pos_devices.credential_hash).
 */
export function posDeviceCookieName(businessId: string): string {
  return `pos-device-${businessId}`;
}

export function posDeviceFingerprint(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
