"use client";
import { useState } from "react";
import type { BoardDraft, CreativeDirectorBoard } from "@/lib/studio/creative-director";

type Proposal = { draft: BoardDraft; workspace: string | null; creator: string };
const input = "w-full min-w-0 rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm";

export function BoardProposal({ onCreated }: { onCreated: (board: CreativeDirectorBoard) => void }) {
  const [brief, setBrief] = useState("");
  const [proposal, setProposal] = useState<Proposal>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/studio/creative-director/" + (proposal ? "boards" : "propose"), {
        method: "POST", headers: {"Content-Type":"application/json"},
        body: JSON.stringify(proposal ? { ...proposal.draft,
          review: { creator:proposal.creator, workspace:proposal.workspace } } : { brief }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Try again.");
      if (!proposal) setProposal(result);
      else {
        onCreated(result.board);
        setBrief("");
        setProposal(undefined);
      }
    } catch (e) { setError(e instanceof Error ? e.message : "Try again."); }
    finally { setBusy(false); }
  }

  return <details className="mb-5 rounded-xl border border-stone-300 p-3">
    <summary className="cursor-pointer text-sm font-semibold">Plan with Yandé</summary>
    <fieldset disabled={busy} className="mt-3 grid min-w-0 gap-3 text-sm">
      <label>Creative brief
        <textarea className={input} rows={5} maxLength={3000} readOnly={!!proposal}
          placeholder="Describe the audience, mood, location and key shots." value={brief}
          onChange={e => setBrief(e.target.value)} />
      </label>
      {proposal && <>
        <p>Review the draft. Saving creates a separate board.</p>
        <label>Draft title<input className={input} maxLength={160} value={proposal.draft.title}
          onChange={e => setProposal({...proposal, draft:{...proposal.draft, title:e.target.value, items:proposal.draft.items.map(i => i.kind === "concept" ? {...i,title:e.target.value} : i)}})} /></label>
        {proposal.draft.items.map((item,index) => {
          function edit(next: typeof item) {
            if (!proposal) return;
            const items = proposal.draft.items.slice();
            items[index] = next;
            setProposal({...proposal, draft:{...proposal.draft, items}});
          }
          if (item.kind === "palette") return <div key={index} className="flex flex-wrap gap-1">
            {item.colors.map((color,i) => <input type="color" key={i} aria-label={"Color "+(i+1)} value={color}
              onChange={e => edit({...item, colors:item.colors.map((c,j) => i === j ? e.target.value : c)})} />)}
          </div>;
          if (item.kind !== "concept" && item.kind !== "shot") return null;
          return <label key={index}>{item.kind === "concept" ? "Concept" : "Shot "+(index-1)}
            <textarea className={input} rows={4} value={item.description} maxLength={item.kind === "concept" ? 2000 : 500}
              onChange={e => edit({...item, description:e.target.value})} />
          </label>;
        })}
        <button type="button" onClick={() => {setProposal(undefined); setError("");}}>Discard draft and edit brief</button>
      </>}
      {error && <p role="alert" className="text-red-800">{error}</p>}
      <button type="button" className="rounded-lg bg-stone-900 px-3 py-2 text-white disabled:opacity-50"
        disabled={!brief.trim() || !!proposal && (!proposal.draft.title.trim() || proposal.draft.items.some(i => (i.kind === "shot" || i.kind === "concept") && !i.description.trim()))} onClick={() => void run()}>
        {busy ? "Working…" : proposal ? "Save as new board" : "Draft a board"}
      </button>
    </fieldset>
  </details>;
}
