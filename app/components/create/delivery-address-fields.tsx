"use client";

import { useEffect, useId, useState } from "react";
import {
  DELIVERY_COUNTRY_OPTIONS,
  deliveryAddressSchema,
  summarizeDeliveryAddress,
  type DeliveryAddress,
  type SavedDeliveryAddress,
} from "@/lib/shop/delivery-address";

/** Everything the buyer types, kept as strings until checkout validates it. */
export type DeliveryDraft = {
  recipientName: string;
  phone: string;
  countryCode: string;
  region: string;
  city: string;
  area: string;
  street: string;
  building: string;
  landmark: string;
  instructions: string;
  postalCode: string;
  plusCode: string;
  lat?: number;
  lng?: number;
};

export function emptyDeliveryDraft(countryCode = "SN"): DeliveryDraft {
  return {
    recipientName: "", phone: "", countryCode, region: "", city: "", area: "", street: "",
    building: "", landmark: "", instructions: "", postalCode: "", plusCode: "",
  };
}

function draftFrom(a: DeliveryAddress): DeliveryDraft {
  return {
    recipientName: a.recipientName ?? "", phone: a.phone, countryCode: a.countryCode, region: a.region ?? "",
    city: a.city, area: a.area, street: a.street ?? "", building: a.building ?? "", landmark: a.landmark ?? "",
    instructions: a.instructions ?? "", postalCode: a.postalCode ?? "", plusCode: a.plusCode ?? "", lat: a.lat, lng: a.lng,
  };
}

/** Validate the draft. `fallbackPhone` (the buyer's own) is used when no rider phone was typed. */
export function parseDeliveryDraft(
  draft: DeliveryDraft,
  fallbackPhone: string,
): { ok: true; address: DeliveryAddress } | { ok: false; error: string; field?: string } {
  const parsed = deliveryAddressSchema.safeParse({
    ...draft,
    phone: draft.phone.trim() || fallbackPhone.trim(),
    lat: draft.lat,
    lng: draft.lng,
  });
  if (parsed.success) return { ok: true, address: parsed.data };
  const issue = parsed.error.issues[0];
  return { ok: false, error: issue?.message ?? "Check the delivery address.", field: String(issue?.path[0] ?? "") };
}

const input = "w-full rounded-lg border border-black/15 bg-white px-2 py-1.5 text-xs text-black";

/**
 * Africa-first delivery address. Neighbourhood + landmark first, street
 * optional, rider phone defaulting to the buyer's. Signed-in buyers can pick
 * a saved address and save new ones; guests just type — no account needed.
 */
