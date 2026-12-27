"use client";

import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { AppShell } from "@/app/components/app-shell";
import { KEBU } from "@/lib/kebu-brand";
import { UGC_CONSENT_STATEMENT } from "@/lib/studio/ugc-submissions";

/**
 * A real customer's own submission form — deliberately a SEPARATE page from the main campaign
 * detail page, which only the campaign's own owner can load (its GET route is owner-scoped).
 * Still requires the submitter's own Kebu account (see lib/studio/ugc-submissions.ts's module
 * doc for the honest "no anonymous upload" scope boundary) but does not require them to own or
 * have any access to the campaign itself — only its id, shared as a link.
 */
export default function UgcSubmitPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params.id;

  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [consentGiven, setConsentGiven] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!file) {
      setError("Choose a photo or video first.");
      return;
    }
    if (!consentGiven) {
      setError("Please confirm you agree to the statement above before submitting.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.set("file", file);
      const uploadRes = await fetch(`/api/studio/campaigns/${id}/ugc-submissions/upload`, {
        method: "POST",
        credentials: "include",
        body: form,
      });
      const uploadData = await uploadRes.json().catch(() => ({}));
      if (uploadRes.status === 401) {
        router.replace(`/login?next=/studio/campaigns/${id}/ugc-submit`);
        return;
      }
      if (!uploadRes.ok) {
        setError(typeof uploadData.error === "string" ? uploadData.error : "Could not upload your file.");
        return;
      }

      const submitRes = await fetch(`/api/studio/campaigns/${id}/ugc-submissions`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          submitterName: name.trim(),
          submitterContact: contact.trim(),
          mediaUrl: uploadData.mediaUrl,
          mediaKind: uploadData.mediaKind,
          consentText: UGC_CONSENT_STATEMENT,
        }),
      });
      const submitData = await submitRes.json().catch(() => ({}));
      if (!submitRes.ok) {
        setError(typeof submitData.error === "string" ? submitData.error : "Could not save your submission.");
        return;
      }
      setDone(true);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <AppShell title="Submission received">
        <main className="max-w-md mx-auto px-5 py-16 text-center">
          <h1 className="text-2xl font-bold mb-2" style={{ fontFamily: "var(--font-fraunces)" }}>
            Thank you!
          </h1>
          <p className="text-sm" style={{ color: KEBU.muted }}>
            Your submission is in for review. The business will let you know if they use it.
          </p>
        </main>
      </AppShell>
    );
  }

  return (
    <AppShell title="Submit your photo or video">
      <main className="max-w-md mx-auto px-5 py-10">
        <h1 className="text-2xl font-bold mb-2" style={{ fontFamily: "var(--font-fraunces)" }}>
          Share your photo or video
        </h1>
        <p className="text-sm mb-6" style={{ color: KEBU.muted }}>
          This business is collecting real customer content for their ads. Submit yours below.
        </p>
        {error ? (
          <p className="mb-3 text-sm" role="alert" style={{ color: KEBU.red }}>
            {error}
          </p>
        ) : null}
        <form onSubmit={(e) => void submit(e)} className="space-y-4">
          <label className="block text-xs font-bold uppercase tracking-wider">
            Your name (optional)
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="block mt-1 w-full rounded-lg border px-3 py-2 text-sm font-normal normal-case"
              style={{ borderColor: KEBU.border }}
            />
          </label>
          <label className="block text-xs font-bold uppercase tracking-wider">
            Contact (optional — email or phone)
            <input
              type="text"
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              className="block mt-1 w-full rounded-lg border px-3 py-2 text-sm font-normal normal-case"
              style={{ borderColor: KEBU.border }}
            />
          </label>
          <label className="block text-xs font-bold uppercase tracking-wider">
            Photo or video
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="block mt-1 w-full text-sm font-normal normal-case"
            />
          </label>
          <label className="flex items-start gap-2 text-xs" style={{ color: KEBU.muted }}>
            <input type="checkbox" checked={consentGiven} onChange={(e) => setConsentGiven(e.target.checked)} className="mt-0.5" />
            <span>{UGC_CONSENT_STATEMENT}</span>
          </label>
          <button
            type="submit"
            disabled={busy}
            className="rounded-full px-5 py-2 text-xs font-bold uppercase tracking-wider text-white"
            style={{ background: KEBU.orange }}
          >
            {busy ? "Submitting…" : "Submit"}
          </button>
        </form>
      </main>
    </AppShell>
  );
}
