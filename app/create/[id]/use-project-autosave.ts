"use client";

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import {
  CHROME_HEADER_ID,
  isChromeSectionId,
  parseSiteChrome,
  patchSiteChromePart,
  type SiteChrome,
} from "@/lib/create/site-chrome";
import { resolveClientDataMode } from "@/lib/create/data-mode";
import { measureResponseBytes, evaluateKb } from "@/lib/create/kb-budget";
import { enqueueSaveSection, isBrowserOnline } from "@/lib/create/offline-queue";
import { ConfirmedDraftSaves } from "@/lib/create/confirmed-draft-saves";
import type { PublishState } from "@/lib/create/publish-state";

/** The minimal shape this hook needs from a builder section — kept narrow so it doesn't depend on
 *  page.tsx's private `Section` type (which also carries page/layout fields this hook never touches). */
export interface AutosaveSection {
  id: string;
  props: Record<string, unknown>;
  [key: string]: unknown;
}

export type SaveState = "idle" | "unsaved" | "saving" | "saved" | "queued" | "error";

/**
 * Extracted from app/create/[id]/page.tsx: the project's autosave state machine (section props +
 * site chrome), the offline-queue fallback, and the "Save draft" retry path. Pulled into its own hook
 * per docs/product/KEBU-BUILDER-UX-STANDARD.md §8 (separation of concerns) and to make the save-state
 * fix (unsaved state, real retry, beforeunload guard) testable and reusable in isolation from the rest
 * of the ~4000-line editor page.
 *
 * `pushHistory` is passed in rather than owned here because undo/redo history is shared with actions
 * (add/delete/reorder section) that live outside autosave — this hook only needs to call it, not own it.
 */
