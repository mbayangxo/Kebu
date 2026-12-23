"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  commercePaymentOptions,
  defaultPaymentPreference,
  type ShopPaymentPreference,
  type SiteCommerce,
} from "@/lib/create/site-commerce";
import { useDataMode } from "@/app/components/create/data-mode-provider";
import { measureResponseBytes } from "@/lib/create/kb-budget";
import { cartSessionKey, clearShopCart, readShopCart, writeShopCart, cartLineKey, type ShopCartLine } from "@/lib/create/shop-cart-storage";
import { PublicShippingQuote } from "@/app/components/create/public-shipping-quote";
import { trackShopEvent } from "@/lib/shop/shop-analytics-events";
import { xofToCauris, parseXofFromLabel } from "@/lib/shop/cauris";
import { readPendingCheckout, rememberCheckout, forgetCheckout } from "@/lib/create/shop-checkout-recovery";
import type { ShippingOptionRow } from "@/lib/shop/shipping-options";
import { ShopCheckoutEmailVerify } from "@/app/components/create/shop-checkout-email-verify";
import { OrderStatusTracker } from "@/app/components/create/order-status-tracker";
import { orderTypeLabel, type ShopOrderType } from "@/lib/create/site-commerce";
import {
  DeliveryAddressFields,
  emptyDeliveryDraft,
  parseDeliveryDraft,
  useDigitalProducts,
  type DeliveryDraft,
} from "@/app/components/create/delivery-address-fields";
import type { DeliveryAddress } from "@/lib/shop/delivery-address";

