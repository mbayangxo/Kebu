"use client";

import { useCallback, useEffect, useState } from "react";

export function WholesaleEntrance({ subdomain }: { subdomain: string }) {
  const endpoint = `/api/public/sites/${encodeURIComponent(subdomain)}/wholesale`;
  const [mode, setMode] = useState<"loading" | "sign-in" | "invite" | "approved" | "unavailable">("loading");
  const [list, setList] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try {
      const res = await fetch(endpoint, { cache: "no-store" });
      if (res.status === 401) { setList(""); setMode("sign-in"); return; }
      if (!res.ok) throw new Error();
      const body = await res.json();
      setList(typeof body.priceList === "string" ? body.priceList : "");
      setMode(typeof body.priceList === "string" ? "approved" : "invite");
    } catch { setList(""); setMode("unavailable"); }
  }, [endpoint]);
  useEffect(() => { void load(); }, [load]);
  async function redeem() {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      setCode("");
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : "Could not check your invitation."); }
    finally { setBusy(false); }
  }
  return <main className="mx-auto min-h-dvh max-w-2xl space-y-4 px-5 py-12 text-[#16142b]">
    <h1 className="text-3xl font-semibold">Wholesale access</h1>
    {mode === "loading" && <p role="status">Checking access…</p>}
    {mode === "sign-in" && <p><a className="underline" href={`/sites/${subdomain}/account?wholesale=1`}>Sign in or create an account</a> with the email on your invitation, then return here.</p>}
    {mode === "invite" && <form className="space-y-3" onSubmit={e => { e.preventDefault(); void redeem(); }}>
      <p>Enter the one-time invitation code the store owner shared with you.</p>
      <label className="block">Invitation code<input required autoComplete="off" value={code} maxLength={24} onChange={e => setCode(e.target.value)} className="ml-2 rounded-lg border p-2" /></label>
      <button disabled={busy} className="rounded-lg bg-[#16142b] px-4 py-2 text-white">Unlock wholesale pricing</button>
    </form>}
    {mode === "approved" && <section className="whitespace-pre-wrap rounded-xl border bg-[#faf8f5] p-5" aria-label="Your wholesale price list">{list}</section>}
    {mode === "unavailable" && <p>Wholesale pricing is unavailable right now. <button className="underline" onClick={() => void load()}>Try again</button></p>}
    {error && <p role="alert">{error}</p>}
  </main>;
}
