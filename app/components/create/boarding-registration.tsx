"use client";
import { useEffect, useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { RegistrationForm } from "./registration-form";
import type { RegistrationField, RegistrationValues } from "@/lib/create/space-registration";

const storageKey = "kebu.kd001.receipt";
const fields: RegistrationField[] = [{ id: "name", label: "Passenger name", type: "text", required: true }];

export function BoardingRegistration({ onPass }: { onPass: (values: RegistrationValues) => void }) {
  const [account, setAccount] = useState(false);
  const [previous, setPrevious] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const pending = useRef<{ name: string; receipt: string } | null>(null);
  useEffect(() => {
    try { setPrevious(sessionStorage.getItem(storageKey) ?? ""); } catch { /* Private session */ }
    return () => request.current?.abort();
  }, []);

  async function submit(values?: RegistrationValues, useAccount = account) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      if (!useAccount && values && pending.current?.name !== values.name) {
        pending.current = { name: values.name, receipt: crypto.randomUUID() };
      }
      const receipt = useAccount ? undefined : values ? pending.current!.receipt : previous;
      const res = await fetch("/api/create/registrations", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event: "kd001", account: useAccount || undefined, receipt, answers: values }),
        signal: controller.signal,
      });
      const body = await res.json();
      if (controller.signal.aborted) return;
      if (!res.ok || typeof body.name !== "string") {
        setError(typeof body.error === "string" ? body.error : "Please try again.");
        return;
      }
      try { if (receipt) sessionStorage.setItem(storageKey, receipt); } catch { /* Download remains available */ }
      onPass({ name: body.name, method:useAccount ? "account" : "guest", verification: res.headers.get("X-Kebu-Verification") ?? "" });
    } catch {
      if (!controller.signal.aborted) setError("Could not confirm your pass. Please try again.");
    } finally {
      request.current = null;
      setBusy(false);
    }
  }
  return <>
    <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
      <label><input type="checkbox" checked={account} onChange={e => setAccount(e.target.checked)} /> Save to my signed-in account (one pass per account)</label>
      <RegistrationForm fields={fields} submitLabel={busy ? "Checking…" : "Print boarding pass"} onSubmit={submit} />
      {previous && <button className="kd-receipt" type="button" onClick={() => submit(undefined, false)}>Reopen last pass</button>}
      <button type="button" className="kd-receipt" onClick={() => submit(undefined, true)}>Find my account pass</button>
    </fieldset>
    {error && <p role="alert">{error}</p>}
  </>;
}

export function PassDownload({ name, verification, account }: { name: string; verification?: string; account?: boolean }) {
  const [mail,setMail] = useState<"ready"|"sending"|"sent"|"failed">("ready");
  async function email() {
    setMail("sending");
    try {
      const result = await fetch("/api/create/registrations", {
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({event:"kd001",account:true,emailConfirmation:verification}),
      });
      setMail(result.status === 202 ? "sent" : "failed");
    } catch { setMail("failed"); }
  }
  const qr = useRef<HTMLCanvasElement>(null);
  const link = verification ? new URL("/api/create/registrations?event=kd001&verify=" + encodeURIComponent(verification), window.location.origin).href : "";
  const [status, setStatus] = useState<"ready" | "busy" | "error">("ready");
  return <>{link && <a href={link} aria-label="Verify virtual registration" target="_blank" rel="noreferrer">
    <QRCodeCanvas ref={qr} value={link} size={220} marginSize={4} style={{width:80,height:80}} />
  </a>}<button className="kd-receipt" type="button" disabled={status === "busy"} onClick={async () => {
    setStatus("busy");
    try {
      const { downloadBoardingPass } = await import("@/lib/create/boarding-pass-pdf");
      await downloadBoardingPass(name, qr.current);
      setStatus("ready");
    } catch { setStatus("error"); }
  }}>{status === "busy" ? "Preparing PDF…" : status === "error" ? "Download failed · retry PDF" : "Download PDF"}</button>
    {account && verification && <>
      <button type="button" className="kd-receipt" disabled={mail === "sending" || mail === "sent"} onClick={email}>
        {mail === "sending" ? "Requesting email…" : mail === "sent" ? "Email requested" : "Email my confirmation"}
      </button>
      {mail === "failed" && <span role="alert">Could not request email. Download your pass or retry.</span>}
    </>}
  </>;
}
