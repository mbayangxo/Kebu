"use client";

import { useState } from "react";
import { BUILDER_PANEL as BUILDER } from "@/lib/create/builder-panel-appearance";
import { ASSET_PROMPT_CATEGORIES, type AssetPromptCategory } from "@/lib/create/asset-prompt-categories";

const CATEGORY_OPTIONS: { value: AssetPromptCategory; label: string }[] = [
  { value: "editorial_photography", label: "Editorial photography" },
  { value: "fashion_photography", label: "Fashion photo (a pose/look)" },
  { value: "architectural_photography", label: "Architectural / cityscape photo" },
  { value: "individual_building", label: "One isolated building" },
  { value: "transparent_cutout", label: "Transparent cutout subject" },
  { value: "animal", label: "Animal" },
  { value: "flower", label: "Flower / floral arrangement" },
  { value: "object", label: "Decorative object" },
  { value: "decorative_element", label: "Decorative graphic element" },
  { value: "texture_background", label: "Texture / paper / background" },
  { value: "illustration", label: "Illustration" },
];

type GeneratedPrompt = { label: string; prompt: string };

export function AssetPromptGenerator({
  /** Already-uploaded photo URLs from this project's own library, offered as identity-reference choices. */
  availablePhotos,
  onClose,
}: {
  availablePhotos: { url: string; alt: string | null }[];
  onClose: () => void;
}) {
  const [category, setCategory] = useState<AssetPromptCategory>(ASSET_PROMPT_CATEGORIES[0]);
  const [subject, setSubject] = useState("");
  const [styleDirection, setStyleDirection] = useState("");
  const [collectionSize, setCollectionSize] = useState(1);
  const [representsRealPerson, setRepresentsRealPerson] = useState(false);
  const [referencePhotoUrl, setReferencePhotoUrl] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ sharedStyleNotes: string; prompts: GeneratedPrompt[]; referenceWarnings?: string[] } | null>(null);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);

  const canSubmit = subject.trim().length > 0 && (!representsRealPerson || Boolean(referencePhotoUrl)) && !loading;

  async function submit() {
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch("/api/create/asset-prompt-gen", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          brief: { category, subject: subject.trim(), styleDirection: styleDirection.trim() || undefined, collectionSize, representsRealPerson },
          referenceImageUrls: representsRealPerson && referencePhotoUrl ? [referencePhotoUrl] : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Could not generate a prompt.");
        return;
      }
      setResult(data);
    } catch {
      setError("Network error.");
    } finally {
      setLoading(false);
    }
  }

  async function copy(text: string, index: number) {
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedIndex(index);
      setTimeout(() => setCopiedIndex((i) => (i === index ? null : i)), 1500);
    } catch {
      /* Clipboard unavailable — the text is still selectable/visible. */
    }
  }

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/55 p-2 sm:p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="asset-prompt-gen-title"
        className="flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-2xl"
        style={{ background: BUILDER.surface, border: `1px solid ${BUILDER.border}` }}
      >
        <div className="flex items-center justify-between border-b px-4 py-3" style={{ borderColor: BUILDER.border }}>
          <h2 id="asset-prompt-gen-title" className="text-sm font-bold" style={{ color: BUILDER.ink }}>
            Generate an asset prompt
          </h2>
          <button type="button" onClick={onClose} className="rounded-full px-2 py-1 text-xs font-bold" style={{ color: BUILDER.muted }} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          <p className="text-[11px] leading-relaxed" style={{ color: BUILDER.muted }}>
            Kebu doesn&apos;t generate images itself yet — but it can write you a precise prompt to paste into any image generator. Bring the result back and upload it here; it flows through the exact same cutout, outline and layering tools as any other photo.
          </p>

          <label className="block text-[10px] font-bold uppercase tracking-wide" style={{ color: BUILDER.muted }}>
            What kind of asset?
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as AssetPromptCategory)}
              className="mt-1 w-full rounded-lg border px-2 py-2 text-sm font-normal normal-case"
              style={{ borderColor: BUILDER.border, color: BUILDER.ink, background: BUILDER.surface }}
            >
              {CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </label>

          <label className="block text-[10px] font-bold uppercase tracking-wide" style={{ color: BUILDER.muted }}>
            What should it show?
            <textarea
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              rows={2}
              placeholder="e.g. a pair of vintage reading glasses, flat on a white surface"
              className="mt-1 w-full rounded-lg border px-2 py-2 text-sm font-normal normal-case"
              style={{ borderColor: BUILDER.border, color: BUILDER.ink, background: BUILDER.surface }}
            />
          </label>

          <label className="block text-[10px] font-bold uppercase tracking-wide" style={{ color: BUILDER.muted }}>
            Style / lighting / color direction (optional)
            <input
              value={styleDirection}
              onChange={(e) => setStyleDirection(e.target.value)}
              placeholder="e.g. warm golden-hour light, hot pink and magenta palette"
              className="mt-1 w-full rounded-lg border px-2 py-2 text-sm font-normal normal-case"
              style={{ borderColor: BUILDER.border, color: BUILDER.ink, background: BUILDER.surface }}
            />
          </label>

          <label className="block text-[10px] font-bold uppercase tracking-wide" style={{ color: BUILDER.muted }}>
            How many, as one matching set?
            <input
              type="number"
              min={1}
              max={8}
              value={collectionSize}
              onChange={(e) => setCollectionSize(Math.max(1, Math.min(8, Number(e.target.value) || 1)))}
              className="mt-1 w-20 rounded-lg border px-2 py-2 text-sm font-normal normal-case"
              style={{ borderColor: BUILDER.border, color: BUILDER.ink, background: BUILDER.surface }}
            />
          </label>

          <label className="flex items-center gap-2 text-[11px] font-semibold" style={{ color: BUILDER.ink }}>
            <input type="checkbox" checked={representsRealPerson} onChange={(e) => setRepresentsRealPerson(e.target.checked)} />
            This should depict a specific real person (e.g. you)
          </label>

          {representsRealPerson ? (
            <label className="block text-[10px] font-bold uppercase tracking-wide" style={{ color: BUILDER.muted }}>
              Reference photo of that person
              <select
                value={referencePhotoUrl}
                onChange={(e) => setReferencePhotoUrl(e.target.value)}
                className="mt-1 w-full rounded-lg border px-2 py-2 text-sm font-normal normal-case"
                style={{ borderColor: BUILDER.border, color: BUILDER.ink, background: BUILDER.surface }}
              >
                <option value="">Choose from your library…</option>
                {availablePhotos.map((p) => (
                  <option key={p.url} value={p.url}>{p.alt || p.url.split("/").pop()}</option>
                ))}
              </select>
              {availablePhotos.length === 0 ? (
                <span className="mt-1 block text-[10px] font-normal normal-case" style={{ color: BUILDER.muted }}>
                  Upload a real photo of this person to your library first.
                </span>
              ) : null}
            </label>
          ) : null}

          {error ? <p className="text-[11px] font-semibold" style={{ color: "#B42318" }}>{error}</p> : null}

          <button
            type="button"
            disabled={!canSubmit}
            onClick={submit}
            className="w-full rounded-lg py-2.5 text-xs font-bold uppercase tracking-wide text-white disabled:opacity-50"
            style={{ background: BUILDER.action, color: BUILDER.onAction }}
          >
            {loading ? "Writing your prompt…" : "Generate prompt"}
          </button>

          {result ? (
            <div className="space-y-2 rounded-lg border p-3" style={{ borderColor: BUILDER.border }}>
              <p className="text-[10px] font-bold uppercase tracking-wide" style={{ color: BUILDER.muted }}>Shared style notes</p>
              <p className="text-[11px] leading-relaxed" style={{ color: BUILDER.ink }}>{result.sharedStyleNotes}</p>
              {result.referenceWarnings?.map((w, i) => (
                <p key={i} className="text-[10px]" style={{ color: "#B45309" }}>{w}</p>
              ))}
              {result.prompts.map((p, i) => (
                <div key={i} className="rounded-lg border p-2" style={{ borderColor: BUILDER.border, background: BUILDER.surfaceMuted }}>
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold" style={{ color: BUILDER.ink }}>{p.label}</span>
                    <button type="button" onClick={() => copy(p.prompt, i)} className="text-[10px] font-bold uppercase tracking-wide" style={{ color: BUILDER.action }}>
                      {copiedIndex === i ? "Copied" : "Copy"}
                    </button>
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed" style={{ color: BUILDER.muted }}>{p.prompt}</p>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
