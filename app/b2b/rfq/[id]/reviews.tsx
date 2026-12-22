"use client";

import { useState } from "react";

const titles = { sample: "Physical sample", artwork: "Artwork proof", handoff: "Production handoff" };
const verbs = {
  request: "Request review", submit: "Submit reference", revise: "Request changes",
  approve: "Approve", release: "Release for production",
};
const states = {
  request: "Requested", submit: "Submitted", revise: "Changes requested",
  approve: "Approved", release: "Released",
};
type Item = keyof typeof titles;
type Action = keyof typeof verbs;
export type Review = {
  revision: number; item: Item; action: Action; recorded_at: string; note: string;
};

type Props = {
  threadId: string; history: Review[] | null; buyer: boolean; supplier: boolean;
  reload: () => Promise<void>;
};

export function Reviews({ threadId, history, buyer, supplier, reload }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [edit, setEdit] = useState<{ item: Item; action: Action } | null>(null);
  const [note, setNote] = useState("");
  const revision = history?.[0]?.revision ?? 0;
  const items = ["sample", "artwork"] as const;
  const last = (item: Item) => history?.find((event) => event.item === item);
  const released = !!last("handoff");
  const ready = revision > 0 && items.every((item) => !last(item) || last(item)?.action === "approve");
  const button = "rounded-lg bg-stone-900 px-4 py-3 text-sm font-semibold text-white disabled:opacity-50";

  async function run(save: boolean) {
    setBusy(true);
    setError("");
    try {
      if (save) {
        const response = await fetch(`/api/b2b/rfq/${threadId}/reviews`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...edit, revision, note }),
        });
        const result = await response.json();
        if (!response.ok || result.revision !== revision + 1)
          throw new Error(result.error || "Refresh the history to confirm the result.");
      }
      setEdit(null);
      setNote("");
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Refresh the history before retrying.");
    } finally {
      setBusy(false);
    }
  }

  function control(item: Item, action: Action) {
    return <button type="button" className={button} disabled={busy || !!edit} onClick={() => {
      setEdit({ item, action }); setError(""); setNote("");
    }}>{verbs[action]}</button>;
  }

  return (
    <section aria-label="Production reviews" className="my-5 space-y-4 rounded-2xl border border-stone-200 bg-white p-4 text-stone-950 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold">Production reviews</h2>
        <button type="button" className="min-h-11 underline" disabled={busy || !!edit} onClick={() => void run(false)}>Refresh history</button>
      </div>
      {busy && <p role="status">Updating history…</p>}
      {error && <p role="alert" className="text-red-800">{error}</p>}
      {!history ? <p role="alert">Review history unavailable.</p> : released ? (
        <p className="rounded-lg bg-green-50 p-3 text-green-950">Released for production. Review history is locked.</p>
      ) : (
        <>
          <p className="text-sm">The buyer opens each required review here after agreeing terms. Check the offer for sample and artwork requirements. Record references to materials shared separately.</p>
          {items.map((item) => {
            const entry = last(item);
            return (
              <article key={item} className="space-y-2 border-t border-stone-200 pt-3">
                <h3 className="font-semibold">{titles[item]} · {entry ? states[entry.action] : "No request"}</h3>
                {entry && <p className="wrap-anywhere whitespace-pre-wrap text-sm">{entry.note}</p>}
                <div className="flex flex-wrap gap-2">
                  {buyer && (!entry || entry.action === "approve") && control(item, "request")}
                  {supplier && (entry?.action === "request" || entry?.action === "revise") && control(item, "submit")}
                  {buyer && entry?.action === "submit" && <>{control(item, "approve")}{control(item, "revise")}</>}
                </div>
              </article>
            );
          })}
          {ready && buyer && control("handoff", "release")}
        </>
      )}
      {edit && (
        <form className="space-y-3 rounded-xl bg-orange-50 p-3" onSubmit={(event) => { event.preventDefault(); void run(true); }}>
          <label className="block font-semibold">{titles[edit.item]} · {verbs[edit.action]}
            <textarea required minLength={5} maxLength={500} value={note} onChange={(event) => setNote(event.target.value)}
              className="mt-2 block min-h-24 w-full rounded-lg border bg-white p-3 text-base font-normal"
              placeholder={edit.action === "submit" ? "Sample code or proof version and delivery details" : "Record requirements or explain your decision"} />
          </label>
          {edit.action === "release" && <p>Confirm all required reviews are complete. This locks the history and records permission only. No factory order or payment will be created.</p>}
          <button disabled={busy || note.trim().length < 5} className={button}>Confirm</button>
          <button type="button" className="ml-4 underline" disabled={busy} onClick={() => { setEdit(null); setError(""); }}>Cancel</button>
        </form>
      )}
      {!!history?.length && <details>
        <summary className="cursor-pointer font-semibold">History · {revision} {revision === 1 ? "entry" : "entries"}</summary>
        <ol>{history.map((event) => <li key={event.revision} className="wrap-anywhere border-t py-3 text-sm">
          <strong>{titles[event.item]} · {states[event.action]}</strong>
          <p>{event.action === "submit" ? "Supplier" : "Buyer"} · {new Date(event.recorded_at).toLocaleString()}</p>
          <p>{event.note}</p>
        </li>)}</ol>
        {history.length < revision && <p>Showing recent history and the latest decision for each item.</p>}
      </details>}
    </section>
  );
}