export function DeliveryAddressFields({
  value,
  onChange,
  saveToBook,
  onSaveToBookChange,
  buyerPhone,
  invalidField,
  lockedCountryCode,
}: {
  value: DeliveryDraft;
  onChange: (next: DeliveryDraft) => void;
  saveToBook: boolean;
  onSaveToBookChange: (next: boolean) => void;
  buyerPhone: string;
  invalidField?: string | null;
  /** Set when the form already asks "Ship to (country)" — then this block doesn't ask twice. */
  lockedCountryCode?: string;
}) {
  const id = useId();
  const [saved, setSaved] = useState<SavedDeliveryAddress[] | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [picked, setPicked] = useState<string>("new");
  const [more, setMore] = useState(Boolean(value.region || value.postalCode || value.plusCode || value.recipientName));
  const [locating, setLocating] = useState<"idle" | "busy" | "denied">("idle");

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/me/delivery-addresses", { credentials: "include" })
      .then(async (res) => {
        if (cancelled) return;
        if (!res.ok) {
          setSignedIn(false);
          setSaved([]);
          return;
        }
        const data = (await res.json().catch(() => ({}))) as { addresses?: SavedDeliveryAddress[] };
        const list = Array.isArray(data.addresses) ? data.addresses : [];
        setSignedIn(true);
        setSaved(list);
        const preferred = list.find((a) => a.isDefault) ?? list[0];
        if (preferred) {
          setPicked(preferred.id);
          onChange(draftFrom(preferred.address));
        }
      })
      .catch(() => {
        if (!cancelled) setSaved([]);
      });
    return () => {
      cancelled = true;
    };
    // Load the book once per form; onChange identity changes every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const set = (patch: Partial<DeliveryDraft>) => {
    if (picked !== "new") setPicked("new");
    onChange({ ...value, ...patch });
  };
  const field = (name: keyof DeliveryDraft) => ({
    id: `${id}-${name}`,
    "aria-invalid": invalidField === name ? true : undefined,
    className: `${input}${invalidField === name ? " border-red-600 ring-1 ring-red-600" : ""}`,
  });

  function sharePin() {
    if (!("geolocation" in navigator)) return setLocating("denied");
    setLocating("busy");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating("idle");
        set({ lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)) });
      },
      () => setLocating("denied"),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  }

  return (
    <fieldset className="kebu-delivery-address space-y-1.5" aria-describedby={`${id}-hint`}>
      <legend className="text-[10px] font-bold uppercase tracking-wider opacity-60">Delivery address</legend>
      <p id={`${id}-hint`} className="text-[10px] leading-relaxed opacity-70">
        {signedIn
          ? "Pick a saved address or add a new one."
          : "No account needed. Tell the rider your neighbourhood and a landmark."}
      </p>

      {saved && saved.length > 0 ? (
        <label className="block text-[10px] font-semibold" htmlFor={`${id}-saved`}>
          Saved addresses
          <select
            id={`${id}-saved`}
            className={`${input} mt-0.5`}
            value={picked}
            onChange={(e) => {
              const next = e.target.value;
              setPicked(next);
              const hit = saved.find((a) => a.id === next);
              onChange(hit ? draftFrom(hit.address) : { ...emptyDeliveryDraft(value.countryCode) });
            }}
          >
            {saved.map((a) => (
              <option key={a.id} value={a.id}>
                {(a.label ? `${a.label} — ` : "") + summarizeDeliveryAddress(a.address)}
                {a.isDefault ? " (default)" : ""}
              </option>
            ))}
            <option value="new">+ New address</option>
          </select>
        </label>
      ) : null}

      <div className={`grid grid-cols-1 gap-1.5${lockedCountryCode ? "" : " sm:grid-cols-2"}`}>
        {lockedCountryCode ? null : (
          <>
            <label className="sr-only" htmlFor={`${id}-countryCode`}>Country</label>
            <select
              {...field("countryCode")}
              autoComplete="country"
              value={value.countryCode}
              onChange={(e) => set({ countryCode: e.target.value })}
            >
              {DELIVERY_COUNTRY_OPTIONS.map((c) => (
                <option key={c.code} value={c.code}>{c.name}</option>
              ))}
            </select>
          </>
        )}
        <label className="sr-only" htmlFor={`${id}-city`}>City or town</label>
        <input
          {...field("city")}
          required
          maxLength={80}
          autoComplete="address-level2"
          placeholder="City or town"
          value={value.city}
          onChange={(e) => set({ city: e.target.value })}
        />
      </div>
      <label className="sr-only" htmlFor={`${id}-area`}>Neighbourhood or quartier</label>
      <input
        {...field("area")}
        required
        maxLength={80}
        autoComplete="address-level3"
        placeholder="Neighbourhood / quartier (e.g. Sacré-Cœur 3)"
        value={value.area}
        onChange={(e) => set({ area: e.target.value })}
      />
      <label className="sr-only" htmlFor={`${id}-landmark`}>Landmark</label>
      <input
        {...field("landmark")}
        maxLength={160}
        placeholder="Landmark (e.g. behind the Total station, blue gate)"
        value={value.landmark}
        onChange={(e) => set({ landmark: e.target.value })}
      />
      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        <label className="sr-only" htmlFor={`${id}-street`}>Street (optional)</label>
        <input
          {...field("street")}
          maxLength={120}
          autoComplete="address-line1"
          placeholder="Street (optional)"
          value={value.street}
          onChange={(e) => set({ street: e.target.value })}
        />
        <label className="sr-only" htmlFor={`${id}-building`}>House, building or floor (optional)</label>
        <input
          {...field("building")}
          maxLength={80}
          autoComplete="address-line2"
          placeholder="House / building / floor (optional)"
          value={value.building}
          onChange={(e) => set({ building: e.target.value })}
        />
      </div>
      <label className="sr-only" htmlFor={`${id}-phone`}>Phone for the rider</label>
      <input
        {...field("phone")}
        maxLength={24}
        type="tel"
        autoComplete="tel"
        placeholder={buyerPhone.trim() ? `Rider calls ${buyerPhone.trim()} — or type another number` : "Phone for the rider"}
        value={value.phone}
        onChange={(e) => set({ phone: e.target.value })}
      />
      <label className="sr-only" htmlFor={`${id}-instructions`}>Delivery instructions (optional)</label>
      <textarea
        {...field("instructions")}
        maxLength={300}
        rows={2}
        placeholder="Delivery instructions (optional) — e.g. call when you reach the pharmacy"
        value={value.instructions}
        onChange={(e) => set({ instructions: e.target.value })}
      />

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px]">
        <button type="button" className="underline opacity-80" onClick={sharePin} disabled={locating === "busy"}>
          {value.lat !== undefined ? "Update my map pin" : locating === "busy" ? "Finding you…" : "Share my map pin"}
        </button>
        {value.lat !== undefined && value.lng !== undefined ? (
          <span className="opacity-70">
            Pin saved ({value.lat.toFixed(4)}, {value.lng.toFixed(4)}) ·{" "}
            <button type="button" className="underline" onClick={() => set({ lat: undefined, lng: undefined })}>remove</button>
          </span>
        ) : null}
        {locating === "denied" ? <span className="opacity-70">Location is off — the landmark is enough.</span> : null}
        <button type="button" className="underline opacity-80" aria-expanded={more} onClick={() => setMore((m) => !m)}>
          {more ? "Fewer details" : "More details"}
        </button>
      </div>

      {more ? (
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          <label className="sr-only" htmlFor={`${id}-recipientName`}>Receiver name (optional)</label>
          <input
            {...field("recipientName")}
            maxLength={80}
            autoComplete="name"
            placeholder="Who receives it (optional)"
            value={value.recipientName}
            onChange={(e) => set({ recipientName: e.target.value })}
          />
          <label className="sr-only" htmlFor={`${id}-region`}>Region (optional)</label>
          <input
            {...field("region")}
            maxLength={80}
            autoComplete="address-level1"
            placeholder="Region / state (optional)"
            value={value.region}
            onChange={(e) => set({ region: e.target.value })}
          />
          <label className="sr-only" htmlFor={`${id}-plusCode`}>Plus code (optional)</label>
          <input
            {...field("plusCode")}
            maxLength={40}
            placeholder="Plus code (optional, e.g. QCJ2+V2)"
            value={value.plusCode}
            onChange={(e) => set({ plusCode: e.target.value })}
          />
          <label className="sr-only" htmlFor={`${id}-postalCode`}>Postal code (optional)</label>
          <input
            {...field("postalCode")}
            maxLength={16}
            autoComplete="postal-code"
            placeholder="Postal code (optional)"
            value={value.postalCode}
            onChange={(e) => set({ postalCode: e.target.value })}
          />
        </div>
      ) : null}

      {signedIn && picked === "new" ? (
        <label className="flex items-center gap-2 text-[11px]">
          <input type="checkbox" checked={saveToBook} onChange={(e) => onSaveToBookChange(e.target.checked)} />
          Save this address to my Kebu account
        </label>
      ) : null}
    </fieldset>
  );
}

/**
 * Which products are digital, asked from the live store (published snapshots
 * don't carry it). `null` while loading. A failed lookup means "treat as
 * physical" — the order route makes the final decision either way.
 */
export function useDigitalProducts(subdomain: string, productIds: string[], enabled = true): Set<string> | null {
  const key = [...new Set(productIds)].sort().join(",");
  const [state, setState] = useState<{ key: string; digital: Set<string> } | null>(null);
  useEffect(() => {
    if (!enabled || !key) return;
    let cancelled = false;
    void fetch(`/api/public/sites/${encodeURIComponent(subdomain)}/checkout/fulfilment?products=${encodeURIComponent(key)}`)
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as { digital?: unknown };
        const list = res.ok && Array.isArray(data.digital) ? data.digital.filter((x): x is string => typeof x === "string") : [];
        if (!cancelled) setState({ key, digital: new Set(list) });
      })
      .catch(() => {
        if (!cancelled) setState({ key, digital: new Set() });
      });
    return () => {
      cancelled = true;
    };
  }, [subdomain, key, enabled]);
  if (!key) return new Set();
  return state?.key === key ? state.digital : null;
}
