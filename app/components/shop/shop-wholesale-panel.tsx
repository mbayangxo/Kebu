"use client";

import { useEffect, useState } from "react";

type OwnerCatalog = {
  priceList: string;
  subdomain: string | null;
  members: { user_id: string; email: string }[];
  invites: { email: string; expires_at: string }[];
};

export function ShopWholesalePanel({ projectId }: { projectId: string }) {
  const endpoint = `/api/projects/${projectId}/wholesale`;
  const [data, setData] = useState<OwnerCatalog | null>(null);
  const [list, setList] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const abort = new AbortController();
    fetch(endpoint, { signal: abort.signal, cache: "no-store" }).then(async res => {
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      setData(body);
      setList(body.priceList);
    }).catch(error => { if (!abort.signal.aborted) setNote(error.message || "Could not load wholesale settings."); });
    return () => abort.abort();
  }, [endpoint]);

  async function act(action: object, success: string) {
    setBusy(true);
    setNote("");
    if ("type" in action && action.type === "invite") setCode("");
    try {
      const res = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(action) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      if (body.code) { setCode(body.code); setEmail(""); }
      setNote(success);
      const refresh = await fetch(endpoint, { cache: "no-store" });
      if (refresh.ok) setData(await refresh.json());
      else setNote(`${success} Reload this page to refresh the list.`);
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Could not save the change.");
    } finally { setBusy(false); }
  }

  return <section className="space-y-5 rounded-2xl border bg-white p-5 text-[#16142b]">
    <div>
      <h2 className="text-xl font-semibold">Wholesale access</h2>
      <p className="mt-1 text-sm">Share a private price list with approved buyers. Regular shoppers still see retail prices.</p>
      {data?.subdomain && <a className="text-sm underline" href={`/sites/${data.subdomain}/wholesale`} target="_blank" rel="noreferrer">Open wholesale entrance</a>}
    </div>
    {data && <>
      <form className="space-y-2" onSubmit={e => { e.preventDefault(); void act({ type: "catalog", priceList: list }, "Price list saved."); }}>
        <label className="block text-sm font-medium" htmlFor="wholesale-list">Private price list</label>
        <textarea required id="wholesale-list" maxLength={12000} rows={5} className="w-full rounded-lg border p-2" value={list} onChange={e => setList(e.target.value)} placeholder="Example: Vanilla, case of 12 · $48 · Minimum 2 cases" />
        <p className="text-xs">Include currency and minimum quantities. This list does not set checkout prices.</p>
        <button disabled={busy} className="rounded-lg bg-[#16142b] px-3 py-2 text-sm text-white">Save price list</button>
      </form>
      <form className="space-y-2" onSubmit={e => { e.preventDefault(); void act({ type: "invite", email }, "Invitation created. Share the code with this buyer."); }}>
        <label className="block text-sm font-medium" htmlFor="wholesale-email">Buyer email</label>
        <input id="wholesale-email" type="email" required value={email} onChange={e => setEmail(e.target.value)} className="rounded-lg border p-2" />
        <button disabled={busy || !data.priceList} className="ml-2 rounded-lg border px-3 py-2 text-sm">Create one-time invitation</button>
      </form>
      {code && <div className="rounded-lg bg-[#faf8f5] p-3 text-sm"><p>Copy this code now. It expires in seven days and works once.</p><code className="select-all break-all">{code}</code></div>}
      <h3 className="font-medium">Pending invitations</h3>
      {data.invites.length ? <ul className="space-y-2">{data.invites.map(invite => <li className="flex flex-wrap items-center gap-3 text-sm" key={invite.email}>
        {invite.email} <span>{new Date(invite.expires_at).toLocaleDateString()}</span>
        <button disabled={busy} className="underline" onClick={() => void act({ type: "cancel", email: invite.email }, "Invitation canceled.")}>Cancel invitation</button>
      </li>)}</ul> : <p className="text-sm">No pending invitations.</p>}
      <h3 className="font-medium">Approved buyers</h3>
      {data.members.length ? <ul className="space-y-2">{data.members.map(member => <li className="flex flex-wrap items-center gap-3 text-sm" key={member.user_id}>
        {member.email}
        <button disabled={busy} className="underline" onClick={() => void act({ type: "revoke", userId: member.user_id }, "Access revoked.")}>Revoke access</button>
      </li>)}</ul> : <p className="text-sm">No approved buyers yet.</p>}
    </>}
    <p role="status" className="text-sm">{note || (!data ? "Loading wholesale settings…" : "")}</p>
  </section>;
}
