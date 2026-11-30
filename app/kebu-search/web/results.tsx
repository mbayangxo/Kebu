"use client";

import { useEffect, useState } from "react";

type Hit = { url: string; title: string; summary: string };
export function WebResults({ query }: { query: string }) {
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    async function search() {
      try {
        const response = await fetch("/api/search/web?" + new URLSearchParams({ q: query }), { signal: controller.signal });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || "Web search unavailable.");
        if (!controller.signal.aborted) setHits(payload.results);
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Web search unavailable.");
      }
    }
    void search();
    return () => controller.abort();
  }, [query]);
  if (error) return <p role="alert" className="mt-6">{error}</p>;
  if (!hits) return <p role="status" className="mt-6">Searching…</p>;
  if (!hits.length) return <p className="mt-6">No web results for “{query}”.</p>;
  return <ul className="mt-8 space-y-5">{hits.map(hit => <li key={hit.url}>
    <a className="font-semibold underline" href={hit.url} rel="noreferrer">{hit.title}</a>
    <p className="text-xs">{new URL(hit.url).hostname}</p><p>{hit.summary}</p>
  </li>)}</ul>;
}
