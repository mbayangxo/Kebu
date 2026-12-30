"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/app/components/app-shell";
import { KEBU } from "@/lib/kebu-brand";
import type { StudioCampaignProjectRow } from "@/lib/studio/campaign-project";
import { AD_FORMATS, AD_FORMAT_LABELS, platformsForFormat, platformSpec, type AdFormat, type AdPlatformKey } from "@/lib/studio/ad-format";

type DesignRow = { id: string; title: string; design_type: string; updated_at?: string };
type ReviewItem = {
  id: string;
  design_id: string;
  group_id: string | null;
  decision: "pending" | "approved" | "rejected";
  decision_note: string;
  is_favorite: boolean;
  archived_at: string | null;
  locked_layer_ids: string[];
};
type UgcSubmission = {
  id: string;
  submitter_name: string;
  submitter_contact: string;
  media_url: string;
  media_kind: "image" | "video";
  consent_text: string;
  status: "pending" | "approved" | "rejected";
  rejection_reason: string;
  created_at: string;
};

export default function CampaignDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params.id;
  const [campaign, setCampaign] = useState<StudioCampaignProjectRow | null>(null);
  const [designs, setDesigns] = useState<DesignRow[]>([]);
  const [direction, setDirection] = useState("");
  const [busy, setBusy] = useState(false);
  const [genBusy, setGenBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  // Advertising & Campaign Studio — format/platform-aware generation (roadmap §4), a
  // sibling to the simple "Creative Director pack" button above.
  const [adFormat, setAdFormat] = useState<AdFormat>("static");
  const availablePlatforms = platformsForFormat(adFormat);
  const [adPlatform, setAdPlatform] = useState<AdPlatformKey>(availablePlatforms[0]!);
  const [adConceptCount, setAdConceptCount] = useState(4);
  const [adProductImageUrl, setAdProductImageUrl] = useState("");
  const [adCtaUrl, setAdCtaUrl] = useState("");
  const [adBusy, setAdBusy] = useState(false);
  const [adAiCampaignId, setAdAiCampaignId] = useState<string | null>(null);
  const [adResult, setAdResult] = useState<{ archetypes: string[]; usedAi: boolean; requestedAi: boolean } | null>(null);

  // Owned "ad_template" marketplace Assets — "start from a template" instead of N generated
  // concepts (roadmap §9: an ad template is an Asset, a reusable archetype + starter copy).
  const [ownedAdTemplates, setOwnedAdTemplates] = useState<{ id: string; name: string }[] | null>(null);
  const [selectedAdTemplateId, setSelectedAdTemplateId] = useState("");

  // Basic A/B variant comparison (roadmap §4's honestly-disclosed remaining scope, item 2) —
  // a real, user-entered comparison record, not automatic analytics (no live ad-pixel
  // pipeline exists here; see lib/studio/ad-variant-metrics.ts's module doc).
  type VariantRow = { design_id: string; impressions: number; clicks: number; conversions: number; note: string };
  type VariantGroup = { conceptGroupId: string; items: VariantRow[]; comparison: { ranked: { designId: string; ctr: number | null; hasData: boolean }[]; bestDesignId: string | null } };
  const [variantGroups, setVariantGroups] = useState<VariantGroup[] | null>(null);
  const [variantDrafts, setVariantDrafts] = useState<Record<string, { impressions: string; clicks: string; conversions: string; note: string }>>({});
  const [variantSavingId, setVariantSavingId] = useState<string | null>(null);

  const loadVariants = useCallback(async () => {
    const res = await fetch(`/api/studio/campaigns/${id}/ad-variants`, { credentials: "include" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return;
    const groups: VariantGroup[] = Array.isArray(data.conceptGroups) ? data.conceptGroups : [];
    setVariantGroups(groups);
    setVariantDrafts((prev) => {
      const next = { ...prev };
      for (const group of groups) {
        for (const item of group.items) {
          if (!next[item.design_id]) {
            next[item.design_id] = { impressions: String(item.impressions), clicks: String(item.clicks), conversions: String(item.conversions), note: item.note };
          }
        }
      }
      return next;
    });
  }, [id]);

  useEffect(() => {
    void loadVariants();
  }, [loadVariants]);

  async function saveVariantMetrics(designId: string, conceptGroupId: string) {
    const draft = variantDrafts[designId];
    if (!draft) return;
    setVariantSavingId(designId);
    try {
      const res = await fetch(`/api/studio/campaigns/${id}/ad-variants`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          designId,
          conceptGroupId,
          metrics: {
            impressions: Number(draft.impressions) || 0,
            clicks: Number(draft.clicks) || 0,
            conversions: Number(draft.conversions) || 0,
            note: draft.note,
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Could not save these numbers.");
        return;
      }
      await loadVariants();
    } finally {
      setVariantSavingId(null);
    }
  }

  useEffect(() => {
    fetch("/api/studio/creative-assets/library", { credentials: "include" })
      .then((res) => res.json())
      .then((data) => {
        const items = Array.isArray(data.items) ? data.items : [];
        setOwnedAdTemplates(items.filter((i: { asset?: { kind?: string } }) => i.asset?.kind === "ad_template").map((i: { asset: { id: string; name: string } }) => ({ id: i.asset.id, name: i.asset.name })));
      })
      .catch(() => setOwnedAdTemplates([]));
  }, []);

  const load = useCallback(async () => {
    const res = await fetch(`/api/studio/campaigns/${id}`, { credentials: "include" });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      router.replace(`/login?next=/studio/campaigns/${id}`);
      return;
    }
    if (!res.ok) {
      setError(typeof data.error === "string" ? data.error : "Campaign not found.");
      return;
    }
    setCampaign(data.campaign as StudioCampaignProjectRow);
    setDesigns(Array.isArray(data.designs) ? data.designs : []);
    setDirection(String(data.campaign?.mood?.direction ?? ""));
  }, [id, router]);

  useEffect(() => {
    void load();
  }, [load]);

  // UGC submission intake (roadmap §4's honestly-disclosed item 4) — a real review queue for
  // content real customers submitted (with real consent), not automatic/anonymous collection.
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteLink, setInviteLink] = useState("");
  const [inviteError, setInviteError] = useState("");
  const [inviteBusy, setInviteBusy] = useState(false);

  async function createUgcInvite(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inviteBusy) return;
    setInviteBusy(true);
    setInviteLink("");
    setInviteError("");
    try {
      const response = await fetch(`/api/studio/campaigns/${id}/ugc-invitations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: inviteEmail }),
      });
      const result = await response.json();
      if (!response.ok || typeof result.path !== "string") {
        setInviteError(result.error ?? "Could not create an invitation.");
        return;
      }
      setInviteLink(new URL(result.path, window.location.origin).href);
      setInviteEmail("");
    } catch {
      setInviteError("Could not create an invitation.");
    } finally {
      setInviteBusy(false);
    }
  }

  const [ugcSubmissions, setUgcSubmissions] = useState<UgcSubmission[] | null>(null);
  const [ugcReviewingId, setUgcReviewingId] = useState<string | null>(null);

  const loadUgcSubmissions = useCallback(async () => {
    const res = await fetch(`/api/studio/campaigns/${id}/ugc-submissions`, { credentials: "include" });
    const data = await res.json().catch(() => ({}));
    if (res.ok) setUgcSubmissions(Array.isArray(data.items) ? data.items : []);
  }, [id]);

  useEffect(() => {
    void loadUgcSubmissions();
  }, [loadUgcSubmissions]);

  async function reviewUgcSubmission(submissionId: string, action: "approve" | "reject") {
    setUgcReviewingId(submissionId);
    try {
      const res = await fetch(`/api/studio/campaigns/${id}/ugc-submissions/${submissionId}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Could not save this review.");
        return;
      }
      await loadUgcSubmissions();
    } finally {
      setUgcReviewingId(null);
    }
  }

  function applySubmissionAsProductPhoto(submission: UgcSubmission) {
    onAdFormatChange("ugc");
    setAdProductImageUrl(new URL(submission.media_url, window.location.origin).href);
    setNote(`Using ${submission.submitter_name || "this submitter"}'s approved photo as the product image for a UGC concept.`);
  }

  // Creative Review Room (roadmap §12) — the shared approve/reject/favorite/archive workspace,
  // scoped here to this campaign's own linked designs. One fetch per design is a reasonable
  // first-slice choice for the handful of concepts a campaign typically holds; a batch
  // endpoint is a fair later optimization, not attempted here.
  const [reviewItemsByDesign, setReviewItemsByDesign] = useState<Record<string, ReviewItem[]>>({});
  const [reviewBusyId, setReviewBusyId] = useState<string | null>(null);
  const [reviewNoteDrafts, setReviewNoteDrafts] = useState<Record<string, string>>({});

  const loadReviewItems = useCallback(async () => {
    const entries = await Promise.all(
      designs.map(async (d) => {
        const res = await fetch(`/api/create/designs/${d.id}/review-items`, { credentials: "include" });
        const data = await res.json().catch(() => ({}));
        return [d.id, res.ok && Array.isArray(data.items) ? data.items : []] as const;
      }),
    );
    setReviewItemsByDesign(Object.fromEntries(entries));
  }, [designs]);

  useEffect(() => {
    if (designs.length) void loadReviewItems();
  }, [designs, loadReviewItems]);

  async function submitReviewDecision(designId: string, itemId: string, decision: "approved" | "rejected") {
    setReviewBusyId(itemId);
    try {
      const res = await fetch(`/api/create/designs/${designId}/review-items/${itemId}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "decide", decision, note: reviewNoteDrafts[itemId] ?? "" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Could not save this review decision.");
        return;
      }
      await loadReviewItems();
    } finally {
      setReviewBusyId(null);
    }
  }

  async function toggleReviewFavorite(designId: string, itemId: string, isFavorite: boolean) {
    const res = await fetch(`/api/create/designs/${designId}/review-items/${itemId}`, {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "favorite", isFavorite }),
    });
    if (res.ok) await loadReviewItems();
  }

  async function toggleReviewArchived(designId: string, itemId: string, archived: boolean) {
    const res = await fetch(`/api/create/designs/${designId}/review-items/${itemId}`, {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "archive", archived }),
    });
    if (res.ok) await loadReviewItems();
  }

  async function saveDirection() {
    if (!campaign) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/studio/campaigns/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mood: { ...campaign.mood, direction } }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Could not save direction.");
        return;
      }
      setCampaign(data.campaign);
      setNote(
        data.campaign?.meta?.needsAssetRefresh
          ? "Direction updated — regenerate pack so assets stay aligned."
          : "Direction saved.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function generatePack() {
    setGenBusy(true);
    setError(null);
    setNote(null);
    try {
      const res = await fetch(`/api/studio/campaigns/${id}/generate`, {
        method: "POST",
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Could not generate pack.");
        return;
      }
      setCampaign(data.campaign);
      setNote(typeof data.message === "string" ? data.message : "Pack ready.");
      await load();
    } finally {
      setGenBusy(false);
    }
  }

  function onAdFormatChange(next: AdFormat) {
    setAdFormat(next);
    const platforms = platformsForFormat(next);
    if (!platforms.includes(adPlatform)) setAdPlatform(platforms[0]!);
  }

  async function generateAds() {
    setAdBusy(true);
    setError(null);
    setNote(null);
    setAdResult(null);
    const useAi = adAiCampaignId === id && adFormat !== "carousel" && !selectedAdTemplateId;
    try {
      const body: Record<string, unknown> = {
        format: adFormat,
        useAi,
        platform: adPlatform,
        conceptCount: adConceptCount,
        productImageUrl: adProductImageUrl || undefined,
      };
      if (adFormat === "carousel") {
        body.slides = [
          { headline: "Step 1" },
          { headline: "Step 2" },
          { headline: "Step 3" },
        ];
      }
      if (adFormat === "interactive" && adCtaUrl) body.ctaUrl = adCtaUrl;
      if (selectedAdTemplateId) body.adTemplateAssetId = selectedAdTemplateId;
      const res = await fetch(`/api/studio/campaigns/${id}/generate-ads`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Could not generate ad concepts.");
        return;
      }
      setCampaign(data.campaign);
      setNote(typeof data.message === "string" ? data.message : "Ad concepts ready.");
      setAdResult({ archetypes: Array.isArray(data.archetypes) ? data.archetypes : [], usedAi: Boolean(data.usedAi), requestedAi: useAi });
      await Promise.all([load(), loadVariants()]);
    } finally {
      setAdBusy(false);
    }
  }

  if (error && !campaign) {
    return (
      <AppShell title="Campaign">
        <main className="max-w-xl mx-auto px-5 py-10">
          <p style={{ color: KEBU.red }}>{error}</p>
          <Link href="/studio/campaigns" className="underline text-sm mt-4 inline-block">
            Back
          </Link>
        </main>
      </AppShell>
    );
  }

  if (!campaign) {
    return (
      <AppShell title="Campaign">
        <p className="p-8 text-sm opacity-60">Loading…</p>
      </AppShell>
    );
  }

  return (
    <AppShell title={campaign.title}>
      <main className="max-w-3xl mx-auto px-5 py-8">
        <Link href="/studio/campaigns" className="text-xs font-bold underline" style={{ color: KEBU.orange }}>
          ← Campaigns
        </Link>
        <p className="text-[10px] font-bold uppercase tracking-[0.22em] mt-4 mb-1" style={{ color: KEBU.orange }}>
          Creative Director · {campaign.status}
        </p>
        <h1 className="text-3xl font-bold mb-2" style={{ fontFamily: "var(--font-fraunces)" }}>
          {campaign.title}
        </h1>
        {campaign.goal ? (
          <p className="text-sm mb-2" style={{ color: KEBU.muted }}>
            Goal: {campaign.goal}
          </p>
        ) : null}
        <p className="text-sm mb-6 whitespace-pre-wrap">{campaign.brief}</p>
        {typeof campaign.meta.creativeDirectorBoardId === "string" ? (
          <Link className="mb-4 inline-block text-sm underline"
            href={`/studio/director?board=${encodeURIComponent(campaign.meta.creativeDirectorBoardId)}`}>
            Open source board and reference archive
          </Link>
        ) : null}

        {error ? (
          <p className="mb-3 text-sm" role="alert" style={{ color: KEBU.red }}>
            {error}
          </p>
        ) : null}
        {note ? (
          <p className="mb-3 text-sm" style={{ color: KEBU.orange }}>
            {note}
          </p>
        ) : null}

        <section
          className="rounded-2xl p-5 mb-6 space-y-3"
          style={{ background: KEBU.white, border: `1px solid ${KEBU.border}` }}
        >
          <h2 className="font-bold" style={{ fontFamily: "var(--font-fraunces)" }}>
            Visual direction
          </h2>
          <textarea
            rows={3}
            value={direction}
            onChange={(e) => setDirection(e.target.value)}
            className="w-full rounded-xl border px-3 py-2 text-sm"
            style={{ borderColor: KEBU.border }}
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void saveDirection()}
              className="rounded-full px-4 py-2 text-xs font-bold uppercase tracking-wider border"
              style={{ borderColor: KEBU.border }}
            >
              {busy ? "Saving…" : "Save direction"}
            </button>
            <button
              type="button"
              disabled={genBusy}
              onClick={() => void generatePack()}
              className="rounded-full px-4 py-2 text-xs font-bold uppercase tracking-wider text-white"
              style={{ background: KEBU.orange }}
            >
              {genBusy ? "Building pack…" : "Generate Creative Director pack"}
            </button>
            <Link href="/studio/brand" className="rounded-full px-4 py-2 text-xs font-bold underline self-center">
              Brand DNA
            </Link>
          </div>
          {campaign.mood.keywords?.length ? (
            <p className="text-[11px]" style={{ color: KEBU.muted }}>
              Keywords: {campaign.mood.keywords.join(" · ")}
            </p>
          ) : null}
        </section>

        <section
          aria-labelledby="campaign-ad-creation"
          className="rounded-2xl p-5 mb-6 space-y-3"
          style={{ background: KEBU.white, border: `1px solid ${KEBU.border}` }}
        >
          <h2 id="campaign-ad-creation" className="font-bold" style={{ fontFamily: "var(--font-fraunces)" }}>
            Advertising &amp; Campaign Studio
          </h2>
          <p className="text-xs" style={{ color: KEBU.muted }}>
            Genuinely distinct ad concepts — each one a different layout archetype, not a resize of the same design.
          </p>
          <div className="flex flex-wrap gap-3 items-end">
            <label className="text-xs font-bold uppercase tracking-wider">
              Format
              <select
                aria-label="Format"
                value={adFormat}
                onChange={(e) => onAdFormatChange(e.target.value as AdFormat)}
                className="block mt-1 rounded-lg border px-2 py-1 text-sm font-normal normal-case"
                style={{ borderColor: KEBU.border }}
              >
                {AD_FORMATS.filter((f) => f !== "video").map((f) => (
                  <option key={f} value={f}>
                    {AD_FORMAT_LABELS[f]}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-bold uppercase tracking-wider">
              Platform
              <select
                aria-label="Platform"
                value={adPlatform}
                onChange={(e) => setAdPlatform(e.target.value as AdPlatformKey)}
                className="block mt-1 rounded-lg border px-2 py-1 text-sm font-normal normal-case"
                style={{ borderColor: KEBU.border }}
              >
                {availablePlatforms.map((p) => (
                  <option key={p} value={p}>
                    {platformSpec(p).label}
                  </option>
                ))}
              </select>
            </label>
            {adFormat !== "carousel" ? (
              <label className="text-xs font-bold uppercase tracking-wider">
                Concepts
                <input
                  type="number"
                  min={1}
                  max={6}
                  value={adConceptCount}
                  onChange={(e) => setAdConceptCount(Math.max(1, Math.min(6, Number(e.target.value) || 1)))}
                  className="block mt-1 rounded-lg border px-2 py-1 text-sm font-normal normal-case w-16"
                  style={{ borderColor: KEBU.border }}
                />
              </label>
            ) : null}
          </div>
          <label className="text-xs font-bold uppercase tracking-wider block">
            Product photo URL (optional — already-masked cutout)
            <input
              type="text"
              value={adProductImageUrl}
              onChange={(e) => setAdProductImageUrl(e.target.value)}
              placeholder="https://…"
              className="block mt-1 w-full rounded-lg border px-2 py-1 text-sm font-normal normal-case"
              style={{ borderColor: KEBU.border }}
            />
          </label>
          {adFormat === "interactive" ? (
            <label className="text-xs font-bold uppercase tracking-wider block">
              CTA destination (real click action)
              <input
                type="text"
                value={adCtaUrl}
                onChange={(e) => setAdCtaUrl(e.target.value)}
                placeholder="https://… or /path"
                className="block mt-1 w-full rounded-lg border px-2 py-1 text-sm font-normal normal-case"
                style={{ borderColor: KEBU.border }}
              />
            </label>
          ) : null}
          {adFormat === "3d" ? (
            <p className="text-xs" style={{ color: KEBU.muted }}>
              3D-format ads reference an existing immersive-space scene — build one in the 3D/Studio immersive
              editor first, then attach it from there. This generator does not create new 3D scenes.
            </p>
          ) : null}
          {ownedAdTemplates && ownedAdTemplates.length > 0 ? (
            <label className="text-xs font-bold uppercase tracking-wider block">
              Start from a template you own (optional)
              <select
                value={selectedAdTemplateId}
                onChange={(e) => setSelectedAdTemplateId(e.target.value)}
                className="block mt-1 w-full rounded-lg border px-2 py-1 text-sm font-normal normal-case"
                style={{ borderColor: KEBU.border }}
              >
                <option value="">Generate new concepts instead</option>
                {ownedAdTemplates.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </label>
          ) : null}
          {adFormat !== "carousel" && !selectedAdTemplateId ? (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={adAiCampaignId === id}
                onChange={(event) => setAdAiCampaignId(event.target.checked ? id : null)} />
              Use Yandé for concept copy
            </label>
          ) : null}
          <button
            type="button"
            disabled={adBusy}
            onClick={() => void generateAds()}
            className="rounded-full px-4 py-2 text-xs font-bold uppercase tracking-wider text-white"
            style={{ background: KEBU.orange }}
          >
            {adBusy ? "Generating…" : `Generate ${AD_FORMAT_LABELS[adFormat].toLowerCase()} concepts`}
          </button>
          {adResult ? (
            <p className="text-[11px]" style={{ color: KEBU.muted }}>
              Archetypes used: {adResult.archetypes.join(", ") || "—"} · {adResult.usedAi
                ? "Copy assisted by Yandé"
                : adResult.requestedAi ? "Built with Studio layouts and standard copy" : "Built with Studio layouts"}
            </p>
          ) : null}
        </section>

        <section>
          <h2 className="font-bold mb-3" style={{ fontFamily: "var(--font-fraunces)" }}>
            Linked designs ({designs.length || campaign.design_ids.length})
          </h2>
          {designs.length === 0 ? (
            <p className="text-sm" style={{ color: KEBU.muted }}>
              No designs yet — generate a pack to create social + poster assets from Brand DNA.
            </p>
          ) : (
            <ul className="space-y-2">
              {designs.map((d) => (
                <li key={d.id}>
                  <Link
                    href={`/studio/${d.id}`}
                    className="block rounded-xl px-4 py-3 text-sm font-semibold"
                    style={{ background: KEBU.white, border: `1px solid ${KEBU.border}` }}
                  >
                    {d.title}{" "}
                    <span className="font-normal" style={{ color: KEBU.muted }}>
                      · {d.design_type}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        {designs.length > 0 ? (
          <section
            className="rounded-2xl p-5 mb-6 space-y-3"
            style={{ background: KEBU.white, border: `1px solid ${KEBU.border}` }}
          >
            <h2 className="font-bold" style={{ fontFamily: "var(--font-fraunces)" }}>
              Creative Review
            </h2>
            <p className="text-xs" style={{ color: KEBU.muted }}>
              Approve, reject, favorite or archive each generated concept. Rejecting records why —
              it never regenerates anything on its own.
            </p>
            <ul className="space-y-3">
              {designs.map((d) => {
                const items = (reviewItemsByDesign[d.id] ?? []).filter((item) => !item.archived_at);
                if (items.length === 0) return null;
                return items.map((item) => (
                  <li key={item.id} className="rounded-xl p-3 space-y-2" style={{ border: `1px solid ${KEBU.border}` }}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">{d.title}</span>
                      <span
                        className="text-[10px] font-bold uppercase"
                        style={{ color: item.decision === "approved" ? KEBU.orange : item.decision === "rejected" ? KEBU.red : KEBU.muted }}
                      >
                        {item.decision}
                      </span>
                    </div>
                    {item.locked_layer_ids.length > 0 ? (
                      <p className="text-[11px]" style={{ color: KEBU.muted }}>
                        Locked elements: {item.locked_layer_ids.join(", ")}
                      </p>
                    ) : null}
                    {item.decision === "pending" ? (
                      <input
                        type="text"
                        placeholder="Why? (optional — feeds future taste learning)"
                        value={reviewNoteDrafts[item.id] ?? ""}
                        onChange={(e) => setReviewNoteDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))}
                        className="block w-full rounded-lg border px-3 py-1.5 text-xs"
                        style={{ borderColor: KEBU.border }}
                      />
                    ) : item.decision_note ? (
                      <p className="text-[11px] italic" style={{ color: KEBU.muted }}>
                        &ldquo;{item.decision_note}&rdquo;
                      </p>
                    ) : null}
                    <div className="flex flex-wrap gap-2">
                      {item.decision === "pending" ? (
                        <>
                          <button
                            type="button"
                            disabled={reviewBusyId === item.id}
                            onClick={() => void submitReviewDecision(d.id, item.id, "approved")}
                            className="rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-white"
                            style={{ background: KEBU.orange }}
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={reviewBusyId === item.id}
                            onClick={() => void submitReviewDecision(d.id, item.id, "rejected")}
                            className="rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider border"
                            style={{ borderColor: KEBU.border }}
                          >
                            Reject
                          </button>
                        </>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => void toggleReviewFavorite(d.id, item.id, !item.is_favorite)}
                        className="rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider border"
                        style={{ borderColor: item.is_favorite ? KEBU.orange : KEBU.border, color: item.is_favorite ? KEBU.orange : undefined }}
                      >
                        {item.is_favorite ? "★ Favorited" : "☆ Favorite"}
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleReviewArchived(d.id, item.id, true)}
                        className="rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider border"
                        style={{ borderColor: KEBU.border }}
                      >
                        Archive
                      </button>
                    </div>
                  </li>
                ));
              })}
            </ul>
          </section>
        ) : null}

        {variantGroups && variantGroups.some((g) => g.items.length > 1) ? (
          <section
            className="rounded-2xl p-5 mb-6 space-y-4"
            style={{ background: KEBU.white, border: `1px solid ${KEBU.border}` }}
          >
            <h2 className="font-bold" style={{ fontFamily: "var(--font-fraunces)" }}>
              Compare variants
            </h2>
            <p className="text-xs" style={{ color: KEBU.muted }}>
              Enter your own real numbers from wherever you actually ran each concept (Meta Ads Manager, TikTok Ads,
              Google Ads, …) — this isn&apos;t automatic tracking, just a place to compare what you measured.
            </p>
            {variantGroups
              .filter((g) => g.items.length > 1)
              .map((group) => (
                <div key={group.conceptGroupId} className="space-y-2">
                  <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: KEBU.muted }}>
                    Batch {group.conceptGroupId}
                  </p>
                  <ul className="space-y-2">
                    {group.items.map((item) => {
                      const draft = variantDrafts[item.design_id] ?? { impressions: "0", clicks: "0", conversions: "0", note: "" };
                      const design = designs.find((d) => d.id === item.design_id);
                      const isBest = group.comparison.bestDesignId === item.design_id;
                      const rank = group.comparison.ranked.find((r) => r.designId === item.design_id);
                      return (
                        <li
                          key={item.design_id}
                          className="rounded-xl p-3 space-y-2"
                          style={{ border: `1px solid ${isBest ? KEBU.orange : KEBU.border}` }}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-semibold">{design?.title ?? item.design_id}</span>
                            {isBest ? (
                              <span className="text-[10px] font-bold uppercase" style={{ color: KEBU.orange }}>Best so far</span>
                            ) : null}
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <input
                              type="number"
                              min={0}
                              value={draft.impressions}
                              onChange={(e) => setVariantDrafts((prev) => ({ ...prev, [item.design_id]: { ...draft, impressions: e.target.value } }))}
                              placeholder="Impressions"
                              className="w-28 rounded-lg border px-2 py-1 text-xs"
                              style={{ borderColor: KEBU.border }}
                            />
                            <input
                              type="number"
                              min={0}
                              value={draft.clicks}
                              onChange={(e) => setVariantDrafts((prev) => ({ ...prev, [item.design_id]: { ...draft, clicks: e.target.value } }))}
                              placeholder="Clicks"
                              className="w-24 rounded-lg border px-2 py-1 text-xs"
                              style={{ borderColor: KEBU.border }}
                            />
                            <input
                              type="number"
                              min={0}
                              value={draft.conversions}
                              onChange={(e) => setVariantDrafts((prev) => ({ ...prev, [item.design_id]: { ...draft, conversions: e.target.value } }))}
                              placeholder="Conversions"
                              className="w-28 rounded-lg border px-2 py-1 text-xs"
                              style={{ borderColor: KEBU.border }}
                            />
                            <button
                              type="button"
                              disabled={variantSavingId === item.design_id}
                              onClick={() => void saveVariantMetrics(item.design_id, group.conceptGroupId)}
                              className="rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider border"
                              style={{ borderColor: KEBU.border }}
                            >
                              {variantSavingId === item.design_id ? "Saving…" : "Save"}
                            </button>
                          </div>
                          {rank?.ctr != null ? (
                            <p className="text-[11px]" style={{ color: KEBU.muted }}>CTR: {(rank.ctr * 100).toFixed(2)}%</p>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
          </section>
        ) : null}

        <section
          className="rounded-2xl p-5 mb-6 space-y-3"
          style={{ background: KEBU.white, border: `1px solid ${KEBU.border}` }}
        >
          <h2 className="font-bold" style={{ fontFamily: "var(--font-fraunces)" }}>
            UGC submissions
          </h2>
          <p className="text-xs" style={{ color: KEBU.muted }}>
            Real content a customer submitted with their own real consent — review it here, then use an approved
            photo as the input for a UGC-style concept above.
          </p>
          <form className="flex flex-wrap gap-2" onSubmit={createUgcInvite}>
            <input type="email" required aria-label="Contributor email" placeholder="Contributor email"
              value={inviteEmail} onChange={event => setInviteEmail(event.target.value)} className="rounded-lg border px-3 py-2 text-sm" />
            <button type="submit" disabled={inviteBusy} className="rounded-lg border px-3 py-2 text-sm">
              {inviteBusy ? "Creating…" : "Create invitation"}
            </button>
          </form>
          {inviteError && <p role="alert" className="text-sm">{inviteError}</p>}
          {inviteLink && <label className="block text-xs">
            Share this one-use link with the invited email. It expires in seven days.
            <input type="url" readOnly value={inviteLink} aria-label="Invitation link"
              onFocus={event => event.target.select()} className="block w-full rounded-lg border px-3 py-2 text-sm" />
          </label>}
          {!ugcSubmissions || ugcSubmissions.length === 0 ? (
            <p className="text-sm" style={{ color: KEBU.muted }}>No submissions yet.</p>
          ) : (
            <ul className="space-y-2">
              {ugcSubmissions.map((s) => (
                <li key={s.id} className="rounded-xl p-3 space-y-2" style={{ border: `1px solid ${KEBU.border}` }}>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold">{s.submitter_name || "Anonymous submitter"}</span>
                    <span className="text-[10px] font-bold uppercase" style={{ color: s.status === "approved" ? KEBU.orange : s.status === "rejected" ? KEBU.red : KEBU.muted }}>
                      {s.status}
                    </span>
                  </div>
                  <p className="text-[11px]" style={{ color: KEBU.muted }}>{s.consent_text}</p>
                  {s.media_kind === "image" ? (
                    // eslint-disable-next-line @next/next/no-img-element -- a dynamic, owner-submitted media URL from a real upload, not a local asset.
                    <img src={s.media_url} alt="" className="max-w-[160px] rounded-lg" />
                  ) : (
                    <video src={s.media_url} controls className="max-w-[160px] rounded-lg" />
                  )}
                  <div className="flex flex-wrap gap-2">
                    {s.status === "pending" ? (
                      <>
                        <button
                          type="button"
                          disabled={ugcReviewingId === s.id}
                          onClick={() => void reviewUgcSubmission(s.id, "approve")}
                          className="rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-white"
                          style={{ background: KEBU.orange }}
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={ugcReviewingId === s.id}
                          onClick={() => void reviewUgcSubmission(s.id, "reject")}
                          className="rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider border"
                          style={{ borderColor: KEBU.border }}
                        >
                          Reject
                        </button>
                      </>
                    ) : null}
                    {s.status === "approved" && s.media_kind === "image" ? (
                      <button
                        type="button"
                        onClick={() => applySubmissionAsProductPhoto(s)}
                        className="rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider border"
                        style={{ borderColor: KEBU.border }}
                      >
                        Use as product photo
                      </button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </AppShell>
  );
}
