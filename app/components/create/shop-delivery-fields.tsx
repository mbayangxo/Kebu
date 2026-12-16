"use client";

import { useEffect, useState } from "react";

export type DeliveryAddressDraft = {
  line1: string;
  line2: string;
  city: string;
  region: string;
  postalCode: string;
  country: string;
  instructions: string;
};

export const emptyDeliveryAddress = (country = "SN"): DeliveryAddressDraft => ({
  line1: "",
  line2: "",
  city: "",
  region: "",
  postalCode: "",
  country,
  instructions: "",
});

export type CheckoutRequirements = {
  kind: "physical" | "digital" | "mixed";
  phoneRequired: boolean;
  addressRequired: boolean;
  loaded: boolean;
};

/**
 * Asks the server what this checkout needs (lib/shop/checkout-contact-policy).
 * Until it answers, assume a physical delivery — the safe default, since the
 * server re-checks the same rule before saving the order.
 */
export function useCheckoutRequirements(
  subdomain: string,
  productIds: string[],
  orderType?: string | null,
): CheckoutRequirements {
  const inPerson = orderType === "pickup" || orderType === "dine_in";
  const fallback: CheckoutRequirements = { kind: "physical", phoneRequired: true, addressRequired: !inPerson, loaded: false };
  const [req, setReq] = useState<CheckoutRequirements>(fallback);
  const key = [...new Set(productIds)].sort().join(",");

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    const qs = new URLSearchParams({ products: key });
    if (orderType) qs.set("orderType", orderType);
    fetch(`/api/public/sites/${encodeURIComponent(subdomain)}/checkout/requirements?${qs}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        setReq({
          kind: data.kind,
          phoneRequired: Boolean(data.phoneRequired),
          addressRequired: Boolean(data.addressRequired),
          loaded: true,
        });
      })
      .catch(() => {
        /* keep the safe default; the server enforces the rule anyway */
      });
    return () => {
      cancelled = true;
    };
  }, [subdomain, key, orderType]);

  return req;
}

/** The payload shape the checkout routes accept (lib/shop/checkout-contact-policy). */
export function deliveryAddressPayload(draft: DeliveryAddressDraft) {
  return {
    line1: draft.line1.trim(),
    line2: draft.line2.trim(),
    city: draft.city.trim(),
    region: draft.region.trim(),
    postalCode: draft.postalCode.trim(),
    country: draft.country.trim().toUpperCase(),
    instructions: draft.instructions.trim(),
  };
}

export function deliveryAddressProblem(draft: DeliveryAddressDraft): string | null {
  if (draft.line1.trim().length < 3) return "Add the street address for delivery.";
  if (!draft.city.trim()) return "Add the city for delivery.";
  if (!/^[A-Za-z]{2}$/.test(draft.country.trim())) return "Use a 2-letter country code for delivery (e.g. SN).";
  return null;
}

const field = "w-full rounded-lg border border-black/15 bg-white px-2 py-1.5 text-xs text-black";

export function ShopDeliveryAddressFields({
  value,
  onChange,
  mixed = false,
}: {
  value: DeliveryAddressDraft;
  onChange: (next: DeliveryAddressDraft) => void;
  /** Cart has digital items too — tell the buyer those arrive by email. */
  mixed?: boolean;
}) {
  const set = (k: keyof DeliveryAddressDraft) => (e: { target: { value: string } }) =>
    onChange({ ...value, [k]: e.target.value });
  return (
    <fieldset className="space-y-1.5 rounded-lg border border-black/10 bg-black/[0.02] p-2">
      <legend className="px-1 text-[10px] font-bold uppercase tracking-wider opacity-60">Delivery address</legend>
      <input required maxLength={160} placeholder="Street address" value={value.line1} onChange={set("line1")} className={field} autoComplete="address-line1" />
      <input maxLength={160} placeholder="Apartment, building (optional)" value={value.line2} onChange={set("line2")} className={field} autoComplete="address-line2" />
      <div className="grid grid-cols-2 gap-1.5">
        <input required maxLength={80} placeholder="City" value={value.city} onChange={set("city")} className={field} autoComplete="address-level2" />
        <input maxLength={80} placeholder="Region (optional)" value={value.region} onChange={set("region")} className={field} autoComplete="address-level1" />
        <input maxLength={20} placeholder="Postal code (optional)" value={value.postalCode} onChange={set("postalCode")} className={field} autoComplete="postal-code" />
        <input required maxLength={2} placeholder="Country (SN)" value={value.country} onChange={(e) => onChange({ ...value, country: e.target.value.toUpperCase() })} className={field} autoComplete="country" />
      </div>
      <input maxLength={300} placeholder="Delivery notes for the courier (optional)" value={value.instructions} onChange={set("instructions")} className={field} />
      {mixed ? <p className="text-[10px] opacity-60">Digital items in this order are sent to your email.</p> : null}
    </fieldset>
  );
}
