"use client";

import { useState } from "react";
import { KEBU } from "@/lib/kebu-brand";
import { SCHEDULED_POST_PLATFORM_LABELS, SCHEDULED_POST_PLATFORMS, type ScheduledPostPlatform } from "@/lib/studio/scheduled-posts";

type AssetOption = { id: string; title: string; type?: string };

type PostItem = {
  id: string;
  studioDesignId: string | null;
  studioVideoProjectId: string | null;
  campaignId: string | null;
  caption: string;
  platforms: ScheduledPostPlatform[];
  scheduledAt: string;
  status: "scheduled" | "due" | "publishing" | "posted" | "partially_posted" | "failed" | "cancelled";
  platformResults: Record<string, { status: string; error?: string }>;
  error: string | null;
  lastAttemptAt: string | null;
};

const STATUS_LABEL: Record<PostItem["status"], string> = {
  scheduled: "Scheduled",
  due: "Due now",
  publishing: "Publishing…",
  posted: "Posted",
  partially_posted: "Partially posted",
  failed: "Failed — no connected account",
  cancelled: "Cancelled",
};

const STATUS_STYLE: Record<PostItem["status"], { bg: string; fg: string }> = {
  scheduled: { bg: "#fef9c3", fg: "#854d0e" },
  due: { bg: "#dbeafe", fg: "#1e40af" },
  publishing: { bg: "#dbeafe", fg: "#1e40af" },
  posted: { bg: "#dcfce7", fg: "#166534" },
  partially_posted: { bg: "#fef3c7", fg: "#92400e" },
  failed: { bg: "#fee2e2", fg: "#991b1b" },
  cancelled: { bg: "#f3f4f6", fg: "#4b5563" },
};

function defaultDateTimeLocal(): string {
  const d = new Date(Date.now() + 3600_000);
  d.setSeconds(0, 0);
  const offset = d.getTimezoneOffset();
  const local = new Date(d.getTime() - offset * 60_000);
  return local.toISOString().slice(0, 16);
}

