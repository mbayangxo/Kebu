"use client";

import { useEffect, useMemo, useState } from "react";
import {
  commercePaymentOptions,
  defaultPaymentPreference,
  formatPaypalHint,
  mergeSiteCommerce,
  type ShopPaymentPreference,
  type SiteCommerce,
} from "@/lib/create/site-commerce";
import { useDataMode } from "@/app/components/create/data-mode-provider";
import { enqueuePlaceOrder, isBrowserOnline } from "@/lib/create/offline-queue";
import { measureResponseBytes } from "@/lib/create/kb-budget";
import { addToShopCart } from "@/lib/create/shop-cart-storage";
import { PublicShippingQuote } from "@/app/components/create/public-shipping-quote";
import type { ShippingQuote } from "@/lib/shop/shipping-corridors";
import { xofToCauris, parseXofFromLabel } from "@/lib/shop/cauris";
import { dispatchCartChanged } from "@/app/components/create/public-shop-cart";
import { ShopCheckoutEmailVerify } from "@/app/components/create/shop-checkout-email-verify";
import { OrderStatusTracker } from "@/app/components/create/order-status-tracker";
import type { ShopOrderType } from "@/lib/create/site-commerce";
import { orderTypeLabel } from "@/lib/create/site-commerce";
import {
  DeliveryAddressFields,
  emptyDeliveryDraft,
  parseDeliveryDraft,
  useDigitalProducts,
  type DeliveryDraft,
} from "@/app/components/create/delivery-address-fields";
import type { DeliveryAddress } from "@/lib/shop/delivery-address";

/** Live-site order form. Saves to shop_orders then opens WhatsApp. Never marks paid. */
export type ShopOrderFormStyle = "inline" | "sheet" | "card" | "minimal";

