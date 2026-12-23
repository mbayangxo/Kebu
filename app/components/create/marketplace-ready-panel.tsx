"use client";

import {useEffect, useRef, useState} from "react";
import type {MarketplaceReadyReport} from "../../../lib/create/marketplace-ready-checker";

export function MarketplaceReadyPanel({projectId}:{projectId:string}) {
  const [report,setReport]=useState<MarketplaceReadyReport>();
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>()=>pending.current?.abort(),[]);
  async function check(){
    pending.current?.abort();
    const controller=new AbortController();
    pending.current=controller;
    setBusy(true);
    setError("");
    setReport(undefined);
    try{
      const res=await fetch("/api/projects/"+encodeURIComponent(projectId)+"/marketplace-ready",{
        cache:"no-store",credentials:"same-origin",signal:controller.signal
      });
      if(!res.ok){
        setError(res.status===422?"Save a page first, then check again.":res.status===403||res.status===401?
          "Sign in with access to this project to run the check.":"Could not check the saved site. Try again.");
        return;
      }
      const {report:result}=await res.json();
      if(!result?.totals||!Array.isArray(result.issues))throw new Error();
      setReport(result);
    }catch{
      if(!controller.signal.aborted)setError("Check unavailable. Please retry.");
    }finally{
      if(!controller.signal.aborted)setBusy(false);
    }
  }
  return <section aria-label="Marketplace Ready" className="my-4 rounded-xl border p-3 text-sm">
    <h3 className="font-semibold">Marketplace Ready</h3>
    <p className="my-2 text-xs">Save your draft first. This checks saved content, links and settings. Review the design on each screen size separately.</p>
    <button type="button" className="rounded-full bg-black px-4 py-2 text-white" disabled={busy} onClick={check}>
      {busy?"Checking…":report?"Check again":"Check saved draft"}
    </button>
    <div role="status" className="my-2">
      {error}
      {report&&<strong>{report.totals.blockers} blocking · {report.totals.warnings} warnings</strong>}
    </div>
    {report&&<>
      {!report.issues.length&&<p>No issues found in the last saved draft check.</p>}
      {["blocker","warning"].map(severity=>report.issues.filter(issue=>issue.severity===severity).map(issue=>
        <details className="border-t py-2 break-words" key={issue.id}>
          <summary className="cursor-pointer">{issue.severity==="blocker"?"Blocking":"Warning"} · {issue.category} · {issue.pageSlug||"Site"}{issue.sectionType?" / "+issue.sectionType:""} — {issue.message}</summary>
          <p className="mt-2">{issue.fix}</p>
        </details>))}
      <p className="mt-2 text-xs">After editing, save and check again. Nothing is changed or published by this check.</p>
    </>}
  </section>;
}
