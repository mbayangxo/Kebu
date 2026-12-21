"use client";

import { useEffect, useRef, useState } from "react";

type MediaKind = "image" | "video" | "model";
type JobState = "submitting" | "uncertain" | "queued" | "running" | "succeeded" | "failed";
type Job = { id: string; kind: MediaKind; state: JobState; result_url: string | null };
const endpoint = "/api/studio/media-generation";
const labels = { image: "Image", video: "Video", model: "3D model" };
const status = {
  submitting: "Sending",
  uncertain: "Submission unconfirmed",
  queued: "Queued",
  running: "Generating",
  succeeded: "Ready",
  failed: "Failed",
};

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, options);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "The generation service is unavailable.");
  return result;
}

function dataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read the image."));
    reader.readAsDataURL(file);
  });
}

export function AiMediaPanel({ enabled }: { enabled: boolean }) {
  const [kind, setKind] = useState<MediaKind>("video");
  const [prompt, setPrompt] = useState("");
  const [source, setSource] = useState<File>();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const key = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void request<{ jobs: Job[] }>(endpoint, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setJobs(result.jobs); })
      .catch(() => { if (!controller.signal.aborted) setMessage("Could not load AI media history."); });
    return () => controller.abort();
  }, [enabled]);

  async function submit() {
    if (kind === "model" && (!source || source.size > 2_500_000)) {
      setMessage("Choose a PNG or JPEG smaller than 2.5 MB.");
      return;
    }
    if (kind !== "model" && !prompt.trim()) {
      setMessage("Add a prompt to generate media.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      key.current ??= crypto.randomUUID();
      await request<{ id: string }>(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: key.current, kind, prompt: kind === "model" ? "" : prompt, image: kind === "model" && source ? await dataUrl(source) : undefined }),
      });
      const result = await request<{ jobs: Job[] }>(endpoint);
      setJobs(result.jobs);
      key.current = null;
      setMessage("Request saved. Check the job for updates.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not submit the request.");
    } finally {
      setBusy(false);
    }
  }

  async function refresh(id: string) {
    setBusy(true);
    setMessage("");
    try {
      const { job } = await request<{ job: Job }>(endpoint + "?job=" + encodeURIComponent(id));
      setJobs((items) => items.map((item) => item.id === id ? job : item));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not refresh the result.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="ai-media" className="mx-auto w-full max-w-5xl space-y-4 rounded-2xl border p-5" aria-label="AI media">
      <h2 className="text-xl font-bold">Generate with AI</h2>
      {!enabled ? <p>AI media generation needs to be activated for your account.</p> : <>
        <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          <fieldset disabled={busy} className="space-y-3">
            <label className="block">
              Output
              <select className="ms-3 rounded border bg-transparent p-2" value={kind}
                onChange={(event) => { key.current = null; setKind(event.target.value as MediaKind); }}>
                {Object.entries(labels).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select>
            </label>
            {kind === "model" ? <label className="block">
              Source image
              <input className="block max-w-full" type="file" accept="image/png,image/jpeg" required
                onChange={(event) => { key.current = null; setSource(event.target.files?.[0]); }} />
            </label> : <label className="block">
              Describe what to generate
              <textarea className="mt-1 block w-full rounded border bg-transparent p-2" value={prompt} rows={3} required
                maxLength={1800} onChange={(event) => { key.current = null; setPrompt(event.target.value); }} />
            </label>}
            <p className="text-sm">Generation uses provider credits. Prompts and source images are sent to fal.</p>
            <button className="rounded bg-orange-700 px-4 py-2 font-semibold text-white" type="submit">Generate {labels[kind].toLowerCase()}</button>
          </fieldset>
        </form>
        {jobs.length > 0 && <ul className="space-y-2">
          {jobs.map((job) => (
            <li key={job.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded border p-3">
              <span>{labels[job.kind]} · {status[job.state]}</span>
              {["submitting", "queued", "running"].includes(job.state) && (
                <button type="button" className="underline" disabled={busy} onClick={() => void refresh(job.id)}>Check status</button>
              )}
              {job.result_url && (
                <>
                  <a className="underline" href={job.result_url} target="_blank" rel="noopener noreferrer">Open generated file</a>
                  <button className="underline" type="button" onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(job.result_url!);
                      setMessage("Link copied. Paste it in the matching Builder or Studio media field.");
                    } catch { setMessage("Could not copy. Open the generated file to get its link."); }
                  }}>Copy asset link</button>
                </>
              )}
            </li>
          ))}
        </ul>}
        <p role="status">{message}</p>
      </>}
    </section>
  );
}
