"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { VIDEO_ASPECT_PRESETS } from "@/lib/studio/composition";
import { StudioEcosystemStrip } from "@/app/components/studio/studio-ecosystem-strip";

export default function NewStudioVideoPage() {
  const router = useRouter();
  const [tab, setTab] = useState<"blank" | "ai">("blank");
  const [title, setTitle] = useState("Untitled video");
  const [presetId, setPresetId] = useState<(typeof VIDEO_ASPECT_PRESETS)[number]["id"]>("9:16");
  const [prompt, setPrompt] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/studio/video", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title.trim() || "Untitled video", presetId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Could not create project.");
        return;
      }
      router.push(`/studio/video/${data.project.id}`);
    } finally {
      setBusy(false);
    }
  }

  async function createFromAi(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const res = await fetch("/api/studio/generate-video", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: prompt.trim(),
          businessName: businessName.trim() || undefined,
          aspect: presetId,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.project?.id) throw new Error(data.error ?? "Could not generate the video project.");
      if (data.fallback && !data.usedAi) setNote("Kebu used the local editable storyboard engine instead of returning an empty result.");
      router.push(`/studio/video/${data.project.id}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not generate the video project.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen px-4 py-10" style={{ background: "#FFF8F0" }}>
      <div className="mx-auto max-w-lg space-y-6">
        <Link href="/studio" className="text-sm underline opacity-70">
          ← Studio
        </Link>
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-orange-600">Kebu Studio Video</p>
          <h1 className="font-display text-3xl font-bold mt-2">New video project</h1>
          <p className="text-sm mt-2 opacity-70 leading-relaxed">
            Multi-track timeline — upload clips, trim, move, save. Same project later grows into Quick
            Edit and pro tools.
          </p>
        </div>
        <StudioEcosystemStrip compact />

        <div className="flex items-center gap-1 rounded-full bg-black/5 p-1 w-fit">
          <button type="button" onClick={() => setTab("blank")} className="rounded-full px-4 py-2 text-[10px] font-black uppercase tracking-wider" style={{ background: tab === "blank" ? "#111" : "transparent", color: tab === "blank" ? "#fff" : "#555" }}>Blank timeline</button>
          <button type="button" onClick={() => setTab("ai")} className="rounded-full px-4 py-2 text-[10px] font-black uppercase tracking-wider" style={{ background: tab === "ai" ? "#111" : "transparent", color: tab === "ai" ? "#fff" : "#555" }}>Kebu AI</button>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider opacity-50">Aspect ratio</p>
          <div className="grid gap-2">
            {VIDEO_ASPECT_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPresetId(p.id)}
                className={`rounded-2xl border px-4 py-3 text-left text-sm ${
                  presetId === p.id ? "border-orange-500 bg-white" : "border-black/10 bg-white/60"
                }`}
              >
                <span className="font-semibold">{p.label}</span>
                <span className="block text-xs opacity-50 mt-0.5">
                  {p.width}×{p.height}
                </span>
              </button>
            ))}
          </div>
        </div>

        {tab === "blank" ? (
          <>
            <label className="block text-sm font-semibold">
              Title
              <input
                className="mt-1 w-full rounded-xl border border-black/10 px-3 py-2 bg-white"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={120}
              />
            </label>
            {error ? <p className="text-sm" style={{ color: "#8B1E1E" }}>{error}</p> : null}
            <button
              type="button"
              disabled={busy}
              onClick={() => void create()}
              className="rounded-full px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50"
              style={{ background: "#E05A2B" }}
            >
              {busy ? "Creating…" : "Open editor"}
            </button>
          </>
        ) : (
          <form onSubmit={(event) => void createFromAi(event)} className="space-y-4">
            <label className="block text-sm font-semibold">
              Identity on this video <span className="font-normal opacity-50">(optional)</span>
              <input
                className="mt-1 w-full rounded-xl border border-black/10 px-3 py-2 bg-white"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                maxLength={120}
                placeholder="Your name, brand or project"
              />
            </label>
            <label className="block text-sm font-semibold">
              What is this video for?
              <textarea
                required
                minLength={8}
                maxLength={800}
                rows={5}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="A short promo for my skincare brand's new oil — warm, editorial, confident."
                className="mt-1 w-full resize-y rounded-xl border border-black/10 px-3 py-2 bg-white text-sm leading-6"
              />
            </label>
            <p className="text-xs leading-relaxed opacity-50">
              Kebu plans a real, editable scene-by-scene storyboard with captions and timing — you drop in your own footage per scene afterward. It does not generate or fabricate real video footage.
            </p>
            {error ? <p className="text-sm" style={{ color: "#8B1E1E" }}>{error}</p> : null}
            {note ? <p className="text-sm text-emerald-700">{note}</p> : null}
            <button
              type="submit"
              disabled={busy || prompt.trim().length < 8}
              className="rounded-full px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50"
              style={{ background: "#E05A2B" }}
            >
              {busy ? "Creating…" : "Create storyboard →"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
