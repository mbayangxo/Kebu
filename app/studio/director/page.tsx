"use client";

import { BoardProposal } from "./board-proposal";
import { ReferenceArchive } from "./reference-archive";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { BoardItem, CreativeDirectorBoard } from "@/lib/studio/creative-director";
import type { InspirationAnalysis } from "@/lib/studio/taar-import";

const field = "min-w-0 rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm";
const button = "rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";

function describe(item: BoardItem) {
  switch (item.kind) {
    case "asset": case "reference": return [item.attribution, item.mediaUrl].filter(Boolean).join(" · ");
    case "note": case "annotation": return item.text;
    case "palette": return item.colors.join(" · ");
    case "concept": return item.title + " — " + item.description;
    default: return item.description;
  }
}

export default function CreativeDirector() {
  const router = useRouter();
  const [boards, setBoards] = useState<CreativeDirectorBoard[]>([]);
  const [id, setId] = useState("");
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState("note");
  const [text, setText] = useState("");
  const [analysis, setAnalysis] = useState<InspirationAnalysis>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const board = boards.find(b => b.id === id);
  const references = board?.items.filter(i => i.kind === "reference" || i.kind === "asset") ?? [];

  async function createCampaign(sourceBoardId: string) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/studio/campaigns", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceBoardId }),
      });
      const result = await response.json();
      if (!response.ok || typeof result.campaign?.id !== "string") {
        throw new Error(result.error || "Could not create the campaign draft.");
      }
      router.push(`/studio/campaigns/${result.campaign.id}`);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not create the campaign draft.");
    } finally {
      setBusy(false);
    }
  }

  async function send(method: "GET" | "POST" | "PATCH", data?: object, analyze = false, signal?: AbortSignal, boardId?: string) {
    setBusy(true);
    setError("");
    try {
      const endpoint = analyze ? "analyze" : boardId ? `boards?id=${encodeURIComponent(boardId)}` : "boards";
      const res = await fetch("/api/studio/creative-director/" + endpoint, {
        method, signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || "Please retry.");
      if (analyze) setAnalysis(body.analysis);
      else if (method === "GET") {
        setBoards(body.boards);
        setId(body.boards[0]?.id ?? "");
      } else {
        setBoards(old => [body.board, ...old.filter(b => b.id !== body.board.id)]);
        setId(body.board.id);
        setAnalysis(undefined);
        setText("");
        if (method === "POST") setTitle("");
      }
    } catch (e) {
      if (!signal?.aborted) setError(e instanceof Error ? e.message : "Could not open your boards.");
    } finally { if (!signal?.aborted) setBusy(false); }
  }

  useEffect(() => {
    const controller = new AbortController();
    const boardId = new URLSearchParams(window.location.search).get("board") ?? undefined;
    void send("GET", undefined, false, controller.signal, boardId);
    return () => controller.abort();
  }, []);

  return <main className="min-h-screen bg-stone-50 px-5 py-10 text-stone-900">
    <div className="mx-auto max-w-5xl space-y-6">
      <Link href="/studio" className="text-sm">← Studio</Link>
      <h1 className="text-4xl font-bold tracking-tight">Creative Director</h1>
      {error && <p role="alert" className="text-red-800">{error}</p>}
      {busy && <p role="status">Working…</p>}
      <fieldset disabled={busy} className="grid min-w-0 gap-8 md:grid-cols-[15rem_1fr]">
        <aside>
          <Link href="/studio/director" onClick={() => void send("GET")} className="mb-3 block text-sm underline">All boards</Link>
          <BoardProposal onCreated={created => {
            setBoards(old => [created, ...old.filter(b => b.id !== created.id)]);
            setId(created.id); setAnalysis(undefined); setText(""); setError("");
          }} />
          <form className="mb-6 grid gap-2" onSubmit={e => { e.preventDefault(); void send("POST", { title }); }}>
            <input className={field} aria-label="Board name" placeholder="Board name" value={title} maxLength={160} onChange={e => setTitle(e.target.value)} />
            <button className={button} disabled={!title.trim()}>Create board</button>
          </form>
          {boards.map(b => <button key={b.id} className="block w-full break-words rounded-lg p-3 text-left aria-pressed:bg-orange-100"
            aria-pressed={id === b.id} onClick={() => { setId(b.id); setAnalysis(undefined); setText(""); }}>{b.title}</button>)}
        </aside>
        {board && <section className="min-w-0 space-y-4">
          <h2 className="break-words text-2xl font-semibold">{board.title}</h2>
          <button className={button} type="button" onClick={() => void createCampaign(board.id)}>
            Create campaign draft
          </button>
          <ReferenceArchive key={board.id} boardId={board.id} />
          <form className="grid gap-2" onSubmit={e => {
            e.preventDefault();
            const value = text.trim();
            const appendItem = kind === "reference" ? { kind, mediaUrl: value, mediaType: "url", source: "upload" }
              : kind === "shot" ? { kind, description: value } : { kind, text: value };
            void send("PATCH", { id, appendItem });
          }}>
            <select className={field} aria-label="Item type" value={kind} onChange={e => { setKind(e.target.value); setText(""); }}>
              <option value="note">Production note</option><option value="shot">Shot</option><option value="reference">Reference link</option>
            </select>
            {kind === "reference" ? <input className={field} type="url" pattern="https://.+" placeholder="https://" aria-label="Reference link" maxLength={2000} value={text} onChange={e => setText(e.target.value)} /> :
              <textarea className={field} aria-label="Description" maxLength={kind === "shot" ? 500 : 2000} value={text} onChange={e => setText(e.target.value)} />}
            <button className={button} disabled={!text.trim()}>Add to board</button>
          </form>
          {references.length > 0 && <button className={button} onClick={() => send("POST", { items: references.slice(0,40) }, true)}>
            Ask Yandé about {Math.min(40, references.length)} reference descriptions</button>}
          {analysis && <aside className="space-y-2 rounded-xl bg-orange-100 p-4">
            <h3 className="font-bold">Suggested direction</h3>
            <p>{analysis.originalConceptDirection}</p><p>{analysis.techniqueNotes}</p>
            <p>{analysis.dominantColors.join(" · ")}</p>
          </aside>}
          {board.items.map((item, i) => <article key={i} className="rounded-xl border border-stone-200 bg-white p-4">
            <h3 className="text-xs font-bold uppercase tracking-wide text-stone-500">{item.kind}</h3>
            <p className="mt-2 whitespace-pre-wrap break-words">{describe(item)}</p>
          </article>)}
        </section>}
      </fieldset>
    </div>
  </main>;
}
