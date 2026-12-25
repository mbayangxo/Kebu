"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { StudioWorldNav } from "@/app/components/studio/studio-world-nav";
import { KEBU } from "@/lib/kebu-brand";
import { adTemplateFromCanvas, type AdTemplatePayload } from "@/lib/studio/ad-concepts";
import { canvasDocumentSchema } from "@/lib/studio/canvas-document";

type DeveloperAsset = {
  id: string;
  kind: "photo" | "font" | "pattern" | "texture" | "model" | "environment" | "animation" | "transition" | "template" | "sticker" | "effect" | "motion_preset" | "component" | "ad_template";
  name: string;
  status: "draft" | "pending_review" | "published" | "rejected" | "archived";
  acquireCount: number;
  priceCents: number;
};

/** model/environment/template go to a human reviewer instead of publishing instantly — see lib/studio/creative-assets-marketplace.ts. */
const REVIEWED_KINDS: ReadonlySet<DeveloperAsset["kind"]> = new Set(["model", "environment", "template"]);

/** motion_preset/component/ad_template are a saved template (payload), not a file — see PAYLOAD_CREATIVE_ASSET_KINDS. */
const PAYLOAD_KINDS: ReadonlySet<DeveloperAsset["kind"]> = new Set(["motion_preset", "component", "ad_template"]);

const ASSET_KINDS: readonly DeveloperAsset["kind"][] = [
  "photo", "font", "pattern", "texture", "model", "environment", "animation", "transition", "template", "sticker", "effect", "motion_preset", "component", "ad_template",
];
function isAssetKind(value: string): value is DeveloperAsset["kind"] {
  return (ASSET_KINDS as readonly string[]).includes(value);
}

type SavedPreset = { id: string; name: string; sourceType: string; payload: unknown };
type CodeProjectSummary = { id: string; title: string; revision: number };
type ComponentTemplate = { id: string; name: string; html: string; css: string; props: unknown[] };
type AdCampaignSummary = { id: string; title: string };
type AdCampaignDesign = { id: string; title: string; design_type: string };

type DeveloperProfile = { id: string; displayName: string; status: string } | null;

type PayoutSettings = {
  payoutMethod: "wave" | "orange_money" | null;
  payoutPhone: string | null;
  payoutAccountName: string | null;
  complete: boolean;
};

type PayoutRequest = {
  id: string;
  amountCents: number;
  currency: string;
  method: string;
  status: "requested" | "processing" | "paid" | "failed";
  requestedAt: string;
  processedAt: string | null;
  failureReason: string | null;
};

type EarningsSummary = {
  grossSalesUsdCents: number;
  sellerShareUsdCents: number;
  claimedUsdCents: number;
  availableUsdCents: number;
};

function formatXof(cents: number): string {
  return `${Math.round(cents).toLocaleString()} XOF`;
}

