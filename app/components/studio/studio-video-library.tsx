"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { KEBU } from "@/lib/kebu-brand";

type VideoRow = {
  id: string;
  title: string;
  width: number;
  height: number;
  edit_mode: string;
  business_id: string | null;
  updated_at: string;
};

function VideoThumb() {
  return (
    <div
      className="relative h-[110px] w-full overflow-hidden rounded-[10px]"
      style={{ background: "radial-gradient(circle at 65% 25%, rgba(255,85,0,.9), transparent 40%), linear-gradient(160deg, #111, #000)" }}
    >
      <span className="absolute left-1/2 top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-black text-sm">
        ▶
      </span>
    </div>
  );
}

/** Studio video project library: search · rename · duplicate · delete — same convention as StudioDesignLibrary. */
export function StudioVideoLibrary({ initial }: { initial: VideoRow[] }) {
  const router = useRouter();
  const [videos, setVideos] = useState<VideoRow[]>(initial);
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  const refresh = useCallback(async () => {
    const res = await fetch("/api/studio/video", { credentials: "include" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(typeof data.error === "string" ? data.error : "Could not refresh videos.");
      return;
    }
    setVideos(Array.isArray(data.projects) ? data.projects : []);
    setError(null);
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return videos;
    return videos.filter((v) => v.title.toLowerCase().includes(q));
  }, [videos, query]);

  async function duplicate(id: string) {
    setBusyId(id);
    setError(null);
    try {
      const res = await fetch(`/api/studio/video/${id}/duplicate`, {
        method: "POST",
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Duplicate failed.");
        return;
      }
      router.push(`/studio/video/${data.project.id}`);
    } finally {
      setBusyId(null);
    }
  }

  async function remove(id: string) {
    if (!window.confirm("Delete this video project? This cannot be undone.")) return;
    setBusyId(id);
    setError(null);
    try {
      const res = await fetch(`/api/studio/video/${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Delete failed.");
        return;
      }
      await refresh();
    } finally {
      setBusyId(null);
    }
  }

  async function saveRename(id: string) {
    const title = renameValue.trim();
    if (!title) {
      setError("Title cannot be empty.");
      return;
    }
    setBusyId(id);
    setError(null);
    try {
      const res = await fetch(`/api/studio/video/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Rename failed.");
        return;
      }
      setRenamingId(null);
      await refresh();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="min-w-[200px] flex-1 text-xs font-semibold">
          Search videos
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Title…"
            className="mt-1 w-full rounded-xl border px-3 py-2 text-sm"
            style={{ borderColor: KEBU.border }}
          />
        </label>
        <Link
          href="/studio/video/new"
          className="rounded-full px-4 py-2 text-sm font-bold text-white"
          style={{ background: KEBU.orange }}
        >
          + New video
        </Link>
      </div>

      {error ? <p role="alert" className="text-xs" style={{ color: KEBU.red }}>{error}</p> : null}

      {filtered.length === 0 ? (
        <div
          className="rounded-2xl border border-dashed p-10 text-center"
          style={{ borderColor: `${KEBU.border}`, background: "#fff" }}
        >
          <p className="mb-2 text-base font-black">{query ? "No matches" : "No videos here yet"}</p>
          <p className="mb-5 text-sm" style={{ color: KEBU.muted }}>
            Start a blank timeline, or build one from a design.
          </p>
          <Link
            href="/studio/video/new"
            className="inline-flex rounded-full px-5 py-2.5 text-sm font-black uppercase tracking-wide text-white"
            style={{ background: KEBU.orange }}
          >
            + New video
          </Link>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((v) => {
            const renaming = renamingId === v.id;
            return (
              <div
                key={v.id}
                className="flex flex-col overflow-hidden rounded-2xl border bg-white"
                style={{ borderColor: KEBU.border }}
              >
                {!renaming ? (
                  <Link href={`/studio/video/${v.id}`} className="block p-2">
                    <VideoThumb />
                  </Link>
                ) : null}
                <div className="flex flex-1 flex-col gap-2 p-3">
                  {renaming ? (
                    <form
                      className="space-y-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void saveRename(v.id);
                      }}
                    >
                      <input
                        autoFocus
                        value={renameValue}
                        onChange={(e) => setRenameValue(e.target.value)}
                        className="w-full rounded-lg border px-2 py-1.5 text-sm font-semibold"
                        style={{ borderColor: KEBU.border }}
                        maxLength={120}
                      />
                      <div className="flex gap-2">
                        <button type="submit" disabled={busyId === v.id} className="text-xs font-bold underline">
                          Save
                        </button>
                        <button type="button" className="text-xs opacity-60" onClick={() => setRenamingId(null)}>
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : (
                    <Link href={`/studio/video/${v.id}`} className="block min-w-0">
                      <p className="truncate text-sm font-bold">{v.title}</p>
                      <p className="mt-0.5 text-[10px] capitalize" style={{ color: KEBU.muted }}>
                        {v.width}×{v.height} · {v.edit_mode.replaceAll("_", " ")}
                      </p>
                      <p className="mt-1 text-[10px]" style={{ color: KEBU.faint }}>
                        {new Date(v.updated_at).toLocaleDateString()}
                      </p>
                    </Link>
                  )}
                  <div className="flex flex-wrap items-center gap-2 border-t pt-2" style={{ borderColor: KEBU.border }}>
                    <Link href={`/studio/video/${v.id}`} className="text-[11px] font-bold underline">
                      Open
                    </Link>
                    <button
                      type="button"
                      className="text-[11px] font-bold underline"
                      disabled={busyId === v.id}
                      onClick={() => {
                        setRenamingId(v.id);
                        setRenameValue(v.title);
                      }}
                    >
                      Rename
                    </button>
                    <button
                      type="button"
                      className="text-[11px] font-bold underline"
                      disabled={busyId === v.id}
                      onClick={() => void duplicate(v.id)}
                    >
                      Duplicate
                    </button>
                    <button
                      type="button"
                      className="text-[11px] font-bold underline"
                      style={{ color: KEBU.red }}
                      disabled={busyId === v.id}
                      onClick={() => void remove(v.id)}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
