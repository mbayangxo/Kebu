"use client";
import { useEffect, useRef, useState } from "react";
import { RegistrationForm } from "./registration-form";
import type { RegistrationField, RegistrationValues } from "@/lib/create/space-registration";

/**
 * A real, generic "register → real persisted pass" gate for any
 * business's own 3D or 2D screen (ledger D26/D27 follow-up). Proven
 * reused across two independent real sites, not just claimed generic:
 * K-Direction's cabin (a boarding pass, `boarding-registration.tsx`) and
 * NDAOAN House's screening room (a screening ticket,
 * `screening-reservation.tsx`) both configure this same component with
 * their own event scope, fields, storage key and copy — none of the
 * registration/persistence mechanism underneath (this component, the
 * shared `/api/create/registrations` route, cross-session identity
 * dedup, the private receipt) is business-specific.
 */
export function RegistrationGate({
  event,
  fields,
  storageKey,
  submitLabel = "Submit",
  busyLabel = "Checking…",
  reopenLabel = "Reopen",
  onPass,
}: {
  event: string;
  fields: RegistrationField[];
  storageKey: string;
  submitLabel?: string;
  busyLabel?: string;
  reopenLabel?: string;
  onPass: (values: RegistrationValues, verification: string) => void;
}) {
  const [previous, setPrevious] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const pending = useRef<{ key: string; receipt: string } | null>(null);

  useEffect(() => {
    try {
      setPrevious(sessionStorage.getItem(storageKey) ?? "");
    } catch {
      /* Private session */
    }
    return () => request.current?.abort();
  }, [storageKey]);

  async function submit(values?: RegistrationValues) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      if (values) {
        const key = JSON.stringify(values);
        if (pending.current?.key !== key) pending.current = { key, receipt: crypto.randomUUID() };
      }
      const receipt = values ? pending.current!.receipt : previous;
      const res = await fetch("/api/create/registrations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event, receipt, answers: values }),
        signal: controller.signal,
      });
      const body = await res.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (!res.ok || !body || typeof body !== "object") {
        setError(typeof (body as { error?: unknown })?.error === "string" ? (body as { error: string }).error : "Please try again.");
        return;
      }
      try {
        sessionStorage.setItem(storageKey, receipt);
      } catch {
        /* Download remains available */
      }
      onPass(body as RegistrationValues, res.headers.get("X-Kebu-Verification") ?? "");
    } catch {
      if (!controller.signal.aborted) setError("Could not confirm. Please try again.");
    } finally {
      request.current = null;
      setBusy(false);
    }
  }

  return (
    <>
      <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <RegistrationForm fields={fields} submitLabel={busy ? busyLabel : submitLabel} onSubmit={submit} />
        {previous && (
          <button className="pass-action" type="button" onClick={() => submit()}>
            {reopenLabel}
          </button>
        )}
      </fieldset>
      {error && <p role="alert">{error}</p>}
    </>
  );
}

/** A real, generic "build my downloadable pass" button — the embedder supplies how to build it. */
export function GeneratedPassDownload({
  label,
  busyLabel = "Preparing PDF…",
  errorLabel = "Download failed · retry PDF",
  build,
}: {
  label: string;
  busyLabel?: string;
  errorLabel?: string;
  build: () => Promise<void>;
}) {
  const [status, setStatus] = useState<"ready" | "busy" | "error">("ready");
  return (
    <button
      className="pass-action"
      type="button"
      disabled={status === "busy"}
      onClick={async () => {
        setStatus("busy");
        try {
          await build();
          setStatus("ready");
        } catch {
          setStatus("error");
        }
      }}
    >
      {status === "busy" ? busyLabel : status === "error" ? errorLabel : label}
    </button>
  );
}
