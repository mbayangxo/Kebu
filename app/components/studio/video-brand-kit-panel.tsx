"use client";

import { useCallback, useEffect, useState } from "react";
import type { BrandKitRow } from "@/lib/studio/brand-kit";

/**
 * A small, self-contained quick-reference panel for Video Studio: which
 * Brand Kit applies to this project, and its colors/fonts as swatches a
 * click copies to the clipboard. Deliberately does not rewrite any clip's
 * own styling — see supabase/rollouts/studio-video-brand-kit.sql for why.
 */
export function VideoBrandKitPanel({ projectId, businessId }: { projectId: string; businessId: string | null }) {
  const [open, setOpen] = useState(false);
  const [kit, setKit] = useState<BrandKitRow | null>(null);
  const [kits, setKits] = useState<BrandKitRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/studio/video/${projectId}/brand-kit`, { credentials: "include" });
    const data = await res.json().catch(() => ({}));
    if (res.ok) setKit((data.kit ?? null) as BrandKitRow | null);
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const q = businessId ? `?businessId=${businessId}` : "";
    void fetch(`/api/studio/brand-kit${q}`, { credentials: "include" })
      .then((r) => r.json())
      .then((data) => setKits((data.kits ?? []) as BrandKitRow[]))
      .catch(() => setKits([]));
  }, [open, businessId]);

  async function apply(brandKitId: string | null) {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch(`/api/studio/video/${projectId}/brand-kit`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brandKitId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNote(data.error ?? "Could not apply the brand kit.");
        return;
      }
      setKit((data.kit ?? null) as BrandKitRow | null);
      setNote(brandKitId ? "Brand kit applied." : "Brand kit removed.");
    } finally {
      setBusy(false);
    }
  }

  async function copySwatch(label: string, hex: string) {
    try {
      await navigator.clipboard.writeText(hex);
      setNote(`${label} (${hex}) copied — paste it into whatever you're styling.`);
    } catch {
      setNote(`${label}: ${hex}`);
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="rounded-md border border-white/15 px-2 py-1 text-[9px] font-bold uppercase tracking-wider text-white/60 hover:bg-white/[.06] hover:text-white"
        title="This project's Brand Kit — a quick palette reference, applied changes elsewhere are not automatic"
      >
        {kit ? `Brand · ${kit.name}` : "No brand kit"}
      </button>
      {open ? (
        <div className="absolute left-0 top-full z-20 mt-1 w-72 rounded-lg border border-white/10 bg-[#1c1c1c] p-3 text-xs text-white shadow-xl">
          {kit ? (
            <div className="space-y-2">
              <p className="font-bold">{kit.name}</p>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ["Primary", kit.primary_color],
                    ["Accent", kit.accent_color],
                    ["Background", kit.background_color],
                    ["Text", kit.text_color],
                  ] as const
                ).map(([label, hex]) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => void copySwatch(label, hex)}
                    title={`${label}: ${hex} — click to copy`}
                    className="flex items-center gap-1 rounded-full border border-white/10 px-1.5 py-1 text-[9px] font-semibold text-white/80"
                  >
                    <span className="inline-block h-3 w-3 rounded-full border border-white/20" style={{ background: hex }} />
                    {label}
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-white/50">
                {kit.font_display} · {kit.font_body}
              </p>
              {businessId ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void apply(null)}
                  className="rounded-full border border-red-400/30 px-2 py-1 text-[9px] font-bold uppercase text-red-300 disabled:opacity-40"
                >
                  Remove brand kit
                </button>
              ) : null}
            </div>
          ) : (
            <p className="opacity-70">No brand kit applied yet.</p>
          )}
          {businessId ? (
            <div className="mt-2 space-y-1 border-t border-white/10 pt-2">
              <p className="text-[9px] font-bold uppercase tracking-wider opacity-60">Apply a kit from this space</p>
              {kits.length === 0 ? <p className="text-[10px] opacity-50">No brand kits saved yet.</p> : null}
              {kits.map((k) => (
                <button
                  key={k.id}
                  type="button"
                  disabled={busy || k.id === kit?.id}
                  onClick={() => void apply(k.id)}
                  className="block w-full rounded-md px-2 py-1 text-left text-[10px] hover:bg-white/[.06] disabled:opacity-40"
                >
                  {k.name}
                  {k.id === kit?.id ? " (current)" : ""}
                </button>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-[10px] opacity-50">Switch to a Kebu business space to apply a shared brand kit.</p>
          )}
          {note ? <p className="mt-2 text-[10px] text-orange-200">{note}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