export function PublicShopOrder({
  subdomain,
  productId,
  variantId,
  variantName,
  productName,
  productPrice = "",
  commerce,
  orderStyle = "inline",
  ctaLabel = "Place order",
}: {
  subdomain: string;
  productId: string;
  variantId?: string;
  variantName?: string;
  productName: string;
  /** Shown in cart; optional when price is unknown. */
  productPrice?: string;
  commerce?: SiteCommerce | null;
  orderStyle?: ShopOrderFormStyle;
  ctaLabel?: string;
}) {
  const merged = useMemo(() => mergeSiteCommerce(commerce), [commerce]);
  const { mode, reportKb, online } = useDataMode();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [emailVerificationToken, setEmailVerificationToken] = useState<string | null>(null);
  const [discountCode, setDiscountCode] = useState("");
  const [note, setNote] = useState("");
  const [isGift, setIsGift] = useState(false);
  const [recipientName, setRecipientName] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [giftMessage, setGiftMessage] = useState("");
  const [qty, setQty] = useState(1);
  const [pay, setPay] = useState<ShopPaymentPreference>(() => defaultPaymentPreference(commerce));
  const [buyerCountry, setBuyerCountry] = useState("SN");
  const [shippingQuote, setShippingQuote] = useState<ShippingQuote | null>(null);
  const orderTypesEnabled = merged.orderTypesEnabled;
  const [orderType, setOrderType] = useState<ShopOrderType | "">(() => orderTypesEnabled[0] ?? "");
  const [tableNumber, setTableNumber] = useState("");
  const [deliveryCity, setDeliveryCity] = useState("");
  const [deliveryAddressLine, setDeliveryAddressLine] = useState("");
  const [deliveryLandmark, setDeliveryLandmark] = useState("");
  const [deliveryInstructions, setDeliveryInstructions] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [placedOrderId, setPlacedOrderId] = useState<string | null>(null);
  const [syncingNote, setSyncingNote] = useState<string | null>(null);
  // Stable for this form's lifetime (not regenerated per click) so that a
  // lost response followed by the buyer clicking "Place order" again is a
  // retry of the SAME attempt, not a second order — the server dedupes on
  // this id (see app/api/public/sites/[subdomain]/orders/route.ts). Mirrors
  // the cart checkout's attemptId (public-shop-cart.tsx), minus its
  // cross-reload recovery banner, which this single-item quick-buy form
  // does not have.
  const [attemptId] = useState(() => crypto.randomUUID());
  const [deliveryDraft, setDeliveryDraft] = useState<DeliveryDraft>(() => emptyDeliveryDraft("SN"));
  const [saveAddress, setSaveAddress] = useState(true);
  const [invalidAddressField, setInvalidAddressField] = useState<string | null>(null);
  // Set when the server says this order needs an address the client didn't ask for.
  const [forceAddress, setForceAddress] = useState(false);
  const digital = useDigitalProducts(subdomain, [productId], open);
  const needsAddress =
    orderType !== "pickup" &&
    orderType !== "dine_in" &&
    (forceAddress || (digital !== null && !digital.has(productId)));

  const amountXof = useMemo(() => {
    const unit = parseXofFromLabel(productPrice);
    return unit != null ? unit * qty : null;
  }, [productPrice, qty]);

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

  const selectedHint = methods.find((m) => m.id === pay)?.hint;
  const emailRequired = pay === "card" || pay === "paypal";
  const submitLabel =
    busy
      ? "Saving…"
      : !online || mode === "offline"
        ? "Queue order"
        : pay === "joko" && jokoCauris
          ? jokoCauris.payLabel
          : pay === "joko"
            ? "Pay in Cauris"
            : pay === "mbolo"
              ? "Save order + Mbolo"
              : "Save order + WhatsApp";

  function resolveClientChannel():
    | "whatsapp"
    | "web"
    | "share"
    | "social"
    | "qr"
    | "wave"
    | "joko"
    | undefined {
    if (typeof window === "undefined") return undefined;
    const from = new URLSearchParams(window.location.search).get("from")?.toLowerCase();
    if (
      from === "share" ||
      from === "social" ||
      from === "qr" ||
      from === "wave" ||
      from === "joko" ||
      from === "whatsapp" ||
      from === "web"
    ) {
      return from;
    }
    return "web";
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSyncingNote(null);

    if (emailRequired && !email.trim()) {
      setError("Email is required for card or PayPal checkout.");
      setBusy(false);
      return;
    }

    if (email.trim() && !emailVerificationToken) {
      setError("Confirm your email with the code we sent before placing the order.");
      setBusy(false);
      return;
    }

    if (orderType === "dine_in" && !tableNumber.trim()) {
      setError("Enter your table number for a dine-in order.");
      setBusy(false);
      return;
    }

    let deliveryAddress: DeliveryAddress | undefined;
    if (needsAddress) {
      const parsedAddress = parseDeliveryDraft(orderStyle !== "minimal" ? { ...deliveryDraft, countryCode: buyerCountry } : deliveryDraft, phone);
      if (!parsedAddress.ok) {
        setError(parsedAddress.error);
        setInvalidAddressField(parsedAddress.field ?? null);
        setBusy(false);
        return;
      }
      deliveryAddress = parsedAddress.address;
    }
    setInvalidAddressField(null);

    const clientChannel = resolveClientChannel();
    const deliveryAddress = {
      city: deliveryCity,
      addressLine: deliveryAddressLine,
      landmark: deliveryLandmark,
      instructions: deliveryInstructions,
    };
    const payload = {
      subdomain,
      attemptId,
      productId,
      variantId,
      productName,
      customerName: name,
      customerPhone: phone,
      customerNote: note,
      customerEmail: email.trim() || undefined,
      emailVerificationToken: emailVerificationToken ?? undefined,
      quantity: qty,
      paymentPreference: pay,
      clientChannel,
      buyerCountry,
      discountCode: discountCode.trim() || undefined,
      orderType: orderType || undefined,
      tableNumber: orderType === "dine_in" ? tableNumber.trim() : undefined,
      deliveryAddress,
      isGift,
      recipientName: isGift ? recipientName : undefined,
      recipientPhone: isGift ? recipientPhone : undefined,
      recipientEmail: isGift ? recipientEmail.trim() || undefined : undefined,
      giftMessage: isGift ? giftMessage : undefined,
      deliveryAddress,
      saveDeliveryAddress: deliveryAddress ? saveAddress : undefined,
    };

    if (isGift && (!recipientName.trim() || recipientPhone.trim().length < 8)) {
      setError("For a gift, add the recipient’s name and phone.");
      setBusy(false);
      return;
    }

    if (!isBrowserOnline() || mode === "offline" || !online) {
      enqueuePlaceOrder(payload);
      setDone(null);
      setSyncingNote(
        "Queued on this phone — not saved on Kebu yet. When you are online, tap Sync on the Data mode control.",
      );
      setBusy(false);
      return;
    }

    try {
      const res = await fetch(`/api/public/sites/${encodeURIComponent(subdomain)}/orders`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Kebu-Data-Mode": mode,
        },
          body: JSON.stringify({
          attemptId,
          productId,
          variantId: variantId ?? undefined,
          customerName: name,
          customerPhone: phone,
          customerNote: note,
          customerEmail: email.trim() || undefined,
          emailVerificationToken: emailVerificationToken ?? undefined,
          quantity: qty,
          paymentPreference: pay,
          clientChannel,
          buyerCountry,
          discountCode: discountCode.trim() || undefined,
          orderType: orderType || undefined,
          tableNumber: orderType === "dine_in" ? tableNumber.trim() : undefined,
          deliveryAddress,
          isGift,
          recipientName: isGift ? recipientName : undefined,
          recipientPhone: isGift ? recipientPhone : undefined,
          recipientEmail: isGift ? recipientEmail.trim() || undefined : undefined,
          giftMessage: isGift ? giftMessage : undefined,
          deliveryAddress,
          saveDeliveryAddress: deliveryAddress ? saveAddress : undefined,
        }),
      });
      const bytes = await measureResponseBytes(res);
      reportKb("place_order", bytes);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.code === "delivery_address_required") setForceAddress(true);
        setError(typeof data.error === "string" ? data.error : "Could not place order.");
        return;
      }
      const giftExtra =
        typeof data.giftPath === "string"
          ? ` Share with recipient: ${typeof window !== "undefined" ? window.location.origin : ""}${data.giftPath}`
          : "";
      setDone((typeof data.message === "string" ? data.message : "Order saved.") + giftExtra);
      if (typeof data.orderId === "string") setPlacedOrderId(data.orderId);
      if (typeof data.paymentUrl === "string" && data.paymentUrl.startsWith("http")) {
        window.location.href = data.paymentUrl;
        return;
      }
      if (typeof data.mboloHref === "string" && data.mboloHref.startsWith("https://")) {
        window.open(data.mboloHref, "_blank", "noopener,noreferrer");
      } else if (typeof data.whatsappHref === "string" && data.whatsappHref.startsWith("https://")) {
        window.open(data.whatsappHref, "_blank", "noopener,noreferrer");
      }
    } catch {
      enqueuePlaceOrder(payload);
      setSyncingNote(
        "Network failed — order queued locally (not saved on server yet). Sync when you reconnect.",
      );
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    const [msg, giftPart] = done.split(" Share with recipient: ");
    return (
      <div className="mt-2 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-left space-y-1.5">
        <div className="flex items-center gap-2">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
            <circle cx="8" cy="8" r="8" fill="#16A34A"/>
            <path d="M5 8l2 2 4-4" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
          <p className="text-[12px] font-bold text-green-800">Order placed!</p>
        </div>
        <p className="text-[11px] text-green-700 leading-relaxed">{msg}</p>
        {giftPart ? (
          <p className="text-[10px] text-green-600 break-all">
            Gift link: <span className="underline">{giftPart}</span>
          </p>
        ) : null}
        <p className="text-[10px] text-green-600">The seller will contact you on WhatsApp to confirm.</p>
        {placedOrderId && orderType ? <OrderStatusTracker subdomain={subdomain} orderId={placedOrderId} /> : null}
      </div>
    );
  }

  if (syncingNote) {
    return <p className="text-[11px] mt-2 opacity-80" style={{ color: "#B45309" }}>{syncingNote}</p>;
  }

  if (!open) {
    return (
      <div className="kebu-shop-order-actions flex flex-wrap gap-2">
        <button
          type="button"
          className={`kebu-cta inline-block text-xs font-bold ${
            orderStyle === "minimal" ? "rounded px-3 py-1.5 underline-offset-2" : "rounded-full px-4 py-2"
          }`}
          onClick={() => setOpen(true)}
        >
          {ctaLabel.trim() || "Place order"}
        </button>
        <button
          type="button"
          className={`kebu-shop-add-cart inline-block text-xs font-bold border border-current opacity-90 ${
            orderStyle === "minimal" ? "rounded px-3 py-1.5" : "rounded-full px-4 py-2"
          }`}
          onClick={() => {
            addToShopCart(subdomain, {
              productId,
              variantId: variantId ?? null,
              variantName,
              productName,
              priceLabel: productPrice,
              quantity: 1,
            });
            dispatchCartChanged();
          }}
        >
          Add to cart
        </button>
      </div>
    );
  }

  const formInner = (
    <>
      <p className="text-[10px] font-bold uppercase tracking-wider opacity-60">Order {productName}</p>
      {merged.customCheckoutNote?.trim() ? (
        <p className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800 leading-relaxed whitespace-pre-wrap">
          {merged.customCheckoutNote.trim()}
        </p>
      ) : null}
      <input
        required
        maxLength={80}
        placeholder="Your name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        className="w-full rounded-lg border border-black/15 bg-white px-2 py-1.5 text-xs text-black"
      />
      <input
        required
        maxLength={24}
        placeholder="WhatsApp / phone (for delivery texts)"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        className="w-full rounded-lg border border-black/15 bg-white px-2 py-1.5 text-xs text-black"
      />
      {orderStyle !== "minimal" || emailRequired ? (
        <ShopCheckoutEmailVerify
          subdomain={subdomain}
          email={email}
          onEmailChange={setEmail}
          verifiedToken={emailVerificationToken}
          onVerified={setEmailVerificationToken}
          required={emailRequired}
        />
      ) : null}
      {orderStyle !== "minimal" ? (
        <input
          maxLength={32}
          placeholder="Discount code (optional)"
          value={discountCode}
          onChange={(e) => setDiscountCode(e.target.value.toUpperCase())}
          className="w-full rounded-lg border border-black/15 bg-white px-2 py-1.5 text-xs text-black tracking-wide"
          autoCapitalize="characters"
        />
      ) : null}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setQty((q) => Math.max(1, q - 1))}
          className="flex h-7 w-7 items-center justify-center rounded-full border border-black/15 bg-white text-sm font-bold leading-none"
          aria-label="Decrease quantity"
        >−</button>
        <span className="w-6 text-center text-xs font-semibold tabular-nums">{qty}</span>
        <button
          type="button"
          onClick={() => setQty((q) => Math.min(20, q + 1))}
          className="flex h-7 w-7 items-center justify-center rounded-full border border-black/15 bg-white text-sm font-bold leading-none"
          aria-label="Increase quantity"
        >+</button>
        <span className="text-[10px] opacity-50">qty</span>
      </div>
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
                  name="kebu-order-type"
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
              className="w-full rounded-lg border border-black/15 bg-white px-2 py-1.5 text-xs text-black"
            />
          ) : null}
        </fieldset>
      ) : null}
      {orderStyle !== "minimal" ? (
        <PublicShippingQuote
          subdomain={subdomain}
          sellerCountry="SN"
          onChange={({ buyerCountry: c, quote }) => {
            setBuyerCountry(c);
            setShippingQuote(quote);
            setDeliveryDraft((d) => (d.city || d.area ? d : { ...d, countryCode: c }));
          }}
        />
      ) : null}
      {shippingQuote ? (
        <p className="text-[10px] opacity-70">Quoted shipping will be saved with your order.</p>
      ) : null}
      {needsAddress ? (
        <DeliveryAddressFields
          value={deliveryDraft}
          onChange={(next) => {
            setDeliveryDraft(next);
            setInvalidAddressField(null);
          }}
          lockedCountryCode={orderStyle !== "minimal" ? buyerCountry : undefined}
          saveToBook={saveAddress}
          onSaveToBookChange={setSaveAddress}
          buyerPhone={phone}
          invalidField={invalidAddressField}
        />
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
                name="kebu-pay"
                className="mt-0.5"
                checked={pay === m.id}
                onChange={() => setPay(m.id)}
              />
              <span className="min-w-0 flex-1">
                <span className="font-semibold">
                  {m.label}
                  {m.recommended ? (
                    <span className="ml-1 text-[9px] font-bold uppercase tracking-wider opacity-60">
                      Recommended
                    </span>
                  ) : null}
                </span>
                {m.hint && pay === m.id ? (
                  <span className="mt-0.5 block text-[10px] leading-relaxed opacity-70">{m.hint}</span>
                ) : null}
              </span>
            </label>
          ))}
        </fieldset>
      ) : null}
      {methods.length === 1 && selectedHint ? (
        <p className="text-[10px] leading-relaxed opacity-70">{selectedHint}</p>
      ) : null}
      {pay === "paypal" && merged.paypalHandle.trim() ? (
        <p className="text-[10px] leading-relaxed opacity-80">
          PayPal: {formatPaypalHint(merged.paypalHandle)}
        </p>
      ) : null}
      {pay === "card" && (merged.cardInstructions.trim() || merged.paymentInstructions.trim()) ? (
        <p className="text-[10px] leading-relaxed opacity-80">
          {merged.cardInstructions.trim() || merged.paymentInstructions.trim()}
        </p>
      ) : null}
      {orderStyle !== "minimal" ? (
        <textarea
          maxLength={400}
          placeholder="Note (optional)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="w-full rounded-lg border border-black/15 bg-white px-2 py-1.5 text-xs text-black"
          rows={2}
        />
      ) : null}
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
            className="w-full rounded-lg border border-black/15 bg-white px-2 py-1.5 text-xs text-black"
          />
          <input
            required
            maxLength={24}
            placeholder="Recipient WhatsApp / phone"
            value={recipientPhone}
            onChange={(e) => setRecipientPhone(e.target.value)}
            className="w-full rounded-lg border border-black/15 bg-white px-2 py-1.5 text-xs text-black"
          />
          <input
            type="email"
            maxLength={254}
            placeholder="Recipient email (optional)"
            value={recipientEmail}
            onChange={(e) => setRecipientEmail(e.target.value)}
            className="w-full rounded-lg border border-black/15 bg-white px-2 py-1.5 text-xs text-black"
          />
          <textarea
            maxLength={400}
            placeholder="Gift message (optional)"
            value={giftMessage}
            onChange={(e) => setGiftMessage(e.target.value)}
            className="w-full rounded-lg border border-black/15 bg-white px-2 py-1.5 text-xs text-black"
            rows={2}
          />
        </div>
      ) : null}
      {error ? <p className="text-[11px]" style={{ color: "#8B1E1E" }}>{error}</p> : null}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={busy}
          className="kebu-cta rounded-full px-3 py-1.5 text-[10px] font-bold disabled:opacity-50"
        >
          {submitLabel}
        </button>
        <button
          type="button"
          className="text-[10px] underline opacity-60"
          onClick={() => setOpen(false)}
        >
          Cancel
        </button>
      </div>
    </>
  );

  if (orderStyle === "sheet") {
    return (
      <div className="kebu-order-sheet-root" role="dialog" aria-label={`Order ${productName}`}>
        <button
          type="button"
          className="kebu-order-sheet-backdrop"
          aria-label="Close"
          onClick={() => setOpen(false)}
        />
        <form
          onSubmit={(e) => void submit(e)}
          className="kebu-order-sheet-panel space-y-2 text-left"
        >
          {formInner}
        </form>
      </div>
    );
  }

  const formClass =
    orderStyle === "card"
      ? "mt-3 space-y-2 text-left rounded-xl border border-black/12 bg-white/95 p-3 shadow-sm"
      : orderStyle === "minimal"
        ? "mt-2 space-y-1.5 text-left"
        : "mt-3 space-y-2 text-left";

  return (
    <form onSubmit={(e) => void submit(e)} className={formClass}>
      {formInner}
    </form>
  );
}
