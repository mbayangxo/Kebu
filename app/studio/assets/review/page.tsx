"use client";
import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { useLoad, request, Notice, field, mainButton, altButton } from "@/app/components/marketplace/shared";

type PendingAsset = {
  id: string;
  slug: string;
  kind: string;
  name: string;
  description: string | null;
  fileUrl: string;
  previewUrl: string | null;
  licenseNote: string;
  createdAt: string;
};

/**
 * Quality-review queue for model/environment/template marketplace listings
 * (lib/studio/creative-assets-marketplace.ts's REVIEWED_CREATIVE_ASSET_KINDS). The
 * underlying RPC (public.review_creative_asset, supabase/rollouts/creative-assets-marketplace-review.sql)
 * is the real authorization boundary — a signed-in account without an active
 * platform_staff_roles row just sees an empty queue here, same as the API does, rather
 * than this page trying to duplicate that check.
 */
export default function CreativeAssetReview() {
  const loaded = useLoad<{ items: PendingAsset[] }>("/api/studio/creative-assets/review");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const lock = useRef(false);

  function decide(event: FormEvent<HTMLFormElement>, asset: PendingAsset) {
    event.preventDefault();
    if (lock.current) return;
    const data = new FormData(event.currentTarget);
    const action = data.get("action");
    const reason = String(data.get("reason") ?? "").trim();
    if (action === "reject" && reason.length < 3) {
      setMessage("A rejection reason is required.");
      return;
    }
    lock.current = true;
    setBusy(true);
    setMessage("");
    void request(`/api/studio/creative-assets/review/${asset.id}`, { action, reason: reason || undefined })
      .then(() => request<{ items: PendingAsset[] }>("/api/studio/creative-assets/review"))
      .then((next) => {
        loaded.setValue(next);
        setMessage(action === "approve" ? "Approved — it's now published." : "Rejected, with your reason sent back to the developer.");
      })
      .catch((e: Error) => setMessage(e.message))
      .finally(() => {
        lock.current = false;
        setBusy(false);
      });
  }

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-8">
      <Link href="/studio/assets/marketplace" className="text-sm underline">← Creative Assets Marketplace</Link>
      <h1 className="text-4xl" style={{ fontFamily: "var(--font-fraunces)" }}>Creative asset review</h1>
      <p className="text-sm">
        3D models, environments and templates wait here before they go live — the kinds most likely to be broken or
        misleading, not every listing. Check the file and license before approving; approving publishes it immediately.
      </p>
      <Notice message={message || loaded.error} />
      {loaded.loading ? (
        <p role="status">Loading review queue…</p>
      ) : loaded.value?.items.length ? (
        loaded.value.items.map((asset) => (
          <article className="space-y-4 rounded-[20px] border bg-white p-5" key={asset.id}>
            <p className="text-xs uppercase">{asset.kind} · submitted {new Date(asset.createdAt).toLocaleString()}</p>
            <h2 className="text-2xl font-bold">{asset.name}</h2>
            {asset.description ? <p className="whitespace-pre-wrap text-sm">{asset.description}</p> : null}
            <div className="grid gap-2 text-sm">
              <p className="break-all"><strong>File: </strong><a href={asset.fileUrl} rel="noopener noreferrer" target="_blank" className="underline">{asset.fileUrl}</a></p>
              {asset.previewUrl ? (
                <p className="break-all"><strong>Preview: </strong><a href={asset.previewUrl} rel="noopener noreferrer" target="_blank" className="underline">{asset.previewUrl}</a></p>
              ) : null}
              <p><strong>License: </strong>{asset.licenseNote}</p>
            </div>
            <form onSubmit={(event) => decide(event, asset)} className="grid max-w-xl gap-3">
              <label className="grid gap-1 text-sm">
                Decision
                <select name="action" className={field}>
                  <option value="approve">Approve and publish</option>
                  <option value="reject">Reject (returns to draft for the developer)</option>
                </select>
              </label>
              <label className="grid gap-1 text-sm">
                Reason (required to reject; shown to the developer)
                <textarea name="reason" className={field} maxLength={500} />
              </label>
              <button disabled={busy} aria-label={`Save decision for ${asset.name}`} className={`${mainButton} w-fit`}>
                Save decision
              </button>
            </form>
          </article>
        ))
      ) : (
        !loaded.error && <p>Nothing is awaiting review right now.</p>
      )}
      <button className={altButton} onClick={() => location.reload()}>Refresh queue</button>
    </main>
  );
}
