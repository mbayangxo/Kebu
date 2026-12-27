"use client";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

const CutoutStudio = dynamic(() => import("@/app/components/create/cutout-studio").then(module => module.CutoutStudio));
const kinds = ["Original","Frame","Moodboard","Approved","Rejected","Instruction","Decision"];

type Entry = {id:string; notes:string; kind:string; filename:string|null; created_at:string};
export function ReferenceArchive({ boardId }: { boardId:string }) {
  const base = "/api/studio/creative-director/references?board=" + encodeURIComponent(boardId);
  const [source, setSource] = useState<{entry:Entry; url:string} | null>(null);
  useEffect(() => {
    if (!source) return;
    return () => URL.revokeObjectURL(source.url);
  }, [source]);

  async function prepareCutout(entry: Entry) {
    if (busy || !canEdit) return;
    setBusy(true);
    setStatus("Opening the original…");
    try {
      const response = await fetch(base + "&id=" + encodeURIComponent(entry.id), {cache:"no-store"});
      if (!response.ok) throw new Error();
      const blob = await response.blob();
      const signature = new Uint8Array(await blob.slice(0,12).arrayBuffer());
      const type = signature[0] === 255 && signature[1] === 216 && signature[2] === 255 ? "image/jpeg"
        : signature.length >= 8 && [137,80,78,71,13,10,26,10].every((v,i) => signature[i] === v) ? "image/png"
        : String.fromCharCode(...signature.slice(0,4)) === "RIFF" && String.fromCharCode(...signature.slice(8)) === "WEBP" ? "image/webp" : null;
      if (!type) throw new Error();
      setSource({entry, url:URL.createObjectURL(blob.slice(0,blob.size,type))});
      setStatus("");
    } catch { setStatus("Cannot open this image. Check access and the original file."); }
    finally { setBusy(false); }
  }

  const [items,setItems] = useState<Entry[]>([]);
  const [filter,setFilter] = useState("");
  const [canEdit,setCanEdit] = useState(false);
  const [hasMore,setHasMore] = useState(false);
  const [offset,setOffset] = useState(0);
  const [revision,setRevision] = useState(0);
  const [opened,setOpened] = useState(false);
  const [busy,setBusy] = useState(false);
  const [status,setStatus] = useState("");
  useEffect(() => {
    if (!opened) return;
    const controller = new AbortController();
    fetch(base + "&offset=" + offset + (filter ? "&kind=" + filter : ""), { cache:"no-store", signal:controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        const result = await response.json();
        if (controller.signal.aborted) return;
        setCanEdit(result.canEdit === true);
        setHasMore(result.hasMore === true);
        setItems(result.items);
      }).catch(() => {
        if (controller.signal.aborted) return;
        setItems([]);
        setHasMore(false);
        setCanEdit(false);
        setStatus("Could not load the archive. Refresh to try again.");
      });
    return () => controller.abort();
  }, [base, offset, revision, opened, filter]);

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
      if (form) setFilter("");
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
      {canEdit && <form className="grid gap-2" onSubmit={event => { event.preventDefault(); void change(event.currentTarget); }}>
        <select name="kind" aria-label="Record type" className="rounded-lg border p-2">
          {kinds.map(kind =>
            <option key={kind} value={kind.toLowerCase()}>{kind}</option>)}
        </select>
        <input type="file" name="file" aria-label="Reference file up to 20 MB" className="min-w-0 text-sm" />
        <textarea name="notes" aria-label="Reference notes" placeholder="What should we preserve or change?" maxLength={4000} className="rounded-lg border p-2" />
        <button type="submit" className="rounded-lg bg-stone-900 p-2 text-white">{busy ? "Updating…" : "Save reference or note"}</button>
      </form>}
      <label className="grid gap-1 text-sm">Show records
        <select value={filter} className="rounded-lg border p-2" onChange={event => {
          setFilter(event.target.value);
          setItems([]);
          setOffset(0);
          setHasMore(false);
          setStatus("");
        }}>
          <option value="">All records</option>
          {kinds.map(kind => <option key={kind} value={kind.toLowerCase()}>{kind}</option>)}
        </select>
      </label>
      <p role="status">{status}</p>
      {items.map(entry => <article key={entry.id} className="break-words border-t pt-3">
        <strong className="capitalize">{entry.kind}</strong> · {new Date(entry.created_at).toLocaleString()}
        <p className="whitespace-pre-wrap">{entry.notes}</p>
        {entry.filename && <a className="block underline" href={base + "&id=" + entry.id} download>{entry.filename}</a>}
        {canEdit && entry.filename && /\.(png|jpe?g|webp)$/i.test(entry.filename) &&
          <button type="button" className="mr-4 text-sm underline" onClick={() => void prepareCutout(entry)}>Edit cutout</button>}
        {canEdit && <button type="button" className="text-sm text-red-800" onClick={() => {
          if (window.confirm("Permanently delete this record and its attached file?")) void change(undefined,entry.id);
        }}>Delete record</button>}
      </article>)}
      <div className="flex gap-4">
        {offset > 0 && <button type="button" onClick={() => setOffset(offset-50)}>Newer</button>}
        <button type="button" onClick={() => { setStatus(""); setRevision(revision+1); }}>Refresh</button>
        {hasMore && <button type="button" onClick={() => setOffset(offset+50)}>Older</button>}
      </div>
    </fieldset>
    {canEdit && source && <CutoutStudio src={source.url} onClose={() => setSource(null)}
      upload={async file => {
        const data = new FormData();
        data.set("file", file);
        data.set("kind", "frame");
        data.set("notes", "Cutout from " + source.entry.filename + " (" + source.entry.id + ")");
        const response = await fetch(base, { method:"POST", body:data });
        if (!response.ok) return { ok:false, error:"Could not save this cutout. Check board access and file size." };
        const {id} = await response.json();
        return { ok:true, url:base + "&id=" + encodeURIComponent(id) };
      }}
      onSaved={() => {
        setOffset(0);
        setFilter("");
        setRevision(value => value + 1);
        setStatus("Cutout saved as a new frame. Original preserved.");
        setSource(null);
      }} />}

  </details>;
}