/** Floating cart + checkout for live multi-item orders. */
export function PublicShopCart({
  subdomain,
  commerce,
  preview = false,
}: {
  subdomain: string;
  commerce?: SiteCommerce | null;
  preview?: boolean;
}) {
  const { mode, reportKb, online } = useDataMode();
  const [pendingAttempt, setPendingAttempt] = useState<string | null>(null);
  const [recoveredSaved, setRecoveredSaved] = useState(false);
  const [storageBlocked, setStorageBlocked] = useState(false);
  const checkoutInFlight = useRef(false);
  const [lines, setLines] = useState<ShopCartLine[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [emailVerificationToken, setEmailVerificationToken] = useState<string | null>(null);
  const [discountCode, setDiscountCode] = useState("");
  const [giftCardCode, setGiftCardCode] = useState("");
  const [note, setNote] = useState("");
  const [isGift, setIsGift] = useState(false);
  const [recipientName, setRecipientName] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [giftMessage, setGiftMessage] = useState("");
  const [pay, setPay] = useState<ShopPaymentPreference>(() => defaultPaymentPreference(commerce));
  const [buyerCountry, setBuyerCountry] = useState("SN");
  const [deliveryCity, setDeliveryCity] = useState("");
  const [deliveryAddressLine, setDeliveryAddressLine] = useState("");
  const [deliveryLandmark, setDeliveryLandmark] = useState("");
  const [deliveryInstructions, setDeliveryInstructions] = useState("");
  const [shippingOptions, setShippingOptions] = useState<ShippingOptionRow[]>([]);
  const [shippingOptionId, setShippingOptionId] = useState<string | null>(null);
  const orderTypesEnabled = commerce?.orderTypesEnabled ?? [];
  const [orderType, setOrderType] = useState<ShopOrderType | "">(() => orderTypesEnabled[0] ?? "");
  const [tableNumber, setTableNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [placedOrderId, setPlacedOrderId] = useState<string | null>(null);
  const [deliveryDraft, setDeliveryDraft] = useState<DeliveryDraft>(() => emptyDeliveryDraft("SN"));
  const [saveAddress, setSaveAddress] = useState(true);
  const [invalidAddressField, setInvalidAddressField] = useState<string | null>(null);
  const [forceAddress, setForceAddress] = useState(false);
  const digital = useDigitalProducts(subdomain, lines.map((l) => l.productId), open && !preview);
  // Mixed carts need an address for their physical part; digital-only, pickup and dine-in never do.
  const needsAddress =
    !preview &&
    orderType !== "pickup" &&
    orderType !== "dine_in" &&
    (forceAddress || (digital !== null && lines.some((l) => !digital.has(l.productId))));

  const amountXof = useMemo(() => {
    let total = 0;
    let any = false;
    for (const l of lines) {
      const unit = parseXofFromLabel(l.priceLabel);
      if (unit == null) continue;
      any = true;
      total += unit * l.quantity;
    }
    return any ? total : null;
  }, [lines]);

  const methods = useMemo(
    () => commercePaymentOptions(commerce, { amountXof }),
    [commerce, amountXof],
  );

  const jokoCauris = useMemo(
    () => (amountXof != null && amountXof > 0 ? xofToCauris(amountXof) : null),
    [amountXof],
  );

  useEffect(() => {
    const next = defaultPaymentPreference(commerce);
    setPay((prev) => (methods.some((m) => m.id === prev) ? prev : next));
  }, [commerce, methods]);

  const refresh = useCallback(() => {
    setLines(readShopCart(subdomain));
    if (preview) return;
    try {
      const pending = readPendingCheckout(localStorage, subdomain);
      setPendingAttempt(pending);
      if (pending) setOpen(true);
      setStorageBlocked(false);
    } catch (err) {
      setStorageBlocked(true);
      setError(err instanceof Error ? err.message : "Checkout recovery is unavailable. Contact the store before ordering again.");
    }
  }, [subdomain, preview]);

  useEffect(() => {
    refresh();
    const onStorage = () => refresh();
    window.addEventListener("kebu-cart-changed", onStorage);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("kebu-cart-changed", onStorage);
      window.removeEventListener("storage", onStorage);
    };
  }, [refresh]);

  useEffect(() => {
    if (preview || !lines.length || !online) return;
    const t = window.setTimeout(() => {
      void fetch(`/api/public/sites/${encodeURIComponent(subdomain)}/cart/draft`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionKey: cartSessionKey(subdomain),
          items: lines.map((l) => ({
            productId: l.productId,
            variantId: l.variantId ?? undefined,
            quantity: l.quantity,
          })),
          customerEmail: email.trim() || undefined,
          customerName: name.trim() || undefined,
          customerPhone: phone.trim() || undefined,
          discountCode: discountCode.trim() || undefined,
        }),
      }).catch(() => undefined);
    }, 1200);
    return () => window.clearTimeout(t);
  }, [lines, subdomain, email, name, phone, discountCode, preview, online]);

  useEffect(() => {
    if (preview) return;
    let cancelled = false;
    void fetch(`/api/public/sites/${encodeURIComponent(subdomain)}/shipping-options`, {
      headers: { Accept: "application/json" },
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        const opts: ShippingOptionRow[] = Array.isArray(data.options) ? data.options : [];
        setShippingOptions(opts);
        setShippingOptionId((prev) => (prev && opts.some((o) => o.id === prev) ? prev : opts[0]?.id ?? null));
      })
      .catch(() => {
        if (!cancelled) setShippingOptions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [subdomain, preview]);

  const selectedShippingOption = useMemo(
    () => shippingOptions.find((o) => o.id === shippingOptionId) ?? null,
    [shippingOptions, shippingOptionId],
  );

  const displayTotalXof = useMemo(() => {
    if (amountXof == null) return null;
    return amountXof + (selectedShippingOption?.amount_xof ?? 0);
  }, [amountXof, selectedShippingOption]);

  const count = lines.reduce((s, l) => s + l.quantity, 0);
  if (count === 0 && !open && !done && !pendingAttempt && !storageBlocked) return null;

  function setQty(line: ShopCartLine, quantity: number) {
    const key = cartLineKey(line);
    const next = readShopCart(subdomain)
      .map((l) =>
        cartLineKey(l) === key ? { ...l, quantity: Math.min(20, Math.max(1, quantity)) } : l,
      )
      .filter((l) => l.quantity > 0);
    writeShopCart(subdomain, next);
    window.dispatchEvent(new Event("kebu-cart-changed"));
    setLines(next);
  }

  function remove(line: ShopCartLine) {
    const key = cartLineKey(line);
    const next = readShopCart(subdomain).filter((l) => cartLineKey(l) !== key);
    writeShopCart(subdomain, next);
    window.dispatchEvent(new Event("kebu-cart-changed"));
    setLines(next);
  }

  async function recoverCheckout() {
    if (!pendingAttempt || checkoutInFlight.current || !online) return;
    checkoutInFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/public/sites/${encodeURIComponent(subdomain)}/cart/recover`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ attemptId: pendingAttempt }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "Could not check checkout. Try again.");
      if (data.state === "saved" && typeof data.orderNumber === "string") {
        setDone(data.message);
        setRecoveredSaved(true);
        // Keep the marker until the shopper explicitly clears the cart. Items
        // may have changed in another tab since the lost response.
      } else if (data.state === "closed") {
        forgetCheckout(localStorage, subdomain, pendingAttempt);
        setPendingAttempt(null);
        setError(data.message);
      } else throw new Error("Checkout is still uncertain. Check again before ordering.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not check checkout. Try again.");
    } finally {
      checkoutInFlight.current = false;
      setBusy(false);
    }
  }

  function finishRecoveredCheckout() {
    if (!pendingAttempt) return;
    try {
      clearShopCart(subdomain);
      if (readShopCart(subdomain).length) throw new Error("Could not clear the cart. Keep this receipt and try again.");
      forgetCheckout(localStorage, subdomain, pendingAttempt);
      setPendingAttempt(null);
      setRecoveredSaved(false);
      setLines([]);
      window.dispatchEvent(new Event("kebu-cart-changed"));
    } catch (err) { setError(err instanceof Error ? err.message : "Could not finish checkout recovery."); }
  }

  async function checkout(e: React.FormEvent) {
    e.preventDefault();
    if (preview) {
      setError("Publish the site to check out a real cart.");
      return;
    }
    if ((pay === "card" || pay === "paypal") && !email.trim()) {
      setError("Email is required for card or PayPal checkout.");
      return;
    }
    if (email.trim() && !emailVerificationToken) {
      setError("Confirm your email with the code we sent before placing the order.");
      return;
    }
    if (isGift && (!recipientName.trim() || recipientPhone.trim().length < 8)) {
      setError("For a gift, add the recipient’s name and phone.");
      return;
    }
    if (orderType === "dine_in" && !tableNumber.trim()) {
      setError("Enter your table number for a dine-in order.");
      return;
    }
    let deliveryAddress: DeliveryAddress | undefined;
    if (needsAddress) {
      const parsedAddress = parseDeliveryDraft(shippingOptions.length === 0 ? { ...deliveryDraft, countryCode: buyerCountry } : deliveryDraft, phone);
      if (!parsedAddress.ok) {
        setError(parsedAddress.error);
        setInvalidAddressField(parsedAddress.field ?? null);
        return;
      }
      deliveryAddress = parsedAddress.address;
    }
    setInvalidAddressField(null);
    if(checkoutInFlight.current)return;
    checkoutInFlight.current=true;
    setBusy(true);
    setError(null);
    trackShopEvent(subdomain, "checkout_start", { itemCount: lines.length });
    try {
      const checkoutDetails = {
          items: lines.map((l) => ({
            productId: l.productId,
            variantId: l.variantId ?? undefined,
            quantity: l.quantity,
          })),
          customerName: name,
          customerPhone: phone,
          customerNote: note,
          customerEmail: email.trim() || undefined,
          emailVerificationToken: emailVerificationToken ?? undefined,
          paymentPreference: pay,
          discountCode: discountCode.trim() || undefined,
          giftCardCode: giftCardCode.trim() || undefined,
          sessionKey: cartSessionKey(subdomain),
          buyerCountry,
          shippingOptionId: shippingOptionId ?? undefined,
          orderType: orderType || undefined,
          tableNumber: orderType === "dine_in" ? tableNumber.trim() : undefined,
          deliveryAddress: {
            city: deliveryCity,
            addressLine: deliveryAddressLine,
            landmark: deliveryLandmark,
            instructions: deliveryInstructions,
          },
          isGift,
          recipientName: isGift ? recipientName : undefined,
          recipientPhone: isGift ? recipientPhone : undefined,
          recipientEmail: isGift ? recipientEmail.trim() || undefined : undefined,
          giftMessage: isGift ? giftMessage : undefined,
          deliveryAddress,
          saveDeliveryAddress: deliveryAddress ? saveAddress : undefined,
      };
      // Persist before sending. A lost response, refresh, or edited form must
      // never silently replace an uncertain attempt with a new order.
      const attemptId = crypto.randomUUID();
      rememberCheckout(localStorage, subdomain, attemptId);
      setPendingAttempt(attemptId);
      const res = await fetch(`/api/public/sites/${encodeURIComponent(subdomain)}/cart/checkout`, {
        method:"POST",
        headers:{"Content-Type":"application/json","X-Kebu-Data-Mode":mode},
        body:JSON.stringify({...checkoutDetails,attemptId}),
      });
      const bytes = await measureResponseBytes(res);
      reportKb("place_order", bytes);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.code === "delivery_address_required") setForceAddress(true);
        setError(typeof data.error === "string" ? data.error : "Could not check out.");
        return;
      }
      if(typeof data.orderNumber!=="string"||!data.orderNumber){
        setError("Could not confirm checkout. Retry this cart before starting a new order.");
        return;
      }
      clearShopCart(subdomain);
      if (readShopCart(subdomain).length) throw new Error("Order saved, but the cart could not be cleared. Use checkout recovery.");
      forgetCheckout(localStorage, subdomain, attemptId);
      setPendingAttempt(null);
      window.dispatchEvent(new Event("kebu-cart-changed"));
      setLines([]);
      // Confirms the order record was saved — NOT that it was paid. The
      // "alreadySaved" guard also stops a client-side checkout retry from
      // double-firing this beacon; see shop-analytics-events.ts's header
      // comment for why Analytics never treats this as payment truth.
      if(!data.alreadySaved)trackShopEvent(subdomain, "order_submitted", { payment: pay });
      const giftExtra =
        typeof data.giftPath === "string"
          ? ` Share: ${typeof window !== "undefined" ? window.location.origin : ""}${data.giftPath}`
          : "";
      setDone((typeof data.message === "string" ? data.message : "Order saved.") + giftExtra);
      if (typeof data.orderId === "string") setPlacedOrderId(data.orderId);
      if (typeof data.paymentUrl === "string" && data.paymentUrl.startsWith("http")) {
        window.location.href = data.paymentUrl;
        return;
      }
      if (typeof data.whatsappHref === "string" && data.whatsappHref.startsWith("https://")) {
        window.open(data.whatsappHref, "_blank", "noopener,noreferrer");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not confirm checkout. Check your previous checkout before ordering again.");
    } finally {
      checkoutInFlight.current=false;
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="kebu-shop-cart-fab"
        onClick={() => setOpen(true)}
        aria-label={`Open cart (${count} items)`}
      >
        Cart{count > 0 ? ` · ${count}` : ""}
      </button>
      {open ? (
        <div className="kebu-shop-cart-root" role="dialog" aria-modal="true" aria-label="Shopping cart">
          <button type="button" className="kebu-shop-cart-backdrop" aria-label="Close" onClick={() => setOpen(false)} />
          <div className="kebu-shop-cart-panel">
            <h2 className="text-base font-bold">Your cart</h2>
            <p className="mt-1 text-[10px] opacity-60">
              <a href={`/sites/${encodeURIComponent(subdomain)}/account`} className="underline font-semibold">
                My account
              </a>{" "}
              — sign in to keep purchase history. Guest checkout still works.
            </p>
            {error ? <p role="alert" className="mt-3 text-xs" style={{ color: "#8B1E1E" }}>{error}</p> : null}
            {done ? (
              <div role="status" className="mt-3 space-y-3 text-sm">
                <p>{done}</p>
                {recoveredSaved ? <button type="button" className="kebu-cta rounded-full px-4 py-2 text-xs font-bold" onClick={finishRecoveredCheckout}>
                  Clear cart and finish
                </button> : null}
                {placedOrderId && orderType ? <OrderStatusTracker subdomain={subdomain} orderId={placedOrderId} /> : null}
              </div>
            ) : pendingAttempt ? (
              <div className="mt-3 space-y-3 text-sm" role="status">
                <p>A previous checkout needs checking. Check it before placing another order, even if you changed the cart.</p>
                <button type="button" disabled={busy || !online} className="kebu-cta rounded-full px-4 py-2 text-xs font-bold disabled:opacity-50" onClick={() => void recoverCheckout()}>
                  {busy ? "Checking…" : "Check previous checkout"}
                </button>
                {!online ? <p>Reconnect to check your order safely.</p> : null}
              </div>
            ) : storageBlocked ? (
              <p className="mt-3 text-sm">Checkout requires working browser storage to recover interrupted orders. Enable storage, then reload.</p>
            ) : lines.length === 0 ? (
              <p className="mt-3 text-sm opacity-60">Cart is empty — add products from the shop.</p>
            ) : (
              <form className="mt-3 space-y-2" onSubmit={(e) => void checkout(e)}>
                <ul className="space-y-2 max-h-40 overflow-auto">
                  {lines.map((l) => (
                    <li key={cartLineKey(l)} className="flex items-start justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold truncate">{l.productName}</p>
                        {l.variantName ? <p className="opacity-50 text-[10px]">{l.variantName}</p> : null}
                        {l.priceLabel ? <p className="opacity-60">{l.priceLabel}</p> : null}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <input
                          type="number"
                          min={1}
                          max={20}
                          className="w-12 rounded border px-1 py-0.5"
                          value={l.quantity}
                          onChange={(e) => setQty(l, Number(e.target.value) || 1)}
                        />
                        <button type="button" className="underline opacity-60" onClick={() => remove(l)}>
                          Remove
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
                <input
                  required
                  maxLength={80}
                  placeholder="Your name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-lg border px-2 py-1.5 text-xs"
                />
                <input
                  required
                  maxLength={24}
                  placeholder="WhatsApp / phone (for delivery texts)"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-lg border px-2 py-1.5 text-xs"
                />
                <ShopCheckoutEmailVerify
                  subdomain={subdomain}
                  email={email}
                  onEmailChange={setEmail}
                  sessionKey={cartSessionKey(subdomain)}
                  verifiedToken={emailVerificationToken}
                  onVerified={setEmailVerificationToken}
                  required={pay === "card" || pay === "paypal"}
                />
                <input
                  maxLength={32}
                  placeholder="Discount code"
                  value={discountCode}
                  onChange={(e) => setDiscountCode(e.target.value.toUpperCase())}
                  className="w-full rounded-lg border px-2 py-1.5 text-xs font-mono"
                />
                <input
                  maxLength={32}
                  placeholder="Gift card code"
                  value={giftCardCode}
                  onChange={(e) => setGiftCardCode(e.target.value.toUpperCase())}
                  className="w-full rounded-lg border px-2 py-1.5 text-xs font-mono"
                  autoComplete="off"
                />
                {orderTypesEnabled.length > 0 ? (
                  <fieldset className="space-y-1.5">
                    <legend className="text-[10px] font-bold uppercase tracking-wider opacity-60">How you&apos;ll get it</legend>
                    <div className="flex flex-wrap gap-1.5">
                      {orderTypesEnabled.map((t) => (
                        <label
                          key={t}
                          className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold ${
                            orderType === t ? "border-black/40 bg-black/[0.03]" : "border-black/10"
                          }`}
                        >
                          <input
                            type="radio"
                            name="kebu-cart-order-type"
                            className="sr-only"
                            checked={orderType === t}
                            onChange={() => setOrderType(t)}
                          />
                          {orderTypeLabel(t)}
                        </label>
                      ))}
                    </div>
                    {orderType === "dine_in" ? (
                      <input
                        required
                        maxLength={20}
                        placeholder="Table number"
                        value={tableNumber}
                        onChange={(e) => setTableNumber(e.target.value)}
                        className="w-full rounded-lg border px-2 py-1.5 text-xs"
                      />
                    ) : null}
                  </fieldset>
                ) : null}
                {methods.length > 1 ? (
                  <fieldset className="space-y-1.5">
                    <legend className="text-[10px] font-bold uppercase tracking-wider opacity-60">
                      How you want to pay
                    </legend>
                    {methods.map((m) => (
                      <label
                        key={m.id}
                        className={`flex cursor-pointer items-start gap-2 rounded-lg border px-2 py-1.5 text-xs ${
                          pay === m.id ? "border-black/40 bg-black/[0.03]" : "border-black/10"
                        }`}
                      >
                        <input
                          type="radio"
                          name="kebu-cart-pay"
                          className="mt-0.5"
                          checked={pay === m.id}
                          onChange={() => setPay(m.id)}
                        />
                        <span className="min-w-0 flex-1 font-semibold">
                          {m.label}
                          {m.recommended ? (
                            <span className="ml-1 text-[9px] font-bold uppercase tracking-wider opacity-60">
                              Recommended
                            </span>
                          ) : null}
                        </span>
                      </label>
                    ))}
                  </fieldset>
                ) : null}
                {shippingOptions.length > 0 ? (
                  <fieldset className="space-y-1.5">
                    <legend className="text-[10px] font-bold uppercase tracking-wider opacity-60">
                      Shipping
                    </legend>
                    {shippingOptions.map((o) => (
                      <label
                        key={o.id}
                        className={`flex cursor-pointer items-start justify-between gap-2 rounded-lg border px-2 py-1.5 text-xs ${
                          shippingOptionId === o.id ? "border-black/40 bg-black/[0.03]" : "border-black/10"
                        }`}
                      >
                        <span className="flex items-start gap-2">
                          <input
                            type="radio"
                            name="kebu-cart-shipping"
                            className="mt-0.5"
                            checked={shippingOptionId === o.id}
                            onChange={() => setShippingOptionId(o.id)}
                          />
                          <span className="min-w-0 font-semibold">
                            {o.label}
                            {o.eta_min_days != null ? (
                              <span className="ml-1 font-normal opacity-60">
                                ({o.eta_min_days}
                                {o.eta_max_days != null && o.eta_max_days !== o.eta_min_days ? `–${o.eta_max_days}` : ""} j)
                              </span>
                            ) : null}
                          </span>
                        </span>
                        <span className="shrink-0 opacity-70">
                          {o.amount_xof > 0 ? `${o.amount_xof.toLocaleString("fr-FR")} XOF` : "Gratuit"}
                        </span>
                      </label>
                    ))}
                  </fieldset>
                ) : (
                  <PublicShippingQuote
                    subdomain={subdomain}
                    sellerCountry="SN"
                    onChange={({ buyerCountry: c }) => {
                      setBuyerCountry(c);
                      setDeliveryDraft((d) => (d.city || d.area ? d : { ...d, countryCode: c }));
                    }}
                  />
                )}
                {needsAddress ? (
                  <DeliveryAddressFields
                    value={deliveryDraft}
                    onChange={(next) => {
                      setDeliveryDraft(next);
                      setInvalidAddressField(null);
                    }}
                    lockedCountryCode={shippingOptions.length === 0 ? buyerCountry : undefined}
                    saveToBook={saveAddress}
                    onSaveToBookChange={setSaveAddress}
                    buyerPhone={phone}
                    invalidField={invalidAddressField}
                  />
                ) : null}
                {displayTotalXof != null ? (
                  <p className="text-xs font-bold">
                    Total: {displayTotalXof.toLocaleString("fr-FR")} XOF
                    {selectedShippingOption ? (
                      <span className="ml-1 font-normal opacity-60">
                        (incl. {selectedShippingOption.amount_xof.toLocaleString("fr-FR")} XOF shipping)
                      </span>
                    ) : null}
                  </p>
                ) : null}
                <textarea
                  maxLength={400}
                  placeholder="Note (optional)"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="w-full rounded-lg border px-2 py-1.5 text-xs"
                  rows={2}
                />
                <label className="flex items-center gap-2 text-[11px]">
                  <input type="checkbox" checked={isGift} onChange={(e) => setIsGift(e.target.checked)} />
                  Buy for someone else (gift)
                </label>
                {isGift ? (
                  <div className="space-y-2 rounded-lg border border-black/10 bg-black/[0.02] p-2">
                    <input
                      required
                      maxLength={80}
                      placeholder="Recipient name"
                      value={recipientName}
                      onChange={(e) => setRecipientName(e.target.value)}
                      className="w-full rounded-lg border px-2 py-1.5 text-xs"
                    />
                    <input
                      required
                      maxLength={24}
                      placeholder="Recipient WhatsApp / phone"
                      value={recipientPhone}
                      onChange={(e) => setRecipientPhone(e.target.value)}
                      className="w-full rounded-lg border px-2 py-1.5 text-xs"
                    />
                    <input
                      type="email"
                      maxLength={254}
                      placeholder="Recipient email (optional)"
                      value={recipientEmail}
                      onChange={(e) => setRecipientEmail(e.target.value)}
                      className="w-full rounded-lg border px-2 py-1.5 text-xs"
                    />
                    <textarea
                      maxLength={400}
                      placeholder="Gift message (optional)"
                      value={giftMessage}
                      onChange={(e) => setGiftMessage(e.target.value)}
                      className="w-full rounded-lg border px-2 py-1.5 text-xs"
                      rows={2}
                    />
                  </div>
                ) : null}
                <button
                  type="submit"
                  disabled={busy || !online}
                  className="kebu-cta w-full rounded-full px-4 py-2 text-xs font-bold disabled:opacity-50"
                >
                  {busy
                    ? "Saving…"
                    : pay === "joko" && jokoCauris
                      ? jokoCauris.payLabel
                      : pay === "joko"
                        ? "Pay in Cauris"
                        : "Place cart order"}
                </button>
                <p className="text-[9px] opacity-50">
                  Not marked paid in the browser. JOKO paid only after webhook when you choose that method.
                </p>
              </form>
            )}
            <button type="button" className="mt-3 text-[11px] underline opacity-60" onClick={() => setOpen(false)}>
              Close
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}

export function dispatchCartChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("kebu-cart-changed"));
  }
}
