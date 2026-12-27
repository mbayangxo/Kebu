"use client";
import { useEffect, useState } from "react";

type Entry = {id:string; notes:string; kind:string; filename:string|null; created_at:string};
export function ReferenceArchive({ boardId }: { boardId:string }) {
  const base = "/api/studio/creative-director/references?board=" + encodeURIComponent(boardId);
  const [items,setItems] = useState<Entry[]>([]);
  const [offset,setOffset] = useState(0);
  const [revision,setRevision] = useState(0);
  const [opened,setOpened] = useState(false);
  const [busy,setBusy] = useState(false);
  const [status,setStatus] = useState("");
  useEffect(() => {
    if (!opened) return;
    const controller = new AbortController();
    fetch(base + "&offset=" + offset, { cache:"no-store", signal:controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        const result = await response.json();
        if (!controller.signal.aborted) setItems(result.items);
      }).catch(() => {
        if (!controller.signal.aborted) setStatus("Could not load the archive. Refresh to try again.");
      });
    return () => controller.abort();
  }, [base, offset, revision, opened]);

  async function change(form?:HTMLFormElement, id?:string) {
    if (busy) return;
    setBusy(true);
    setStatus("");
    try {
      const data = form ? new FormData(form) : undefined;
      const file = data?.get("file");
      if (file instanceof File && !file.name) data?.delete("file");
      const response = await fetch(id ? base + "&id=" + encodeURIComponent(id) : base,
        { method: id ? "DELETE" : "POST", body:data });
      if (!response.ok) throw new Error((await response.json()).error || "Archive update failed.");
      form?.reset();
      setOffset(0);
      setRevision(value => value + 1);
      setStatus(id ? "Reference deleted." : "Saved to this board.");
    } catch (error) { setStatus(error instanceof Error ? error.message : "Archive update failed."); }
    finally { setBusy(false); }
  }

  return <details onToggle={e => setOpened(e.currentTarget.open)} className="rounded-xl border border-stone-300 bg-white p-4">
    <summary className="cursor-pointer font-semibold">Reference archive</summary>
    <p className="my-2 text-sm">Board members can download originals. Each save creates a separate record that stays here until deleted.</p>
    <fieldset disabled={busy} className="space-y-3">
      <form className="grid gap-2" onSubmit={event => { event.preventDefault(); void change(event.currentTarget); }}>
        <select name="kind" aria-label="Record type" className="rounded-lg border p-2">
          {["Original","Frame","Moodboard","Approved","Rejected","Instruction","Decision"].map(kind =>
            <option key={kind} value={kind.toLowerCase()}>{kind}</option>)}
        </select>
        <input type="file" name="file" aria-label="Reference file up to 20 MB" className="min-w-0 text-sm" />
        <textarea name="notes" aria-label="Reference notes" placeholder="What should we preserve or change?" maxLength={4000} className="rounded-lg border p-2" />
        <button type="submit" className="rounded-lg bg-stone-900 p-2 text-white">{busy ? "Updating…" : "Save reference or note"}</button>
      </form>
      <p role="status">{status}</p>
      {items.map(entry => <article key={entry.id} className="break-words border-t pt-3">
        <strong className="capitalize">{entry.kind}</strong> · {new Date(entry.created_at).toLocaleString()}
        <p className="whitespace-pre-wrap">{entry.notes}</p>
        {entry.filename && <a className="block underline" href={base + "&id=" + entry.id} download>{entry.filename}</a>}
        <button type="button" className="text-sm text-red-800" onClick={() => {
          if (window.confirm("Permanently delete this record and its attached file?")) void change(undefined,entry.id);
        }}>Delete record</button>
      </article>)}
      <div className="flex gap-4">
        {offset > 0 && <button type="button" onClick={() => setOffset(offset-50)}>Newer</button>}
        <button type="button" onClick={() => { setStatus(""); setRevision(revision+1); }}>Refresh</button>
        {items.length === 50 && <button type="button" onClick={() => setOffset(offset+50)}>Older</button>}
      </div>
    </fieldset>
  </details>;
}
