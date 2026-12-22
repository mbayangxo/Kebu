"use client";

import { useEffect, useState, type FormEvent } from "react";
import { CONTENT_CHANNELS, CONTENT_LABEL, NEXT_CONTENT_STATE, contentWeek, type ContentCard, type ContentDraft } from "@/lib/studio/content-board";

type Asset = { id: string; title: string };
type DraftForm = ContentDraft & { asset: string };
const labels = { draft: "Send for review", review: "Approve", approved: "Hand off for manual posting", handoff: "Mark as posted manually" } as const;
const dateLabel = (date: string) => new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
function today() {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
}
const emptyDraft = (date: string): DraftForm => ({ title: "", caption: "", channel: "Instagram", date, asset: "", designId: null, videoId: null, handoff: "" });
const field = "min-h-10 w-full rounded-lg border border-black/20 bg-white px-3 py-2 text-sm";

export function StudioContentBoard({ designs, videos }: { designs: Asset[]; videos: Asset[] }) {
  const [week, setWeek] = useState(() => contentWeek(today())[0]);
  const [draft, setDraft] = useState<DraftForm>(() => emptyDraft(today()));
  const [editing, setEditing] = useState<string | null>(null);
  const [cards, setCards] = useState<ContentCard[]>([]);
  const [ready, setReady] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const days = contentWeek(week);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(`/api/studio/content-board?week=${week}`, { signal: controller.signal, cache: "no-store" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load this week.");
        if (controller.signal.aborted) return;
        setCards(data.items); setReady(week);
        if (data.truncated) setNotice("This week shows the first 200 cards.");
      } catch (cause) {
        if (controller.signal.aborted) return;
        setError(cause instanceof Error ? cause.message : "Could not load this week.");
      }
    })();
    return () => controller.abort();
  }, [week]);

  function switchWeek(offset: number) {
    const next = contentWeek(week, offset)[0];
    setError(""); setNotice(""); setWeek(next); setReady(null);
    if (!editing) setDraft((current) => ({ ...current, date: next }));
  }

  async function write(body: object, method: "POST" | "PATCH") {
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/studio/content-board", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save this card.");
      const item = data.item as ContentCard;
      const itemWeek = contentWeek(item.date)[0];
      if (itemWeek !== week) { setReady(null); setWeek(itemWeek); }
      else setCards((previous) => [...previous.filter(({ id }) => id !== item.id), item]);
      setNotice(item.status === "posted" ? "Recorded as posted manually." : "Card saved.");
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save this card.");
      return false;
    } finally { setBusy(false); }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { asset, ...form } = draft;
    const values = { ...form, designId: asset.startsWith("design:") ? asset.slice(7) : null, videoId: asset.startsWith("video:") ? asset.slice(6) : null };
    if (await write(editing ? { action: "edit", id: editing, draft: values } : values, editing ? "PATCH" : "POST")) {
      setEditing(null); setDraft(emptyDraft(values.date));
    }
  }

  return <section className="space-y-5" aria-labelledby="studio-weekly-board">
    <div className="space-y-1">
      <h2 id="studio-weekly-board" className="text-lg font-bold">Weekly content board</h2>
      <p className="text-sm text-black/65">Plan captions, artwork and videos, approve drafts, and hand them off for manual posting. This board never posts for you.</p>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className="rounded-lg border px-3 py-2" disabled={busy} onClick={() => switchWeek(-1)}>Previous week</button>
      <p aria-live="polite" className="text-sm font-semibold">{dateLabel(days[0])} – {dateLabel(days[6])}</p>
      <button type="button" className="rounded-lg border px-3 py-2" disabled={busy} onClick={() => switchWeek(1)}>Next week</button>
    </div>
    {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-900">{error}</p>}
    {notice && <p role="status" className="text-sm text-green-800">{notice}</p>}
    <form onSubmit={save} className="grid gap-3 rounded-xl border bg-white p-4 sm:grid-cols-2">
      <h3 className="font-bold sm:col-span-2">{editing ? "Edit draft" : "New draft"}</h3>
      <label className="text-sm">Title<input className={field} required maxLength={120} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label>
      <label className="text-sm">Planned date<input className={field} required type="date" value={draft.date} onChange={(e) => setDraft({ ...draft, date: e.target.value })} /></label>
      <label className="text-sm">Channel<select className={field} value={draft.channel} onChange={(e) => setDraft({ ...draft, channel: e.target.value as ContentDraft["channel"] })}>{CONTENT_CHANNELS.map((channel) => <option key={channel}>{channel}</option>)}</select></label>
      <label className="text-sm">Artwork or video<select className={field} value={draft.asset} onChange={(e) => setDraft({ ...draft, asset: e.target.value })}>
        <option value="">No asset yet</option>{designs.map((asset) => <option key={`d-${asset.id}`} value={`design:${asset.id}`}>Artwork: {asset.title}</option>)}{videos.map((asset) => <option key={`v-${asset.id}`} value={`video:${asset.id}`}>Video: {asset.title}</option>)}
      </select></label>
      <label className="text-sm sm:col-span-2">Caption<textarea className={field} maxLength={2200} value={draft.caption} onChange={(e) => setDraft({ ...draft, caption: e.target.value })} /></label>
      <label className="text-sm sm:col-span-2">Handoff notes<textarea className={field} maxLength={500} value={draft.handoff} onChange={(e) => setDraft({ ...draft, handoff: e.target.value })} placeholder="Who should post it, and what should they check?" /></label>
      <div className="flex gap-2"><button disabled={busy || !draft.title.trim() || ready !== week} className="rounded-lg bg-black px-4 py-2 text-sm text-white disabled:opacity-50">Save draft</button>
        {editing && <button type="button" disabled={busy} className="px-3 text-sm underline" onClick={() => { setEditing(null); setDraft(emptyDraft(week)); }}>Cancel edit</button>}</div>
    </form>
    {ready !== week ? (!error && <p role="status">Loading week…</p>) : <div className="space-y-2">
      {days.map((day) => <section key={day} className="rounded-xl border bg-white p-3"><h3 className="text-sm font-semibold">{dateLabel(day)}</h3>
        {!cards.some((card) => card.date === day) && <p className="text-xs text-black/55">Nothing planned</p>}
        {cards.filter((card) => card.date === day).map((card) => <article key={card.id} className="mt-2 border-t pt-2">
          <h4 className="break-words font-semibold">{card.title}</h4><p className="text-xs text-black/65">{card.channel} · {CONTENT_LABEL[card.status]}</p>
          {(card.designId || card.videoId) && <p className="text-xs text-black/65">{card.designId ? "Artwork" : "Video"}: {(card.designId ? designs : videos).find(({ id }) => id === (card.designId || card.videoId))?.title ?? "Linked asset"}</p>}
          {card.caption && <p className="whitespace-pre-wrap break-words text-sm">{card.caption}</p>}
          {card.handoff && <p className="whitespace-pre-wrap break-words text-sm">Handoff: {card.handoff}</p>}
          <div className="flex flex-wrap gap-2 pt-1 text-xs">
            {card.status === "draft" && <button type="button" className="min-h-10 underline" disabled={busy} onClick={() => { setEditing(card.id); setDraft({ ...emptyDraft(card.date), title: card.title, caption: card.caption, channel: card.channel, handoff: card.handoff, asset: card.designId ? `design:${card.designId}` : card.videoId ? `video:${card.videoId}` : "" }); }}>Edit draft</button>}
            {card.status === "review" && <button type="button" className="min-h-10 underline" disabled={busy} onClick={() => void write({ action: "return-to-draft", id: card.id }, "PATCH")}>Return to draft</button>}
            {card.status !== "posted" && NEXT_CONTENT_STATE[card.status] && <button type="button" className="min-h-10 underline" disabled={busy} onClick={() => void write({ action: "advance", id: card.id, expected: card.status }, "PATCH")}>{labels[card.status]}</button>}
          </div>
        </article>)}
      </section>)}
    </div>}
  </section>;
}
