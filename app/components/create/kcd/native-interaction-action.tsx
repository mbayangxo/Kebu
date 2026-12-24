"use client";

import { useEffect, useRef, type ReactNode } from "react";
import type { InteractionAction } from "@/lib/creative-core";

/**
 * A visual interaction / conditional-action editor (item 6), generalized: a click on this
 * element can affect a DIFFERENT element on the same page — open a URL, scroll smoothly to it,
 * or toggle whether it is shown. Toggled visibility is a real, per-visitor runtime state (a CSS
 * class on the target), never an edit to the document — so it never conflicts with the Builder's
 * own save/undo and is safe to replay on every click.
 */
export function KcdNativeInteractionAction({ id, action, runtime, children }: {
  id: string; action?: InteractionAction; runtime: boolean; children: ReactNode;
}) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    const view = host?.ownerDocument.defaultView;
    const doc = host?.ownerDocument;
    if (!host || !view || !doc || !runtime || !action) return;
    if (!doc.getElementById("kcd-interaction-action-style")) {
      const sheet = doc.createElement("style");
      sheet.id = "kcd-interaction-action-style";
      sheet.textContent = "[data-kcd-hidden-by-interaction]{display:none!important}";
      doc.head.appendChild(sheet);
    }
    const click = (event: MouseEvent) => {
      // A nested interactive element (a real link, a form control) keeps its own default
      // behavior; this action only fires for the rest of the element's surface.
      if ((event.target as Element | null)?.closest("a[href], button, input, textarea, select")) return;
      if (action.action === "open-url" && action.url) {
        if (action.newTab) view.open(action.url, "_blank", "noopener,noreferrer");
        else view.location.href = action.url;
        return;
      }
      const target = action.targetNodeId ? view.document.querySelector<HTMLElement>(`[data-kcd-node-id="${action.targetNodeId}"]`) : null;
      if (!target) return;
      if (action.action === "scroll-to") target.scrollIntoView({ behavior: "smooth", block: "start" });
      else if (action.action === "toggle-visibility") target.toggleAttribute("data-kcd-hidden-by-interaction");
    };
    host.addEventListener("click", click);
    host.style.cursor = "pointer";
    return () => { host.removeEventListener("click", click); host.style.cursor = ""; };
  }, [id, action, runtime]);

  if (!action) return <>{children}</>;
  return <div ref={hostRef} data-kcd-interaction-action-for={id} style={{ width: "100%", height: "100%" }}>{children}</div>;
}
