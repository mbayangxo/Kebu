"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { StudioWorldNav } from "@/app/components/studio/studio-world-nav";
import { KEBU } from "@/lib/kebu-brand";
import {
  ACCESSORIES,
  EXPRESSION_PRESETS,
  EYE_STYLES,
  FACE_SHAPES,
  MOUTH_STYLES,
  defaultStickerSpec,
  renderStickerSvg,
  stickerFromExpression,
  type Accessory,
  type EyeStyle,
  type ExpressionPresetName,
  type FaceShape,
  type MouthStyle,
  type StickerSpec,
} from "@/lib/studio/sticker-kit";
import { STICKER_ANIMATIONS, stickerAnimationCss, stickerAnimationClassName, type StickerAnimation } from "@/lib/studio/sticker-animation";
import { downloadStickerPng, pngDataUrlToFile, stickerToPngDataUrl } from "@/lib/studio/sticker-export";

type CollectionItem = { id: string; spec: StickerSpec; animation: StickerAnimation; label: string };
type Collection = { id: string; name: string; items: CollectionItem[] };

const label = "block text-[9px] font-black uppercase tracking-[.14em]";
const fieldStyle = { borderColor: KEBU.borders.default };

export default function StickerStudioPage() {
  const router = useRouter();
  const [spec, setSpec] = useState<StickerSpec>(defaultStickerSpec());
  const [animation, setAnimation] = useState<StickerAnimation>("none");
  const [itemLabel, setItemLabel] = useState("");
  const [publishing, setPublishing] = useState(false);

  const [collections, setCollections] = useState<Collection[]>([]);
  const [activeCollectionId, setActiveCollectionId] = useState<string | null>(null);
  const [newCollectionName, setNewCollectionName] = useState("My stickers");
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const svg = useMemo(() => renderStickerSvg(spec), [spec]);
  const animationCss = useMemo(() => stickerAnimationCss(animation), [animation]);
  const activeCollection = collections.find((c) => c.id === activeCollectionId) ?? null;

  async function load() {
    const res = await fetch("/api/studio/sticker-collections", { credentials: "include" });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      const items = (data.collections ?? []).map((c: { id: string; name: string; items: CollectionItem[] }) => ({ id: c.id, name: c.name, items: c.items ?? [] }));
      setCollections(items);
    }
    setLoaded(true);
  }

  useEffect(() => {
    void load();
  }, []);

  function applyExpression(name: ExpressionPresetName) {
    setSpec((prev) => stickerFromExpression(name, { baseColor: prev.baseColor, accentColor: prev.accentColor }));
  }

  function addToCollection() {
    if (!activeCollection) {
      setError("Create or choose a collection first.");
      return;
    }
    const item: CollectionItem = { id: `s${Date.now().toString(36)}`, spec, animation, label: itemLabel.trim() };
    setCollections((prev) => prev.map((c) => (c.id === activeCollection.id ? { ...c, items: [...c.items, item] } : c)));
    setItemLabel("");
    setNote("Added to the collection — click Save to keep it.");
  }

  function removeFromCollection(itemId: string) {
    if (!activeCollection) return;
    setCollections((prev) => prev.map((c) => (c.id === activeCollection.id ? { ...c, items: c.items.filter((i) => i.id !== itemId) } : c)));
  }

  async function createCollection(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/studio/sticker-collections", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newCollectionName.trim() || "My stickers", items: [] }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "Could not create this collection.");
      setCollections((prev) => [{ id: data.collection.id, name: data.collection.name, items: data.collection.items ?? [] }, ...prev]);
      setActiveCollectionId(data.collection.id);
      setNote("Collection created.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create this collection.");
    } finally {
      setBusy(false);
    }
  }

  async function saveActiveCollection() {
    if (!activeCollection) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/studio/sticker-collections/${activeCollection.id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: activeCollection.items }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "Could not save this collection.");
      setNote("Collection saved.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save this collection.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteActiveCollection() {
    if (!activeCollection) return;
    if (!window.confirm(`Delete "${activeCollection.name}"? This can't be undone.`)) return;
    setBusy(true);
    try {
      await fetch(`/api/studio/sticker-collections/${activeCollection.id}`, { method: "DELETE", credentials: "include" });
      setCollections((prev) => prev.filter((c) => c.id !== activeCollection.id));
      setActiveCollectionId(null);
      setNote("Collection deleted.");
    } finally {
      setBusy(false);
    }
  }

  async function exportPng(exportSpec: StickerSpec, filename: string) {
    const result = await stickerToPngDataUrl(exportSpec, 512);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    downloadStickerPng(result.dataUrl, filename);
  }

  /**
   * Rasterizes this sticker and uploads it through the existing Studio
   * upload route (the real, already-proven general-purpose path into the
   * site-assets bucket — no new storage decision needed), then hands off
   * to the existing Sell form with the real hosted URL pre-filled.
   * Pricing/licensing stays an explicit decision on that form; this never
   * auto-submits a listing.
   */
  async function publishToMarketplace(publishSpec: StickerSpec, name: string) {
    setPublishing(true);
    setError(null);
    try {
      const rendered = await stickerToPngDataUrl(publishSpec, 512);
      if ("error" in rendered) {
        setError(rendered.error);
        return;
      }
      const made = pngDataUrlToFile(rendered.dataUrl, `${name || "sticker"}.png`);
      if ("error" in made) {
        setError(made.error);
        return;
      }
      const form = new FormData();
      form.set("file", made.file);
      const res = await fetch("/api/studio/upload", { method: "POST", credentials: "include", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Could not upload this sticker for publishing.");
        return;
      }
      const params = new URLSearchParams({ kind: "sticker", fileUrl: data.url, previewUrl: data.url, name: name || "Sticker" });
      router.push(`/studio/assets/sell?${params.toString()}`);
    } finally {
      setPublishing(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#FFFCF8] text-black">
      <StudioWorldNav />
      <main className="mx-auto max-w-[1040px] px-4 py-7 sm:px-7 lg:px-10">
        <header className="mb-7 border-b pb-6" style={fieldStyle}>
          <p className="text-[10px] font-black uppercase tracking-[.18em]" style={{ color: KEBU.orange }}>Emoji & Sticker Studio</p>
          <h1 className="mt-2 text-4xl font-black tracking-[-.04em] sm:text-5xl">Draw an original character.</h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed" style={{ color: KEBU.muted }}>
            Every sticker here is Kebu&apos;s own vector art, built from parts you choose — not your device&apos;s emoji font. Save a set as a collection, export a
            transparent PNG, or <Link href="/studio/assets/sell" className="underline">publish one to the marketplace</Link>.
          </p>
        </header>

        {error ? <div role="alert" className="mb-5 rounded-[16px] border px-4 py-3 text-xs font-semibold" style={{ borderColor: KEBU.status.errorBorder, background: KEBU.status.errorBg, color: KEBU.status.errorText }}>{error}</div> : null}
        {note ? <div role="status" className="mb-5 rounded-[16px] border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">{note}</div> : null}

        <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
          <section className="space-y-4 rounded-[20px] border p-5" style={fieldStyle}>
            <p className="text-[11px] font-black uppercase tracking-wide">Expression presets</p>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(EXPRESSION_PRESETS) as ExpressionPresetName[]).map((name) => (
                <button key={name} type="button" onClick={() => applyExpression(name)} className="rounded-full border px-3 py-1 text-[10px] font-bold capitalize" style={fieldStyle}>
                  {name.replace(/_/g, " ")}
                </button>
              ))}
            </div>

            <label className={label} style={{ color: KEBU.muted }}>
              Face shape
              <select value={spec.faceShape} onChange={(e) => setSpec((s) => ({ ...s, faceShape: e.target.value as FaceShape }))} className="mt-2 min-h-11 w-full rounded-xl border px-3 text-sm" style={fieldStyle}>
                {FACE_SHAPES.map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            </label>
            <label className={label} style={{ color: KEBU.muted }}>
              Eyes
              <select value={spec.eyes} onChange={(e) => setSpec((s) => ({ ...s, eyes: e.target.value as EyeStyle }))} className="mt-2 min-h-11 w-full rounded-xl border px-3 text-sm" style={fieldStyle}>
                {EYE_STYLES.map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            </label>
            <label className={label} style={{ color: KEBU.muted }}>
              Mouth
              <select value={spec.mouth} onChange={(e) => setSpec((s) => ({ ...s, mouth: e.target.value as MouthStyle }))} className="mt-2 min-h-11 w-full rounded-xl border px-3 text-sm" style={fieldStyle}>
                {MOUTH_STYLES.map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            </label>
            <label className={label} style={{ color: KEBU.muted }}>
              Accessory
              <select value={spec.accessory} onChange={(e) => setSpec((s) => ({ ...s, accessory: e.target.value as Accessory }))} className="mt-2 min-h-11 w-full rounded-xl border px-3 text-sm" style={fieldStyle}>
                {ACCESSORIES.map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={spec.blush} onChange={(e) => setSpec((s) => ({ ...s, blush: e.target.checked }))} />
              Blush
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex items-center gap-2 text-xs">
                <input type="color" value={spec.baseColor} onChange={(e) => setSpec((s) => ({ ...s, baseColor: e.target.value }))} />
                Face color
              </label>
              <label className="flex items-center gap-2 text-xs">
                <input type="color" value={spec.accentColor} onChange={(e) => setSpec((s) => ({ ...s, accentColor: e.target.value }))} />
                Line color
              </label>
            </div>
            <label className={label} style={{ color: KEBU.muted }}>
              Animated reaction
              <select value={animation} onChange={(e) => setAnimation(e.target.value as StickerAnimation)} className="mt-2 min-h-11 w-full rounded-xl border px-3 text-sm" style={fieldStyle}>
                {STICKER_ANIMATIONS.map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            </label>
          </section>

          <section className="space-y-5">
            <div className="rounded-[20px] border p-6" style={fieldStyle}>
              <style>{animationCss}</style>
              <div className="flex items-center justify-center rounded-2xl bg-[#FAFAF8] p-6">
                <div
                  className={animationCss ? stickerAnimationClassName(animation) : undefined}
                  style={{ width: 180, height: 180 }}
                  dangerouslySetInnerHTML={{ __html: svg }}
                />
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <input value={itemLabel} onChange={(e) => setItemLabel(e.target.value)} placeholder="Label (optional)" className="min-h-11 flex-1 rounded-xl border px-3 text-sm" style={fieldStyle} />
                <button type="button" onClick={addToCollection} className="min-h-11 rounded-full px-5 text-[10px] font-black uppercase tracking-[.12em] text-white" style={{ background: "#0F0D33" }}>
                  Add to collection
                </button>
                <button type="button" onClick={() => void exportPng(spec, "sticker.png")} className="min-h-11 rounded-full border px-5 text-[10px] font-black uppercase tracking-[.12em]" style={fieldStyle}>
                  Export PNG
                </button>
                <button
                  type="button"
                  disabled={publishing}
                  onClick={() => void publishToMarketplace(spec, itemLabel.trim())}
                  className="min-h-11 rounded-full px-5 text-[10px] font-black uppercase tracking-[.12em] text-white disabled:opacity-40"
                  style={{ background: "linear-gradient(90deg,#FF6A00,#FF1F1F)" }}
                >
                  {publishing ? "Preparing…" : "Publish to marketplace"}
                </button>
              </div>
            </div>

            <div className="rounded-[20px] border p-5" style={fieldStyle}>
              <p className="mb-3 text-[11px] font-black uppercase tracking-wide">Collections</p>
              <form onSubmit={(e) => void createCollection(e)} className="mb-4 flex flex-wrap gap-2">
                <input value={newCollectionName} onChange={(e) => setNewCollectionName(e.target.value)} className="min-h-11 flex-1 rounded-xl border px-3 text-sm" style={fieldStyle} placeholder="Collection name" />
                <button type="submit" disabled={busy} className="min-h-11 rounded-full px-5 text-[10px] font-black uppercase tracking-[.12em] text-white disabled:opacity-40" style={{ background: "linear-gradient(90deg,#FF6A00,#FF1F1F)" }}>
                  New collection
                </button>
              </form>

              {!loaded ? (
                <p className="text-sm" style={{ color: KEBU.muted }}>Loading…</p>
              ) : collections.length === 0 ? (
                <p className="text-sm" style={{ color: KEBU.muted }}>No collections yet — create one above.</p>
              ) : (
                <div className="flex flex-wrap gap-2 mb-4">
                  {collections.map((c) => (
                    <button key={c.id} type="button" onClick={() => setActiveCollectionId(c.id)} className="rounded-full px-3 py-1 text-xs border" style={{ ...fieldStyle, background: c.id === activeCollectionId ? "#0F0D33" : undefined, color: c.id === activeCollectionId ? "#fff" : undefined }}>
                      {c.name} ({c.items.length})
                    </button>
                  ))}
                </div>
              )}

              {activeCollection ? (
                <div>
                  <div className="mb-3 flex gap-2">
                    <button type="button" disabled={busy} onClick={() => void saveActiveCollection()} className="min-h-10 rounded-full px-4 text-[10px] font-black uppercase tracking-[.12em] text-white disabled:opacity-40" style={{ background: "#0F0D33" }}>
                      Save
                    </button>
                    <button type="button" disabled={busy} onClick={() => void deleteActiveCollection()} className="min-h-10 rounded-full border px-4 text-[10px] font-black uppercase tracking-[.12em] text-red-700" style={{ borderColor: KEBU.status.errorBorder }}>
                      Delete collection
                    </button>
                  </div>
                  {activeCollection.items.length === 0 ? (
                    <p className="text-sm" style={{ color: KEBU.muted }}>Nothing in this collection yet.</p>
                  ) : (
                    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {activeCollection.items.map((item) => (
                        <li key={item.id} className="rounded-xl border p-3 text-center" style={fieldStyle}>
                          <div style={{ width: 64, height: 64, margin: "0 auto" }} dangerouslySetInnerHTML={{ __html: renderStickerSvg(item.spec) }} />
                          <p className="mt-1 truncate text-[10px]" style={{ color: KEBU.muted }}>{item.label || "Untitled"}</p>
                          <div className="mt-2 flex justify-center gap-1">
                            <button type="button" onClick={() => void exportPng(item.spec, `${item.label || "sticker"}.png`)} className="text-[9px] underline">Export</button>
                            <button type="button" onClick={() => removeFromCollection(item.id)} className="text-[9px] text-red-600 underline">Remove</button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : null}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