export function useProjectAutosave<T extends AutosaveSection>({
  projectId,
  sections,
  setSections,
  pushHistory,
  siteChrome,
  setSiteChrome,
  setPublishState,
  setError,
}: {
  projectId: string;
  sections: T[];
  setSections: Dispatch<SetStateAction<T[]>>;
  pushHistory: (prev: T[]) => void;
  siteChrome: SiteChrome | null;
  setSiteChrome: Dispatch<SetStateAction<SiteChrome | null>>;
  setPublishState: Dispatch<SetStateAction<PublishState | null>>;
  setError: Dispatch<SetStateAction<string | null>>;
}) {
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [kbSaveNote, setKbSaveNote] = useState<string | null>(null);
  const saveTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const saves = useRef(new ConfirmedDraftSaves<Record<string, unknown>>());
  const revisions = useRef(new Map<string, string>());

  async function writeSection(sectionId: string, props: Record<string, unknown>, isCurrent: () => boolean) {
    const mode = resolveClientDataMode();
    const initial = sections.find((section) => section.id === sectionId)?.updated_at;
    const expectedUpdatedAt = revisions.current.get(sectionId) ?? (typeof initial === "string" ? initial : undefined);
    const offline = !isBrowserOnline() || mode === "offline";
    if (offline) {
      enqueueSaveSection({ projectId, sectionId, props, expectedUpdatedAt });
      setSaveState("queued");
      setKbSaveNote("Not saved on server yet — queued until Syncing…");
      setError(null);
      return false;
    }
    setSaveState("saving");
    try {
      const res = await fetch(`/api/projects/${projectId}/sections`, {
        method: "PATCH",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-Kebu-Data-Mode": mode,
        },
        body: JSON.stringify({ sectionId, props, expectedUpdatedAt }),
      });
      const bytes = await measureResponseBytes(res);
      const ev = evaluateKb({ action: "save_section", mode, usedBytes: bytes });
      setKbSaveNote(ev.summary);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (!isCurrent()) return false;
        setSaveState("error");
        const issueHint =
          data?.issues?.fieldErrors && typeof data.issues.fieldErrors === "object"
            ? Object.entries(data.issues.fieldErrors as Record<string, string[]>)
                .map(([k, v]) => `${k}: ${(v ?? []).join(", ")}`)
                .slice(0, 3)
                .join(" · ")
            : "";
        setError(
          [typeof data.error === "string" ? data.error : "Save failed.", issueHint || data.detail]
            .filter(Boolean)
            .join(" — "),
        );
        return false;
      }
      if (data.section?.id !== sectionId || typeof data.section.updated_at !== "string") {
        if (isCurrent()) { setSaveState("error"); setError("The server did not confirm this draft save."); }
        return false;
      }
      revisions.current.set(sectionId, data.section.updated_at);
      if (isCurrent()) {
        setSections((prev) => prev.map((s) => (s.id === sectionId ? { ...s, ...data.section } : s)));
      }
      setPublishState((prev) =>
        prev
          ? { ...prev, hasUnpublishedChanges: true }
          : { isLive: false, hasUnpublishedChanges: true, lastPublishedAt: null, draftUpdatedAt: null, livePublicPath: null },
      );
      if (isCurrent()) setError(null);
      return true;
    } catch {
      if (!isCurrent()) return false;
      enqueueSaveSection({ projectId, sectionId, props, expectedUpdatedAt });
      setSaveState("queued");
      setKbSaveNote("Not saved on server yet — queued until Syncing…");
      setError(null);
      return false;
    }
  }

  async function writeChrome(part: "header" | "footer", props: Record<string, unknown>, isCurrent: () => boolean) {
    const mode = resolveClientDataMode();
    const offline = !isBrowserOnline() || mode === "offline";
    if (offline) {
      setSaveState("queued");
      setKbSaveNote("Site header/footer is unsaved. Retry when online.");
      return false;
    }
    setSaveState("saving");
    try {
      const body = part === "header" ? { header: props } : { footer: props };
      const res = await fetch(`/api/projects/${projectId}/site-chrome`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json", "X-Kebu-Data-Mode": mode },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (!isCurrent()) return false;
        setSaveState("error");
        setError(typeof data.error === "string" ? data.error : "Could not save site header/footer.");
        return false;
      }
      if (!data.siteChrome) {
        if (isCurrent()) { setSaveState("error"); setError("The server did not confirm this site header/footer save."); }
        return false;
      }
      if (isCurrent()) {
        setSiteChrome(parseSiteChrome(data.siteChrome));
      }
      setPublishState((prev) =>
        prev
          ? { ...prev, hasUnpublishedChanges: true }
          : { isLive: false, hasUnpublishedChanges: true, lastPublishedAt: null, draftUpdatedAt: null, livePublicPath: null },
      );
      if (isCurrent()) setError(null);
      return true;
    } catch {
      if (isCurrent()) { setSaveState("error"); setError("Could not confirm saving the site header/footer."); }
      return false;
    }
  }

  function write(key: string, value: Record<string, unknown>, isCurrent: () => boolean) {
    return key.startsWith("section:")
      ? writeSection(key.slice(8), value, isCurrent)
      : writeChrome(key === "chrome:header" ? "header" : "footer", value, isCurrent);
  }

  async function saveKey(key: string) {
    await saves.current.save(key, (value, isCurrent) => write(key, value, isCurrent));
    if (saves.current.size === 0) setSaveState("saved");
  }

  function stage(key: string, props: Record<string, unknown>) {
    saves.current.edit(key, props);
    setSaveState("unsaved");
    clearTimeout(saveTimers.current[key]);
    saveTimers.current[key] = setTimeout(() => {
      delete saveTimers.current[key];
      void saveKey(key);
    }, 500);
  }

  async function persistProps(sectionId: string, props: Record<string, unknown>) {
    const key = `section:${sectionId}`;
    clearTimeout(saveTimers.current[key]);
    delete saveTimers.current[key];
    saves.current.edit(key, props);
    await saveKey(key);
  }

  function updateChromeProps(part: "header" | "footer", patch: Record<string, unknown>) {
    const key = `chrome:${part}`;
    const base = siteChrome ?? parseSiteChrome(null);
    const next = patchSiteChromePart({ ...base, enabled: true }, part, { ...saves.current.value(key), ...patch });
    const props = part === "header" ? next.header?.props : next.footer?.props;
    if (!props) return;
    stage(key, props as Record<string, unknown>);
    setSiteChrome((previous) => patchSiteChromePart({ ...(previous ?? base), enabled: true }, part, props));
  }

  function updateProps(sectionId: string, patch: Record<string, unknown>) {
    if (isChromeSectionId(sectionId)) {
      updateChromeProps(sectionId === CHROME_HEADER_ID ? "header" : "footer", patch);
      return;
    }
    const key = `section:${sectionId}`;
    const previous = saves.current.value(key) ?? sections.find((section) => section.id === sectionId)?.props;
    if (!previous) return;
    const props = { ...previous, ...patch };
    stage(key, props);
    pushHistory(sections);
    setSections((current) => current.map((section) => section.id === sectionId ? { ...section, props } : section));
  }

  async function saveDraftNow() {
    Object.entries(saveTimers.current).forEach(([key, timer]) => {
      clearTimeout(timer);
      delete saveTimers.current[key];
    });
    const confirmed = await saves.current.flush(write);
    if (confirmed) setSaveState("saved");
    return confirmed;
  }

  // Warn before the user leaves with edits that haven't been CONFIRMED saved yet — covers the 500ms
  // autosave debounce window as well as anything still "queued" (offline) or "error" (failed) from a
  // previous attempt. Reads pendingSavesRef at fire time, so it never needs re-registering on state change.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (saves.current.size === 0) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  // Clear any still-pending debounce timers on unmount — avoids a setState-after-unmount if the editor
  // page goes away mid-debounce (matches the equivalent cleanup that used to live in page.tsx's load effect).
  useEffect(() => {
    const timers = saveTimers.current;
    return () => {
      Object.values(timers).forEach(clearTimeout);
    };
  }, []);

  const saveStatusLabel =
    saveState === "saving"
      ? "Saving draft…"
      : saveState === "queued"
        ? "Not saved yet — queued"
        : saveState === "error"
          ? "Save failed — click Save draft to retry"
          : saveState === "unsaved"
            ? "Unsaved changes"
            : saveState === "saved"
              ? "Draft saved"
              : "";

  /**
   * For callers that just replaced `sections`/`siteChrome` wholesale with a fresh server response
   * (e.g. after an AI-improve apply + reload) — nothing is actually pending anymore since the state
   * now IS the server's, so clear any stale pending keys and reflect that as "saved" rather than
   * leaving whatever saveState happened to be set from before the reload.
   */
  function markAllSaved() {
    saves.current.clear();
    revisions.current.clear();
    for (const [key, timer] of Object.entries(saveTimers.current)) {
      clearTimeout(timer);
      delete saveTimers.current[key];
    }
    setSaveState("saved");
  }

  return {
    saveState,
    saveStatusLabel,
    kbSaveNote,
    updateProps,
    updateChromeProps,
    persistProps,
    markAllSaved,
    saveDraftNow,
  };
}