export function StudioSchedulePanel({
  designs,
  videos,
  campaigns,
  initialPosts,
}: {
  designs: AssetOption[];
  videos: AssetOption[];
  campaigns: AssetOption[];
  initialPosts: PostItem[];
}) {
  const [posts, setPosts] = useState<PostItem[]>(initialPosts);
  const [assetKind, setAssetKind] = useState<"design" | "video">(designs.length ? "design" : "video");
  const [assetId, setAssetId] = useState(designs[0]?.id ?? videos[0]?.id ?? "");
  const [campaignId, setCampaignId] = useState("");
  const [caption, setCaption] = useState("");
  const [platforms, setPlatforms] = useState<ScheduledPostPlatform[]>(["instagram"]);
  const [when, setWhen] = useState(defaultDateTimeLocal());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function togglePlatform(p: ScheduledPostPlatform) {
    setPlatforms((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]));
  }

  async function submit() {
    setError(null);
    setNotice(null);
    if (!assetId) {
      setError("Pick a design or video to schedule.");
      return;
    }
    if (!platforms.length) {
      setError("Pick at least one platform.");
      return;
    }
    const scheduledAt = new Date(when);
    if (!(scheduledAt.getTime() > Date.now())) {
      setError("Pick a time in the future.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/studio/scheduled-posts", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studioDesignId: assetKind === "design" ? assetId : undefined,
          studioVideoProjectId: assetKind === "video" ? assetId : undefined,
          campaignId: campaignId || undefined,
          caption,
          platforms,
          scheduledAt: scheduledAt.toISOString(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Could not queue this post.");
        return;
      }
      setNotice("Queued. It will be attempted at the scheduled time.");
      setPosts((cur) => [
        {
          id: data.post.id,
          studioDesignId: assetKind === "design" ? assetId : null,
          studioVideoProjectId: assetKind === "video" ? assetId : null,
          campaignId: campaignId || null,
          caption,
          platforms,
          scheduledAt: data.post.scheduledAt,
          status: data.post.status,
          platformResults: {},
          error: null,
          lastAttemptAt: null,
        },
        ...cur,
      ]);
      setCaption("");
    } catch {
      setError("Network error.");
    } finally {
      setBusy(false);
    }
  }

  async function cancel(id: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/studio/scheduled-posts/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel" }),
      });
      if (res.ok) {
        setPosts((cur) => cur.map((p) => (p.id === id ? { ...p, status: "cancelled" } : p)));
      } else {
        const data = await res.json().catch(() => ({}));
        setError(typeof data.error === "string" ? data.error : "Could not cancel.");
      }
    } finally {
      setBusy(false);
    }
  }

  const titleFor = (p: PostItem) => {
    if (p.studioDesignId) return designs.find((d) => d.id === p.studioDesignId)?.title ?? "Design";
    return videos.find((v) => v.id === p.studioVideoProjectId)?.title ?? "Video";
  };

  return (
    <div className="mt-6 space-y-6">
      <div className="rounded-2xl border p-4 space-y-3" style={{ borderColor: KEBU.border, background: "#fff" }}>
        <p className="text-sm font-semibold" style={{ color: KEBU.black }}>Queue a new post</p>
        {error ? <p className="text-xs text-red-700">{error}</p> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs">
            <span className="block font-bold uppercase tracking-wider" style={{ color: KEBU.muted }}>Asset</span>
            <select
              value={`${assetKind}:${assetId}`}
              onChange={(e) => {
                const [kind, id] = e.target.value.split(":");
                setAssetKind(kind as "design" | "video");
                setAssetId(id ?? "");
              }}
              className="mt-1 w-full rounded-lg px-3 py-2"
              style={{ border: `1px solid ${KEBU.border}` }}
            >
              {designs.length ? (
                <optgroup label="Designs">
                  {designs.map((d) => (
                    <option key={d.id} value={`design:${d.id}`}>{d.title || "Untitled design"}</option>
                  ))}
                </optgroup>
              ) : null}
              {videos.length ? (
                <optgroup label="Videos">
                  {videos.map((v) => (
                    <option key={v.id} value={`video:${v.id}`}>{v.title || "Untitled video"}</option>
                  ))}
                </optgroup>
              ) : null}
              {!designs.length && !videos.length ? <option value="">No Studio assets yet</option> : null}
            </select>
          </label>
          <label className="text-xs">
            <span className="block font-bold uppercase tracking-wider" style={{ color: KEBU.muted }}>
              Campaign (optional)
            </span>
            <select
              value={campaignId}
              onChange={(e) => setCampaignId(e.target.value)}
              className="mt-1 w-full rounded-lg px-3 py-2"
              style={{ border: `1px solid ${KEBU.border}` }}
            >
              <option value="">None</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>{c.title || "Untitled campaign"}</option>
              ))}
            </select>
          </label>
          <label className="text-xs sm:col-span-2">
            <span className="block font-bold uppercase tracking-wider" style={{ color: KEBU.muted }}>Caption</span>
            <textarea
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              maxLength={2200}
              rows={3}
              className="mt-1 w-full rounded-lg px-3 py-2"
              style={{ border: `1px solid ${KEBU.border}` }}
            />
          </label>
          <div className="text-xs sm:col-span-2">
            <span className="block font-bold uppercase tracking-wider" style={{ color: KEBU.muted }}>Platforms</span>
            <div className="mt-1 flex gap-3">
              {SCHEDULED_POST_PLATFORMS.map((p) => (
                <label key={p} className="flex items-center gap-1.5 text-xs" style={{ color: KEBU.black }}>
                  <input type="checkbox" checked={platforms.includes(p)} onChange={() => togglePlatform(p)} />
                  {SCHEDULED_POST_PLATFORM_LABELS[p]}
                </label>
              ))}
            </div>
          </div>
          <label className="text-xs">
            <span className="block font-bold uppercase tracking-wider" style={{ color: KEBU.muted }}>When</span>
            <input
              type="datetime-local"
              value={when}
              onChange={(e) => setWhen(e.target.value)}
              className="mt-1 w-full rounded-lg px-3 py-2"
              style={{ border: `1px solid ${KEBU.border}` }}
            />
          </label>
        </div>
        <button
          type="button"
          disabled={busy || (!designs.length && !videos.length)}
          onClick={() => void submit()}
          className="rounded-full px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-white disabled:opacity-50"
          style={{ background: KEBU.black }}
        >
          {busy ? "Queuing…" : "Queue post"}
        </button>
        {notice ? <p className="text-xs text-green-700">{notice}</p> : null}
      </div>

      <div className="rounded-2xl p-4 text-xs leading-relaxed" style={{ background: KEBU.cream, border: `1px solid ${KEBU.border}`, color: KEBU.muted }}>
        <p className="font-semibold" style={{ color: KEBU.black }}>How posting actually works</p>
        <p className="mt-1">
          Kebu queues and attempts delivery for real at the scheduled time. Actually reaching Instagram, Facebook
          or TikTok needs a real connected developer-app account for that platform — none exists yet, so every
          attempt is logged as <strong>&ldquo;no connected account&rdquo;</strong> rather than a fake success.
        </p>
      </div>

      <section>
        <h2 className="text-[10px] font-bold uppercase tracking-wider" style={{ color: KEBU.muted }}>Queue</h2>
        {posts.length === 0 ? (
          <p className="mt-2 text-sm" style={{ color: KEBU.muted }}>Nothing queued yet.</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {posts.map((p) => {
              const st = STATUS_STYLE[p.status];
              return (
                <li key={p.id} className="rounded-xl border px-4 py-3" style={{ borderColor: KEBU.border, background: "#fff" }}>
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold" style={{ color: KEBU.black }}>{titleFor(p)}</p>
                      <p className="mt-0.5 text-xs" style={{ color: KEBU.muted }}>
                        {new Date(p.scheduledAt).toLocaleString()} · {p.platforms.map((pl) => SCHEDULED_POST_PLATFORM_LABELS[pl]).join(", ")}
                      </p>
                    </div>
                    <span className="rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider" style={{ background: st.bg, color: st.fg }}>
                      {STATUS_LABEL[p.status]}
                    </span>
                  </div>
                  {p.caption ? <p className="mt-2 text-xs" style={{ color: KEBU.black }}>{p.caption}</p> : null}
                  {p.error ? <p className="mt-1 text-xs text-red-700">{p.error}</p> : null}
                  {p.status === "scheduled" ? (
                    <button type="button" disabled={busy} onClick={() => void cancel(p.id)} className="mt-2 text-[11px] underline text-red-700">
                      Cancel
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