function formatUsd(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

export default function StudioAssetSellPage() {
  return (
    <Suspense fallback={<div className="min-h-screen" style={{ background: KEBU.cream }} />}>
      <StudioAssetSellInner />
    </Suspense>
  );
}

function StudioAssetSellInner() {
  const searchParams = useSearchParams();
  const [profile, setProfile] = useState<DeveloperProfile>(null);
  const [items, setItems] = useState<DeveloperAsset[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [displayName, setDisplayName] = useState("");
  const [kind, setKind] = useState<DeveloperAsset["kind"]>("pattern");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [fileUrl, setFileUrl] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const [priceXof, setPriceXof] = useState("");

  // motion_preset / component publish from the owner's own saved sources,
  // never a hand-typed payload — see PAYLOAD_KINDS.
  const [savedPresets, setSavedPresets] = useState<SavedPreset[] | null>(null);
  const [selectedPresetId, setSelectedPresetId] = useState("");
  const [codeProjects, setCodeProjects] = useState<CodeProjectSummary[] | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [projectComponents, setProjectComponents] = useState<ComponentTemplate[] | null>(null);
  const [selectedComponentId, setSelectedComponentId] = useState("");
  const [componentsLoadedFor, setComponentsLoadedFor] = useState("");

  // ad_template publishes from one of the seller's own already-generated Advertising &
  // Campaign Studio designs (campaign -> design -> that design's real adCreative inputs),
  // never a hand-typed payload — see PAYLOAD_KINDS.
  const [adCampaigns, setAdCampaigns] = useState<AdCampaignSummary[] | null>(null);
  const [selectedAdCampaignId, setSelectedAdCampaignId] = useState("");
  const [adCampaignDesigns, setAdCampaignDesigns] = useState<AdCampaignDesign[] | null>(null);
  const [selectedAdDesignId, setSelectedAdDesignId] = useState("");
  const [adTemplatePreview, setAdTemplatePreview] = useState<{ ok: true; payload: AdTemplatePayload } | { ok: false; error: string } | null>(null);

  useEffect(() => {
    if (kind !== "ad_template" || adCampaigns !== null) return;
    fetch("/api/studio/campaigns", { credentials: "include" })
      .then((res) => res.json())
      .then((data) => setAdCampaigns(Array.isArray(data.campaigns) ? data.campaigns.map((c: { id: string; title: string }) => ({ id: c.id, title: c.title })) : []))
      .catch(() => setAdCampaigns([]));
  }, [kind, adCampaigns]);

  useEffect(() => {
    setSelectedAdDesignId("");
    setAdCampaignDesigns(null);
    setAdTemplatePreview(null);
    if (!selectedAdCampaignId) return;
    fetch(`/api/studio/campaigns/${selectedAdCampaignId}`, { credentials: "include" })
      .then((res) => res.json())
      .then((data) => setAdCampaignDesigns(Array.isArray(data.designs) ? data.designs : []))
      .catch(() => setAdCampaignDesigns([]));
  }, [selectedAdCampaignId]);

  useEffect(() => {
    setAdTemplatePreview(null);
    if (!selectedAdDesignId) return;
    fetch(`/api/create/designs/${selectedAdDesignId}`, { credentials: "include" })
      .then((res) => res.json())
      .then((data) => {
        const parsed = canvasDocumentSchema.safeParse(data.design?.canvas);
        if (!parsed.success) {
          setAdTemplatePreview({ ok: false, error: "Could not read this design's canvas." });
          return;
        }
        setAdTemplatePreview(adTemplateFromCanvas(parsed.data, name || "Ad template"));
      })
      .catch(() => setAdTemplatePreview({ ok: false, error: "Could not load this design." }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-running on every `name` keystroke would refetch the design pointlessly; the name is only read once the fetch resolves.
  }, [selectedAdDesignId]);

  useEffect(() => {
    if (kind !== "motion_preset" || savedPresets !== null) return;
    fetch("/api/create/presets", { credentials: "include" })
      .then((res) => res.json())
      .then((data) => setSavedPresets(Array.isArray(data.presets) ? data.presets : []))
      .catch(() => setSavedPresets([]));
  }, [kind, savedPresets]);

  useEffect(() => {
    if (kind !== "component" || codeProjects !== null) return;
    fetch("/api/code", { credentials: "include" })
      .then((res) => res.json())
      .then((data) => setCodeProjects(Array.isArray(data.workspaces) ? data.workspaces : []))
      .catch(() => setCodeProjects([]));
  }, [kind, codeProjects]);

  // Reset the stale component choice as soon as render sees a different project
  // selected — not in an effect that would run an extra render cycle after the
  // switch is already visible.
  if (componentsLoadedFor !== selectedProjectId) {
    setComponentsLoadedFor(selectedProjectId);
    setSelectedComponentId("");
    setProjectComponents(null);
  }
  useEffect(() => {
    if (!selectedProjectId) return;
    fetch(`/api/code?id=${selectedProjectId}`, { credentials: "include" })
      .then((res) => res.json())
      .then((data) => setProjectComponents(Array.isArray(data.workspace?.components) ? data.workspace.components : []))
      .catch(() => setProjectComponents([]));
  }, [selectedProjectId]);

  const [payout, setPayout] = useState<PayoutSettings | null>(null);
  const [liveDisbursement, setLiveDisbursement] = useState<{ wave: boolean; orange_money: boolean } | null>(null);
  const [payoutMethod, setPayoutMethod] = useState<"wave" | "orange_money">("wave");
  const [payoutPhone, setPayoutPhone] = useState("");
  const [payoutAccountName, setPayoutAccountName] = useState("");
  const [payoutBusy, setPayoutBusy] = useState(false);
  const [payouts, setPayouts] = useState<PayoutRequest[] | null>(null);
  const [earnings, setEarnings] = useState<EarningsSummary | null>(null);
  const [requestAmount, setRequestAmount] = useState("");

  async function refresh() {
    const res = await fetch("/api/studio/creative-assets/developer", { credentials: "include" });
    const data = await res.json().catch(() => ({}));
    setProfile(data.profile ?? null);
    setItems(Array.isArray(data.items) ? data.items : []);
    setLoaded(true);
  }

  async function refreshPayoutSettings() {
    const res = await fetch("/api/developer/payout-settings", { credentials: "include" });
    const data = await res.json().catch(() => ({}));
    setPayout(data.settings ?? null);
    setLiveDisbursement(data.liveDisbursement ?? null);
    if (data.settings?.payoutMethod) setPayoutMethod(data.settings.payoutMethod);
    if (data.settings?.payoutPhone) setPayoutPhone(data.settings.payoutPhone);
    if (data.settings?.payoutAccountName) setPayoutAccountName(data.settings.payoutAccountName);
  }

  async function refreshPayouts() {
    const res = await fetch("/api/developer/payouts", { credentials: "include" });
    const data = await res.json().catch(() => ({}));
    setPayouts(Array.isArray(data.items) ? data.items : []);
    setEarnings(data.earnings ?? null);
  }

  useEffect(() => {
    void refresh();
    void refreshPayoutSettings();
    void refreshPayouts();
  }, []);

  // Pre-fills the listing form from a real, already-uploaded file — e.g. the
  // Emoji & Sticker Studio's "Publish to marketplace" action, which uploads
  // through the existing /api/studio/upload route and hands off here with
  // the real hosted URL. Additive: the form works exactly as before with no
  // query params, and this never submits anything by itself — pricing and
  // licensing stay an explicit choice on this page.
  useEffect(() => {
    const paramKind = searchParams.get("kind");
    const paramFileUrl = searchParams.get("fileUrl");
    const paramPreviewUrl = searchParams.get("previewUrl");
    const paramName = searchParams.get("name");
    if (paramKind && isAssetKind(paramKind)) setKind(paramKind);
    if (paramFileUrl) setFileUrl(paramFileUrl);
    if (paramPreviewUrl) setPreviewUrl(paramPreviewUrl);
    if (paramName) setName(paramName);
  }, [searchParams]);

  async function savePayoutSettings(event: React.FormEvent) {
    event.preventDefault();
    setPayoutBusy(true);
    setError(null);
    setNote(null);
    try {
      const res = await fetch("/api/developer/payout-settings", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method: payoutMethod, phone: payoutPhone.trim(), accountName: payoutAccountName.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "Could not save payout settings.");
      setNote("Payout destination saved. You can now publish paid listings.");
      await refreshPayoutSettings();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save payout settings.");
    } finally {
      setPayoutBusy(false);
    }
  }

  async function requestPayout(event: React.FormEvent) {
    event.preventDefault();
    const amountCents = Math.round(Number(requestAmount) * 100);
    if (!Number.isFinite(amountCents) || amountCents <= 0) {
      setError("Enter a payout amount greater than zero.");
      return;
    }
    setPayoutBusy(true);
    setError(null);
    setNote(null);
    try {
      const res = await fetch("/api/developer/payouts", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amountCents, currency: "USD" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "Could not request a payout.");
      setRequestAmount("");
      setNote("Payout requested — it'll show below once processed.");
      await refreshPayouts();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not request a payout.");
    } finally {
      setPayoutBusy(false);
    }
  }

  async function publish(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const priceCents = priceXof.trim() ? Math.round(Number(priceXof) * 1) : 0;
      if (priceXof.trim() && (!Number.isFinite(priceCents) || priceCents <= 0)) {
        throw new Error("Price must be a positive XOF amount, or leave it blank for free.");
      }
      let payload: unknown;
      if (kind === "motion_preset") {
        const preset = (savedPresets ?? []).find((p) => p.id === selectedPresetId);
        if (!preset) throw new Error("Choose one of your saved presets to publish.");
        payload = preset.payload;
      } else if (kind === "component") {
        const component = (projectComponents ?? []).find((c) => c.id === selectedComponentId);
        if (!component) throw new Error("Choose one of your Kebu Code project's components to publish.");
        const { id: _componentId, ...draft } = component;
        void _componentId;
        payload = draft;
      } else if (kind === "ad_template") {
        if (!adTemplatePreview?.ok) throw new Error("Choose one of your generated ad concepts to publish.");
        payload = { ...adTemplatePreview.payload, name: name.trim().slice(0, 80) || adTemplatePreview.payload.name };
      }
      const res = await fetch("/api/studio/creative-assets/developer", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: profile ? undefined : displayName.trim() || undefined,
          kind,
          name: name.trim(),
          description: description.trim() || undefined,
          fileUrl: PAYLOAD_KINDS.has(kind) ? undefined : fileUrl.trim(),
          payload: PAYLOAD_KINDS.has(kind) ? payload : undefined,
          previewUrl: previewUrl.trim() || undefined,
          priceCents,
          publish: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "Could not publish this asset.");
      setName("");
      setDescription("");
      setFileUrl("");
      setPreviewUrl("");
      setPriceXof("");
      setSelectedPresetId("");
      setSelectedProjectId("");
      setSelectedComponentId("");
      const notes = [typeof data.message === "string" ? data.message : null, typeof data.warning === "string" ? data.warning : null].filter(Boolean);
      if (notes.length) setNote(notes.join(" "));
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not publish this asset.");
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(id: string, status: DeveloperAsset["status"]) {
    setError(null);
    const res = await fetch(`/api/studio/creative-assets/${id}`, {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(typeof data.error === "string" ? data.error : "Could not update this listing.");
      return;
    }
    await refresh();
  }

  return (
    <div className="min-h-screen bg-[#FFFCF8] text-black">
      <StudioWorldNav />
      <main className="mx-auto max-w-[920px] px-4 py-7 sm:px-7 lg:px-10">
        <header className="mb-7 border-b pb-6" style={{ borderColor: KEBU.borders.default }}>
          <p className="text-[10px] font-black uppercase tracking-[.18em]" style={{ color: KEBU.orange }}>Sell on Kebu</p>
          <h1 className="mt-2 text-4xl font-black tracking-[-.04em] sm:text-5xl">Publish a creative asset.</h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed" style={{ color: KEBU.muted }}>
            Publish for free, or set a price once your payout destination is on file. <Link href="/studio/assets/marketplace" className="underline">Browse the marketplace</Link> to see what&apos;s already there.
          </p>

          <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[
              { label: "Revenue split", value: "85 / 15", note: "You keep 85% of every sale" },
              { label: "Payout", value: "Wave / OM", note: "Set your payout destination below" },
              { label: "Audience", value: "Africa", note: "Côte d'Ivoire, Sénégal & beyond" },
            ].map((stat) => (
              <div key={stat.label} className="rounded-2xl p-4" style={{ background: "#fff", border: `1px solid ${KEBU.borders.default}` }}>
                <p className="text-2xl font-black" style={{ color: KEBU.black }}>{stat.value}</p>
                <p className="mt-0.5 text-[10px] font-bold uppercase tracking-wider" style={{ color: KEBU.muted }}>{stat.label}</p>
                <p className="mt-1 text-[11px]" style={{ color: KEBU.muted }}>{stat.note}</p>
              </div>
            ))}
          </div>
        </header>

        {error ? <div role="alert" className="mb-5 rounded-[16px] border px-4 py-3 text-xs font-semibold" style={{ borderColor: KEBU.status.errorBorder, background: KEBU.status.errorBg, color: KEBU.status.errorText }}>{error}</div> : null}
        {note ? <div role="status" className="mb-5 rounded-[16px] border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">{note}</div> : null}

        <section className="mb-10 rounded-[20px] border p-5" style={{ borderColor: KEBU.borders.default }}>
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-sm font-black">Payout settings</h2>
            <span className="rounded-full px-3 py-1 text-[9px] font-black uppercase tracking-wide" style={{ background: payout?.complete ? "#DEF7EC" : "#FDF2E8", color: payout?.complete ? "#03543F" : "#9A4A0B" }}>
              {payout?.complete ? "Ready to sell" : "Not set up"}
            </span>
          </div>
          {liveDisbursement && !liveDisbursement.wave && !liveDisbursement.orange_money ? (
            <p className="mb-4 rounded-[14px] border px-4 py-3 text-[11px]" style={{ borderColor: KEBU.borders.default, color: KEBU.muted }}>
              Automatic instant payouts aren&apos;t connected yet (Wave and Orange Money disbursement both require a merchant contract Kebu hasn&apos;t set up). Your payout destination is still saved for real, and requests you make below are recorded for a Kebu team member to send by hand until that connection is live.
            </p>
          ) : null}
          <form onSubmit={(e) => void savePayoutSettings(e)} className="grid gap-4 sm:grid-cols-3">
            <label className="block">
              <span className="text-[9px] font-black uppercase tracking-[.14em]" style={{ color: KEBU.muted }}>Method</span>
              <select value={payoutMethod} onChange={(e) => setPayoutMethod(e.target.value as "wave" | "orange_money")} className="mt-2 min-h-11 w-full rounded-xl border px-3 text-sm" style={{ borderColor: KEBU.borders.default }}>
                <option value="wave">Wave</option>
                <option value="orange_money">Orange Money</option>
              </select>
            </label>
            <label className="block">
              <span className="text-[9px] font-black uppercase tracking-[.14em]" style={{ color: KEBU.muted }}>Phone number</span>
              <input required value={payoutPhone} onChange={(e) => setPayoutPhone(e.target.value)} placeholder="+221 7X XXX XX XX" className="mt-2 min-h-11 w-full rounded-xl border px-3 text-sm" style={{ borderColor: KEBU.borders.default }} />
            </label>
            <label className="block">
              <span className="text-[9px] font-black uppercase tracking-[.14em]" style={{ color: KEBU.muted }}>Name on account</span>
              <input required value={payoutAccountName} onChange={(e) => setPayoutAccountName(e.target.value)} placeholder="As it appears on the account" className="mt-2 min-h-11 w-full rounded-xl border px-3 text-sm" style={{ borderColor: KEBU.borders.default }} />
            </label>
            <div className="sm:col-span-3">
              <button type="submit" disabled={payoutBusy || !payoutPhone.trim() || !payoutAccountName.trim()} className="min-h-11 rounded-full px-6 text-[10px] font-black uppercase tracking-[.12em] text-white disabled:opacity-40" style={{ background: KEBU.black }}>
                {payoutBusy ? "Saving…" : "Save payout destination"}
              </button>
            </div>
          </form>

          {payout?.complete ? (
            <div className="mt-6 border-t pt-5" style={{ borderColor: KEBU.borders.default }}>
              <h3 className="mb-3 text-[11px] font-black uppercase tracking-wide">Earnings &amp; payouts</h3>
              {earnings ? (
                <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-2xl p-3" style={{ background: KEBU.cream, border: `1px solid ${KEBU.borders.default}` }}>
                    <p className="text-[9px] font-bold uppercase tracking-wider" style={{ color: KEBU.muted }}>Total sold (your 85%)</p>
                    <p className="mt-1 text-lg font-black">{formatUsd(earnings.sellerShareUsdCents)}</p>
                  </div>
                  <div className="rounded-2xl p-3" style={{ background: KEBU.cream, border: `1px solid ${KEBU.borders.default}` }}>
                    <p className="text-[9px] font-bold uppercase tracking-wider" style={{ color: KEBU.muted }}>Already requested/paid</p>
                    <p className="mt-1 text-lg font-black">{formatUsd(earnings.claimedUsdCents)}</p>
                  </div>
                  <div className="rounded-2xl p-3" style={{ background: "#f0fdf4", border: `1px solid ${KEBU.borders.default}` }}>
                    <p className="text-[9px] font-bold uppercase tracking-wider" style={{ color: KEBU.muted }}>Available to request</p>
                    <p className="mt-1 text-lg font-black">{formatUsd(earnings.availableUsdCents)}</p>
                  </div>
                </div>
              ) : null}
              <form onSubmit={(e) => void requestPayout(e)} className="flex flex-wrap items-end gap-3">
                <label className="block">
                  <span className="text-[9px] font-black uppercase tracking-[.14em]" style={{ color: KEBU.muted }}>Amount (USD)</span>
                  <input
                    type="number"
                    min={0.01}
                    step={0.01}
                    max={earnings ? earnings.availableUsdCents / 100 : undefined}
                    value={requestAmount}
                    onChange={(e) => setRequestAmount(e.target.value)}
                    placeholder="5.00"
                    className="mt-2 min-h-11 w-40 rounded-xl border px-3 text-sm"
                    style={{ borderColor: KEBU.borders.default }}
                  />
                </label>
                <button
                  type="submit"
                  disabled={payoutBusy || !requestAmount.trim() || (earnings ? earnings.availableUsdCents <= 0 : false)}
                  className="min-h-11 rounded-full px-5 text-[10px] font-black uppercase tracking-[.12em] text-white disabled:opacity-40"
                  style={{ background: "linear-gradient(90deg,#FF6A00,#FF1F1F)" }}
                >
                  Request payout
                </button>
              </form>
              {earnings && earnings.availableUsdCents <= 0 ? (
                <p className="mt-2 text-[10px]" style={{ color: KEBU.muted }}>No balance available yet — this fills as your listings sell.</p>
              ) : null}

              {payouts && payouts.length > 0 ? (
                <ul className="mt-4 space-y-2">
                  {payouts.map((p) => (
                    <li key={p.id} className="flex items-center justify-between rounded-xl border px-3 py-2 text-[11px]" style={{ borderColor: KEBU.borders.default }}>
                      <span>{p.currency === "USD" ? formatUsd(p.amountCents) : formatXof(p.amountCents)} via {p.method === "wave" ? "Wave" : "Orange Money"}</span>
                      <span className="font-black uppercase tracking-wide" style={{ color: p.status === "paid" ? "#059669" : p.status === "failed" ? "#DC2626" : KEBU.muted }}>{p.status}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </section>

        {loaded && !profile ? (
          <div className="mb-6 rounded-[18px] border p-4" style={{ borderColor: KEBU.borders.default }}>
            <label className="block">
              <span className="text-[9px] font-black uppercase tracking-[.14em]" style={{ color: KEBU.muted }}>Your developer name</span>
              <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Shown next to your listings" className="mt-2 min-h-11 w-full border-b bg-transparent text-sm font-semibold outline-none" style={{ borderColor: KEBU.borders.default }} />
            </label>
          </div>
        ) : null}

        <form onSubmit={(e) => void publish(e)} className="mb-10 space-y-4 rounded-[20px] border p-5" style={{ borderColor: KEBU.borders.default }}>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="text-[9px] font-black uppercase tracking-[.14em]" style={{ color: KEBU.muted }}>Kind</span>
              <select value={kind} onChange={(e) => setKind(e.target.value as DeveloperAsset["kind"])} className="mt-2 min-h-11 w-full rounded-xl border px-3 text-sm" style={{ borderColor: KEBU.borders.default }}>
                <option value="pattern">Pattern</option>
                <option value="texture">Texture</option>
                <option value="photo">Photo</option>
                <option value="font">Font</option>
                <option value="sticker">Sticker</option>
                <option value="effect">Effect</option>
                <option value="transition">Transition</option>
                <option value="animation">Animation</option>
                <option value="model">3D model — reviewed before going live</option>
                <option value="environment">3D environment — reviewed before going live</option>
                <option value="template">Template — reviewed before going live</option>
                <option value="motion_preset">Motion preset — from one of your saved presets</option>
                <option value="component">Component — from one of your Kebu Code projects</option>
                <option value="ad_template">Ad template — from one of your campaign's ad concepts</option>
              </select>
              {REVIEWED_KINDS.has(kind) ? (
                <span className="mt-1 block text-[10px]" style={{ color: KEBU.muted }}>
                  A Kebu reviewer checks this kind before it's visible in the marketplace.
                </span>
              ) : null}
            </label>
            <label className="block">
              <span className="text-[9px] font-black uppercase tracking-[.14em]" style={{ color: KEBU.muted }}>Name</span>
              <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Kente stripe" className="mt-2 min-h-11 w-full rounded-xl border px-3 text-sm" style={{ borderColor: KEBU.borders.default }} />
            </label>
          </div>
          <label className="block">
            <span className="text-[9px] font-black uppercase tracking-[.14em]" style={{ color: KEBU.muted }}>Description (optional)</span>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className="mt-2 w-full rounded-xl border p-3 text-sm" style={{ borderColor: KEBU.borders.default }} />
          </label>
          {kind === "motion_preset" ? (
            <label className="block">
              <span className="text-[9px] font-black uppercase tracking-[.14em]" style={{ color: KEBU.muted }}>Your saved preset</span>
              <select required value={selectedPresetId} onChange={(e) => setSelectedPresetId(e.target.value)} className="mt-2 min-h-11 w-full rounded-xl border px-3 text-sm" style={{ borderColor: KEBU.borders.default }}>
                <option value="">Choose a saved preset…</option>
                {(savedPresets ?? []).map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
              {savedPresets !== null && savedPresets.length === 0 ? (
                <span className="mt-1 block text-[10px]" style={{ color: KEBU.muted }}>You have no saved presets yet — save one from Builder's inspector first.</span>
              ) : null}
            </label>
          ) : kind === "component" ? (
            <>
              <label className="block">
                <span className="text-[9px] font-black uppercase tracking-[.14em]" style={{ color: KEBU.muted }}>Kebu Code project</span>
                <select value={selectedProjectId} onChange={(e) => setSelectedProjectId(e.target.value)} className="mt-2 min-h-11 w-full rounded-xl border px-3 text-sm" style={{ borderColor: KEBU.borders.default }}>
                  <option value="">Choose a project…</option>
                  {(codeProjects ?? []).map((p) => (
                    <option key={p.id} value={p.id}>{p.title}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-[9px] font-black uppercase tracking-[.14em]" style={{ color: KEBU.muted }}>Component</span>
                <select required value={selectedComponentId} onChange={(e) => setSelectedComponentId(e.target.value)} disabled={!selectedProjectId} className="mt-2 min-h-11 w-full rounded-xl border px-3 text-sm disabled:opacity-40" style={{ borderColor: KEBU.borders.default }}>
                  <option value="">Choose a component…</option>
                  {(projectComponents ?? []).map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
                {selectedProjectId && projectComponents !== null && projectComponents.length === 0 ? (
                  <span className="mt-1 block text-[10px]" style={{ color: KEBU.muted }}>This project has no components in its library yet — build one in Kebu Code first.</span>
                ) : null}
              </label>
            </>
          ) : kind === "ad_template" ? (
            <>
              <label className="block">
                <span className="text-[9px] font-black uppercase tracking-[.14em]" style={{ color: KEBU.muted }}>Campaign</span>
                <select value={selectedAdCampaignId} onChange={(e) => setSelectedAdCampaignId(e.target.value)} className="mt-2 min-h-11 w-full rounded-xl border px-3 text-sm" style={{ borderColor: KEBU.borders.default }}>
                  <option value="">Choose a campaign…</option>
                  {(adCampaigns ?? []).map((c) => (
                    <option key={c.id} value={c.id}>{c.title}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-[9px] font-black uppercase tracking-[.14em]" style={{ color: KEBU.muted }}>Ad concept</span>
                <select required value={selectedAdDesignId} onChange={(e) => setSelectedAdDesignId(e.target.value)} disabled={!selectedAdCampaignId} className="mt-2 min-h-11 w-full rounded-xl border px-3 text-sm disabled:opacity-40" style={{ borderColor: KEBU.borders.default }}>
                  <option value="">Choose a generated concept…</option>
                  {(adCampaignDesigns ?? []).map((d) => (
                    <option key={d.id} value={d.id}>{d.title}</option>
                  ))}
                </select>
                {selectedAdCampaignId && adCampaignDesigns !== null && adCampaignDesigns.length === 0 ? (
                  <span className="mt-1 block text-[10px]" style={{ color: KEBU.muted }}>This campaign has no generated designs yet — generate some from Advertising &amp; Campaign Studio first.</span>
                ) : null}
                {adTemplatePreview && !adTemplatePreview.ok ? (
                  <span className="mt-1 block text-[10px]" style={{ color: KEBU.red }}>{adTemplatePreview.error}</span>
                ) : null}
                {adTemplatePreview?.ok ? (
                  <span className="mt-1 block text-[10px]" style={{ color: KEBU.muted }}>
                    Will list this {adTemplatePreview.payload.archetype.replace(/_/g, " ")} layout, pre-filled with &ldquo;{adTemplatePreview.payload.suggestedCopy.headline}&rdquo; as an example — a buyer&apos;s own business name/colors replace it when they apply it.
                  </span>
                ) : null}
              </label>
            </>
          ) : (
            <label className="block">
              <span className="text-[9px] font-black uppercase tracking-[.14em]" style={{ color: KEBU.muted }}>File URL</span>
              <input required type="url" value={fileUrl} onChange={(e) => setFileUrl(e.target.value)} placeholder="https://…" className="mt-2 min-h-11 w-full rounded-xl border px-3 text-sm" style={{ borderColor: KEBU.borders.default }} />
            </label>
          )}
          <label className="block">
            <span className="text-[9px] font-black uppercase tracking-[.14em]" style={{ color: KEBU.muted }}>Preview image URL (optional)</span>
            <input type="url" value={previewUrl} onChange={(e) => setPreviewUrl(e.target.value)} placeholder="https://…" className="mt-2 min-h-11 w-full rounded-xl border px-3 text-sm" style={{ borderColor: KEBU.borders.default }} />
          </label>
          <label className="block">
            <span className="text-[9px] font-black uppercase tracking-[.14em]" style={{ color: KEBU.muted }}>Price in XOF (optional — leave blank for free)</span>
            <input
              type="number"
              min={1}
              value={priceXof}
              onChange={(e) => setPriceXof(e.target.value)}
              placeholder="0"
              disabled={!payout?.complete}
              className="mt-2 min-h-11 w-full rounded-xl border px-3 text-sm disabled:opacity-40"
              style={{ borderColor: KEBU.borders.default }}
            />
            {!payout?.complete ? (
              <span className="mt-1 block text-[10px]" style={{ color: KEBU.muted }}>Set up your payout destination above to publish a priced listing. Free listings don&apos;t need one.</span>
            ) : null}
          </label>
          <p className="rounded-[14px] border px-4 py-3 text-[11px]" style={{ borderColor: KEBU.borders.default, color: KEBU.muted }}>
            Buyers pay for a priced asset through a real Joko checkout — the same rail used for template purchases. Your payout is credited once a buyer completes payment and the webhook confirms it.
          </p>
          <button
            type="submit"
            disabled={
              busy ||
              !name.trim() ||
              (kind === "motion_preset" ? !selectedPresetId : kind === "component" ? !selectedComponentId : kind === "ad_template" ? !adTemplatePreview?.ok : !fileUrl.trim())
            }
            className="min-h-11 rounded-full px-6 text-[10px] font-black uppercase tracking-[.12em] text-white disabled:opacity-40"
            style={{ background: "linear-gradient(90deg,#FF6A00,#FF1F1F)" }}
          >
            {busy ? "Publishing…" : "Publish →"}
          </button>
        </form>

        <section>
          <h2 className="mb-3 text-sm font-black">Your listings</h2>
          {!loaded ? (
            <p className="text-sm" style={{ color: KEBU.muted }}>Loading…</p>
          ) : items.length === 0 ? (
            <p className="text-sm" style={{ color: KEBU.muted }}>Nothing published yet.</p>
          ) : (
            <ul className="space-y-2">
              {items.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-4 rounded-[16px] border px-4 py-3" style={{ borderColor: KEBU.borders.default }}>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold">{item.name}</p>
                    <p className="text-[10px] uppercase tracking-wide" style={{ color: KEBU.muted }}>
                      {item.kind} · {item.status} · {item.priceCents > 0 ? formatXof(item.priceCents) : "Free"} · {item.acquireCount} added to libraries
                    </p>
                  </div>
                  <div className="flex gap-2">
                    {item.status !== "published" ? (
                      <button type="button" onClick={() => void setStatus(item.id, "published")} className="rounded-full border px-3 py-1.5 text-[9px] font-black uppercase" style={{ borderColor: KEBU.borders.default }}>Publish</button>
                    ) : (
                      <button type="button" onClick={() => void setStatus(item.id, "draft")} className="rounded-full border px-3 py-1.5 text-[9px] font-black uppercase" style={{ borderColor: KEBU.borders.default }}>Unpublish</button>
                    )}
                    {item.status !== "archived" ? (
                      <button type="button" onClick={() => void setStatus(item.id, "archived")} className="rounded-full border px-3 py-1.5 text-[9px] font-black uppercase text-red-600" style={{ borderColor: KEBU.status.errorBorder }}>Archive</button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
