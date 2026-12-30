"use client";

import { useId, useState } from "react";
import { canonicalStringify, interactionActionSchema, type InteractionAction, type KcdDocument, type KcdNode, type Op } from "@/lib/creative-core";
import { BUILDER_PANEL as BUILDER } from "@/lib/create/builder-panel-appearance";

const style = { borderColor: BUILDER.border, background: BUILDER.surface, color: BUILDER.ink, colorScheme: BUILDER.colorScheme };
const field = "w-full rounded-lg border px-2.5 py-2 text-[12px]";
const defaultAction: InteractionAction = { version: 1, trigger: "click", action: "scroll-to" };

/**
 * A visual interaction / conditional-action editor (item 6), generalized to any of the five
 * native primitives: on click, this element can open a URL, scroll to another element, or
 * toggle another element's visibility. Deliberately narrow for this first slice (one trigger,
 * one action, no conditional branching) — see lib/creative-core/interaction-action.ts's own
 * comment on what this does not yet generalize from scene-tracks.ts's richer model.
 */
export function KcdInteractionActionControls({ node, document, submit }: { node: KcdNode; document: KcdDocument; submit: (label: string, ops: () => Op[]) => void }) {
  const id = useId();
  const parsed = interactionActionSchema.safeParse(node.interactionAction);
  const action = parsed.success ? parsed.data : undefined;
  const unsupported = node.interactionAction !== undefined && !action;
  const [draftUrl, setDraftUrl] = useState(action?.url ?? "");
  const [askInstruction, setAskInstruction] = useState("");
  const [askBusy, setAskBusy] = useState(false);
  const [askStatus, setAskStatus] = useState<string | null>(null);
  const save = (next: InteractionAction | null) => submit("Change click action", () => [{ op: "setInteractionAction", id: node.id, value: next }]);
  const change = <K extends keyof InteractionAction>(key: K, value: InteractionAction[K]) => save({ ...(action ?? defaultAction), [key]: value });
  const others = Object.values(document.nodes).filter((n) => n.id !== node.id);
  const ask = async () => {
    const instruction = askInstruction.trim();
    if (!instruction || askBusy) return;
    setAskBusy(true); setAskStatus(null);
    try {
      const response = await fetch("/api/create/interaction-action-edit-suggestion", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ instruction, interactionAction: action, availableTargets: others.map((n) => ({ id: n.id, type: n.type })) }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.interactionAction) { setAskStatus(typeof body?.error === "string" ? body.error : "Yande couldn't suggest that change."); return; }
      // The server already merged and re-validated the suggestion (lib/yande/creative-tools.ts) —
      // this is a no-op check, not a second validation.
      if (canonicalStringify(body.interactionAction) === canonicalStringify(action ?? defaultAction)) { setAskStatus("Yande wasn't sure what to change — try being more specific."); return; }
      save(body.interactionAction);
      setAskStatus("Applied Yande's suggestion."); setAskInstruction("");
    } finally { setAskBusy(false); }
  };

  return <details className="border-t pt-3" style={{ borderColor: BUILDER.border }}>
    <summary className="cursor-pointer text-[12px] font-semibold">Click action</summary>
    <div className="space-y-3 pt-3">
      {unsupported ? <p role="alert" className="text-[12px]">This saved click action is unsupported. Its content is preserved.</p> : null}
      <label htmlFor={id} className="flex items-center gap-2 text-[12px]"><input id={id} type="checkbox" checked={action !== undefined} disabled={unsupported} onChange={(e) => e.target.checked ? save(defaultAction) : save(null)} />When a visitor clicks this element, do something</label>
      <div className="flex gap-2">
        <input aria-label="Ask Yandé to adjust this element's click action" className={field} style={style} placeholder="Ask Yandé, e.g. “scroll to the contact section”" value={askInstruction} onChange={e => setAskInstruction(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); void ask(); } }} />
        <button type="button" className="rounded-lg border px-2.5 py-1.5 text-[12px] font-medium disabled:opacity-50" style={style} disabled={askBusy || !askInstruction.trim()} onClick={() => void ask()}>{askBusy ? "Asking…" : "Ask"}</button>
      </div>
      {askStatus ? <p role="status" className="text-[11px]">{askStatus}</p> : null}
      {action ? <>
        <label className="block space-y-1 text-[12px]">Action<select className={field} style={style} value={action.action} onChange={(e) => change("action", e.target.value as InteractionAction["action"])}>
          <option value="scroll-to">Scroll to another element</option>
          <option value="toggle-visibility">Show/hide another element</option>
          <option value="open-url">Open a web address</option>
        </select></label>
        {action.action === "scroll-to" || action.action === "toggle-visibility" ? <label className="block space-y-1 text-[12px]">Which element<select className={field} style={style} value={action.targetNodeId ?? ""} onChange={(e) => change("targetNodeId", e.target.value)}>
          <option value="" disabled>Choose an element</option>
          {others.map((n) => <option key={n.id} value={n.id}>{n.type} {String(n.id).slice(0, 8)}</option>)}
        </select></label> : null}
        {action.action === "open-url" ? <>
          <label className="block space-y-1 text-[12px]">Web address<input className={field} style={style} placeholder="https://… or /page or #section" value={draftUrl} onChange={(e) => setDraftUrl(e.target.value)} onBlur={() => { if (draftUrl !== action.url) change("url", draftUrl); }} /></label>
          <label className="flex items-center gap-2 text-[12px]"><input type="checkbox" checked={action.newTab === true} onChange={(e) => change("newTab", e.target.checked)} />Open in a new tab</label>
        </> : null}
        <p className="text-[11px]" style={{ color: BUILDER.muted }}>{action.action === "toggle-visibility" ? "The target element starts visible; each click shows or hides it for that visitor. This is a live page effect, not a saved document change." : "Applies to this whole element's clickable area; a real link, button or form control inside it keeps its own behavior."}</p>
      </> : null}
    </div>
  </details>;
}
