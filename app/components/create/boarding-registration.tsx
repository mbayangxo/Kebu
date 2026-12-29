"use client";
import { useEffect, useRef, useState } from "react";
import { RegistrationForm } from "./registration-form";
import type { RegistrationField, RegistrationValues } from "@/lib/create/space-registration";

const storageKey = "kebu.kd001.receipt";
const fields: RegistrationField[] = [{ id: "name", label: "Passenger name", type: "text", required: true }];
/** Exported so PassQR's verify link and this component always agree on which event scope they mean. */
export const EVENT = "kd001";

export function BoardingRegistration({ onPass }: { onPass: (values: RegistrationValues, receipt: string) => void }) {
  const [previous, setPrevious] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const pending = useRef<{ name: string; receipt: string } | null>(null);
  useEffect(() => {
    try { setPrevious(sessionStorage.getItem(storageKey) ?? ""); } catch { /* Private session */ }
    return () => request.current?.abort();
  }, []);

  async function submit(values?: RegistrationValues) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      if (values && pending.current?.name !== values.name) {
        pending.current = { name: values.name, receipt: crypto.randomUUID() };
      }
      const receipt = values ? pending.current!.receipt : previous;
      const res = await fetch("/api/create/registrations", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event: EVENT, receipt, answers: values }),
        signal: controller.signal,
      });
      const body = await res.json();
      if (controller.signal.aborted) return;
      if (!res.ok || typeof body.name !== "string") {
        setError(typeof body.error === "string" ? body.error : "Please try again.");
        return;
      }
      try { sessionStorage.setItem(storageKey, receipt); } catch { /* Download remains available */ }
      onPass({ name: body.name }, receipt);
    } catch {
      if (!controller.signal.aborted) setError("Could not confirm your pass. Please try again.");
    } finally {
      request.current = null;
      setBusy(false);
    }
  }
  return <>
    <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      <RegistrationForm fields={fields} submitLabel={busy ? "Checking…" : "Print boarding pass"} onSubmit={submit} />
      {previous && <button className="kd-receipt" type="button" onClick={() => submit()}>Reopen last pass</button>}
    </fieldset>
    {error && <p role="alert">{error}</p>}
  </>;
}

export function PassDownload({ name }: { name: string }) {
  const [status, setStatus] = useState<"ready" | "busy" | "error">("ready");
  return <button className="kd-receipt" type="button" disabled={status === "busy"} onClick={async () => {
    setStatus("busy");
    try {
      const { downloadBoardingPass } = await import("@/lib/create/boarding-pass-pdf");
      await downloadBoardingPass(name);
      setStatus("ready");
    } catch { setStatus("error"); }
  }}>{status === "busy" ? "Preparing PDF…" : status === "error" ? "Download failed · retry PDF" : "Download PDF"}</button>;
}
