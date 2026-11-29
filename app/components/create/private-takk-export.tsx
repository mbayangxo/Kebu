"use client";

import { useState } from "react";

type Review = { baseRevision: number; draftSha256: string; resourcesSha256: string };
type Job = { jobId: string; state: "queued" | "running" | "succeeded" | "failed"; envelope?: object };

export function PrivateTakkExport({
  projectId, saveDraftNow,
}: {
  projectId: string;
  saveDraftNow: () => Promise<boolean>;
}) {
  const [review, setReview] = useState<(Review & { requestId: string }) | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function call<T>(body: object): Promise<T> {
    const response = await fetch("/api/takk/private-builder-export", {
      method: "POST",
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ projectId, ...body }),
      signal: AbortSignal.timeout(12000),
    });
    if (response.status === 409) {
      setReview(null);
      throw new Error("The saved draft changed. Review it again before exporting.");
    }
    if (!response.ok) throw new Error("Private export is unavailable. Check your QA session and try again.");
    return response.json() as Promise<T>;
  }

  async function act(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Export could not be confirmed.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmDraft() {
    if (!await saveDraftNow()) throw new Error("Finish saving your changes before exporting.");
  }

  async function collect(jobId: string) {
    const deadline = Date.now() + 90000;
    while (Date.now() < deadline) {
      const result = await call<Job>({ action: "status", jobId });
      setJob(result);
      if (result.state === "failed" || result.state === "succeeded") return;
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }

  function download(envelope: object) {
    const href = URL.createObjectURL(new Blob([JSON.stringify(envelope)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = href;
    link.download = "kebu-signed-export.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  }

  const queued = job?.state === "queued" || job?.state === "running";
  return (
    <section aria-label="Private TAKK export" className="flex flex-wrap items-center justify-end gap-2 border-b bg-white px-4 py-2 text-xs">
      {!review && !queued && !busy && (
        <button className="rounded-md border px-3 py-1.5 font-semibold" type="button" onClick={() => void act(async () => {
          await confirmDraft();
          const draft = await call<Review>({ action: "inspect" });
          setJob(null);
          setReview({ ...draft, requestId: crypto.randomUUID() });
        })}>Review draft for TAKK export</button>
      )}
      {review && !job && (
        <>
          <span>Export the saved draft as revision {review.baseRevision + 1}.</span>
          <button className="rounded-md bg-neutral-900 px-3 py-1.5 font-semibold text-white disabled:opacity-50"
            type="button" disabled={busy} onClick={() => void act(async () => {
              await confirmDraft();
              const result = await call<Job>({
                action: "queue", requestId: review.requestId, expectedRevision: review.baseRevision,
                approvedDraftSha256: review.draftSha256, approvedResourcesSha256: review.resourcesSha256,
              });
              setReview(null);
              setJob(result);
              await collect(result.jobId);
            })}>Approve and export</button>
          <button type="button" className="px-2 py-1.5" disabled={busy} onClick={() => setReview(null)}>Cancel</button>
        </>
      )}
      <span role="status">
        {busy && !job ? "Checking saved draft…" :
          queued ? (job.state === "queued" ? "Export queued" : "Preparing signed export") :
          job?.state === "failed" ? "Export failed. Review the draft and retry." :
          job?.state === "succeeded" ? "Signed export ready" : ""}
      </span>
      {queued && !busy && <button className="underline" type="button" onClick={() => void act(() => collect(job.jobId))}>Check status</button>}
      {job?.state === "succeeded" && job.envelope && (
        <button className="rounded-md border px-3 py-1.5 font-semibold" type="button" onClick={() => download(job.envelope!)}>Download signed export</button>
      )}
      {error && <span role="alert" className="text-red-800">{error}</span>}
    </section>
  );
}
