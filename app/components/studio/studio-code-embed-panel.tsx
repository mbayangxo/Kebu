"use client";

import { useEffect, useState } from "react";
import type { CodeFiles } from "@/lib/kebu-code/workspace";

type WorkspaceRow = { id: string; title: string; revision: number; updated_at: string };

/**
 * Lets a Studio canvas pull in one of the owner's own Kebu Code projects as
 * a read-only embed layer. This is a point-in-time snapshot, not a live
 * link: picking a project fetches its current saved files once, and the
 * embed layer keeps that copy until the owner explicitly re-embeds it.
 * Reuses the existing, already-ownership-scoped `/api/code` endpoint —
 * no new backend surface for this integration.
 */
export function StudioCodeEmbedPanel({
  onEmbed,
  readOnly,
}: {
  onEmbed: (snapshot: { projectId: string; title: string; revision: number; files: CodeFiles }) => void;
  readOnly?: boolean;
}) {
  const [workspaces, setWorkspaces] = useState<WorkspaceRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/code", { credentials: "include" })
      .then((res) => res.json())
      .then((data) => setWorkspaces(Array.isArray(data.workspaces) ? data.workspaces : []))
      .catch((cause) => setError(cause instanceof Error ? cause.message : "Could not load your Kebu Code projects."));
  }, []);

  async function pick(row: WorkspaceRow) {
    if (readOnly || loadingId) return;
    setLoadingId(row.id);
    setError(null);
    try {
      const res = await fetch(`/api/code?id=${row.id}`, { credentials: "include" });
      const data = await res.json();
      if (!res.ok || !data.workspace) throw new Error(data.error ?? "That project could not be loaded.");
      onEmbed({ projectId: data.workspace.id, title: data.workspace.title, revision: data.workspace.revision, files: data.workspace.files });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "That project could not be embedded.");
    } finally {
      setLoadingId(null);
    }
  }

  return (
    <div className="space-y-2 border-t border-white/10 pt-3">
      <div>
        <p className="text-[9px] font-black uppercase tracking-wider text-white/60">Your Kebu Code projects</p>
        <p className="text-[9px] text-white/40">Embeds a snapshot of the project's saved source, read-only. It won't update automatically — re-embed it to pull a newer save.</p>
      </div>
      {error ? <p className="text-[9px] text-red-400">{error}</p> : null}
      {workspaces === null ? (
        <p className="text-[9px] text-white/40">Loading…</p>
      ) : workspaces.length === 0 ? (
        <p className="text-[9px] text-white/40">No Kebu Code projects yet. Create one in Kebu Code, then come back to embed it here.</p>
      ) : (
        <div className="space-y-1">
          {workspaces.map((row) => (
            <button
              key={row.id}
              type="button"
              disabled={readOnly || loadingId !== null}
              onClick={() => void pick(row)}
              className="flex w-full items-center gap-2 rounded-lg border border-white/10 bg-[#17181B] px-2 py-2 text-left hover:border-orange-400 disabled:opacity-40"
            >
              <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm text-[9px] font-bold" style={{ background: "#5B8CFF", color: "#0B0F14" }}>{"</>"}</span>
              <span className="min-w-0 flex-1 truncate text-[10px] font-bold">{row.title}</span>
              <span className="shrink-0 text-[9px] text-white/40">{loadingId === row.id ? "Loading…" : `rev ${row.revision}`}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
