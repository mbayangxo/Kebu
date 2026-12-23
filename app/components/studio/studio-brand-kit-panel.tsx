"use client";

import { useCallback, useEffect, useState } from "react";
import type { BrandKitRow } from "@/lib/studio/brand-kit";
import { STUDIO_FONTS_CATALOG } from "@/lib/studio/fonts-catalog";

type VersionRow = {
  id: string;
  action: "create" | "update" | "restore" | "delete";
  changed_by: string | null;
  changed_fields: string[];
  restored_from_version_id: string | null;
  created_at: string;
};

type MemberIdentity = { userId: string; name: string | null; email: string | null; role?: string };

function memberLabel(m: MemberIdentity): string {
  return m.name || m.email || `Member ${m.userId.slice(0, 8)}…`;
}

export function StudioBrandKitPanel({ businessId }: { businessId?: string | null }) {
  const [kits, setKits] = useState<BrandKitRow[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [projectId, setProjectId] = useState("");
  const [projects, setProjects] = useState<{ id: string; title: string }[]>([]);
  const [canEdit, setCanEdit] = useState(true);
  const [canManageEditors, setCanManageEditors] = useState(false);
  const [versions, setVersions] = useState<VersionRow[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [editorsOpen, setEditorsOpen] = useState(false);
  const [roleGranted, setRoleGranted] = useState<MemberIdentity[]>([]);
  const [explicitGrants, setExplicitGrants] = useState<MemberIdentity[]>([]);
  const [eligibleMembers, setEligibleMembers] = useState<MemberIdentity[]>([]);
  const [form, setForm] = useState({
    name: "Brand kit",
    logoUrl: "",
    primaryColor: "#0F0D33",
    accentColor: "#E05A2B",
    backgroundColor: "#FAFAF8",
    textColor: "#0F0D33",
    fontDisplay: "Fraunces",
    fontBody: "system-ui",
    logos: [] as {label:string;url:string}[], colorRoles:{} as Record<string,string>, typographyRoles:{} as Record<string,string>, imageryRules:{direction:"",avoid:[] as string[]}, voiceRules:{voice:"",do:[] as string[],dont:[] as string[]}, approvedAssetIds:[] as string[], isDefault:false,
  });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    const q = businessId ? `?businessId=${businessId}` : "";
    const [kitRes, projRes] = await Promise.all([
      fetch(`/api/studio/brand-kit${q}`, { credentials: "include" }),
      fetch("/api/projects", { credentials: "include" }).catch(() => null),
    ]);
    const kitData = await kitRes.json().catch(() => ({}));
    setKits((kitData.kits ?? []) as BrandKitRow[]);
    setCanEdit(kitData.canEdit !== false);
    setCanManageEditors(Boolean(kitData.canManageEditors));
    if (projRes?.ok) {
      const projData = await projRes.json().catch(() => ({}));
      setProjects((projData.projects ?? []).map((p: { id: string; title: string }) => ({ id: p.id, title: p.title })));
    }
  }, [businessId]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadVersions = useCallback(async (kitId: string) => {
    const res = await fetch(`/api/studio/brand-kit/versions?brandKitId=${kitId}`, { credentials: "include" });
    const data = await res.json().catch(() => ({}));
    setVersions(res.ok ? ((data.versions ?? []) as VersionRow[]) : []);
  }, []);

  useEffect(() => {
    if (selectedId && showHistory) void loadVersions(selectedId);
  }, [selectedId, showHistory, loadVersions]);

  const loadEditors = useCallback(async () => {
    const res = await fetch("/api/studio/brand-kit/editors", { credentials: "include" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return;
    setRoleGranted((data.roleGranted ?? []) as MemberIdentity[]);
    setExplicitGrants((data.explicitGrants ?? []) as MemberIdentity[]);
    setEligibleMembers((data.eligibleMembers ?? []) as MemberIdentity[]);
  }, []);

  useEffect(() => {
    if (editorsOpen && canManageEditors) void loadEditors();
  }, [editorsOpen, canManageEditors, loadEditors]);

  function loadKit(kit: BrandKitRow) {
    setSelectedId(kit.id);
    setShowHistory(false);
    setForm({
      name: kit.name,
      logoUrl: kit.logo_url,
      primaryColor: kit.primary_color,
      accentColor: kit.accent_color,
      backgroundColor: kit.background_color,
      textColor: kit.text_color,
      fontDisplay: kit.font_display,
      fontBody: kit.font_body,
      logos:kit.logos??[],colorRoles:kit.color_roles??{},typographyRoles:kit.typography_roles??{},imageryRules:(kit.imagery_rules as {direction:string;avoid:string[]}|null)??{direction:"",avoid:[]},voiceRules:(kit.voice_rules as {voice:string;do:string[];dont:string[]}|null)??{voice:"",do:[],dont:[]},approvedAssetIds:kit.approved_asset_ids??[],isDefault:Boolean(kit.is_default),
    });
  }

  async function saveKit() {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/studio/brand-kit", {
        method: selectedId ? "PATCH" : "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          selectedId
            ? {
                id: selectedId,
                name: form.name,
                logoUrl: form.logoUrl,
                primaryColor: form.primaryColor,
                accentColor: form.accentColor,
                backgroundColor: form.backgroundColor,
                textColor: form.textColor,
                fontDisplay: form.fontDisplay,
                fontBody: form.fontBody,logos:form.logos,colorRoles:form.colorRoles,typographyRoles:form.typographyRoles,imageryRules:form.imageryRules,voiceRules:form.voiceRules,approvedAssetIds:form.approvedAssetIds,isDefault:form.isDefault,
              }
            : {
                name: form.name,
                logoUrl: form.logoUrl,
                primaryColor: form.primaryColor,
                accentColor: form.accentColor,
                backgroundColor: form.backgroundColor,
                textColor: form.textColor,
                fontDisplay: form.fontDisplay,
                fontBody: form.fontBody,
                businessId: businessId ?? null,logos:form.logos,colorRoles:form.colorRoles,typographyRoles:form.typographyRoles,imageryRules:form.imageryRules,voiceRules:form.voiceRules,approvedAssetIds:form.approvedAssetIds,isDefault:form.isDefault,
              },
        ),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNote(data.error ?? "Could not save brand kit.");
        return;
      }
      if (data.kit) {
        setSelectedId(data.kit.id);
      }
      setNote("Brand kit saved.");
      await load();
      if (showHistory && data.kit?.id) await loadVersions(data.kit.id);
    } finally {
      setBusy(false);
    }
  }

  async function deleteKit() {
    if (!selectedId) return;
    if (!window.confirm("Delete this brand kit? This can't be undone.")) return;
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch(`/api/studio/brand-kit?id=${selectedId}`, { method: "DELETE", credentials: "include" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNote(data.error ?? "Could not delete brand kit.");
        return;
      }
      setSelectedId(null);
      setVersions([]);
      setNote("Brand kit deleted.");
      await load();
    } finally {
      setBusy(false);
    }
  }

  async function restoreVersion(versionId: string) {
    if (!window.confirm("Restore the brand kit to this earlier version? This becomes the current version.")) return;
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/studio/brand-kit/versions/restore", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ versionId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNote(data.error ?? "Could not restore this version.");
        return;
      }
      setNote("Brand kit restored.");
      if (data.kit) loadKit(data.kit as BrandKitRow);
      await load();
      if (selectedId) await loadVersions(selectedId);
    } finally {
      setBusy(false);
    }
  }

  async function grantEditor(userId: string) {
    setBusy(true);
    try {
      const res = await fetch("/api/studio/brand-kit/editors", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      });
      const data = await res.json().catch(() => ({}));
      setNote(res.ok ? "Edit access granted." : (data.error ?? "Could not grant edit access."));
      if (res.ok) await loadEditors();
    } finally {
      setBusy(false);
    }
  }

  async function revokeEditor(userId: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/studio/brand-kit/editors?userId=${userId}`, { method: "DELETE", credentials: "include" });
      const data = await res.json().catch(() => ({}));
      setNote(res.ok ? "Edit access revoked." : (data.error ?? "Could not revoke edit access."));
      if (res.ok) await loadEditors();
    } finally {
      setBusy(false);
    }
  }


  async function applyToBuilder() {
    if (!selectedId || !projectId) {
      setNote("Save a brand kit and choose a website project.");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/studio/brand-kit/apply-to-project", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brandKitId: selectedId, projectId }),
      });
      const data = await res.json().catch(() => ({}));
      setNote(res.ok ? (data.message ?? "Applied to Builder.") : (data.error ?? "Could not apply."));
    } finally {
      setBusy(false);
    }
  }

  const fieldsLocked = !canEdit;

  return (
    <div className="rounded-2xl border border-black/10 bg-white p-4 space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-xs font-bold uppercase tracking-wider text-orange-600">Brand kit</p>
        {fieldsLocked ? (
          <span className="rounded-full bg-black/5 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-black/60">
            View only — ask an admin or brand manager for edit access
          </span>
        ) : null}
      </div>
      {kits.length ? (
        <div className="flex flex-wrap gap-2">
          {kits.map((k) => (
            <button
              key={k.id}
              type="button"
              onClick={() => loadKit(k)}
              className="rounded-full px-3 py-1 text-xs border"
              style={selectedId === k.id ? { borderColor: "#0F0D33", fontWeight: 700 } : undefined}
            >
              {k.name}
            </button>
          ))}
        </div>
      ) : null}
      <fieldset disabled={fieldsLocked} className="contents">
        <div className="grid gap-2 sm:grid-cols-2 text-sm">
          <input
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="Kit name"
            className="rounded-lg border px-2 py-1.5 disabled:opacity-60"
          />
          <input
            value={form.logoUrl}
            onChange={(e) => setForm((f) => ({ ...f, logoUrl: e.target.value }))}
            placeholder="Logo URL"
            className="rounded-lg border px-2 py-1.5 sm:col-span-2 disabled:opacity-60"
          />
          {(["primaryColor", "accentColor", "backgroundColor", "textColor"] as const).map((key) => (
            <label key={key} className="flex items-center gap-2 text-xs">
              <input
                type="color"
                value={form[key]}
                onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
              />
              {key}
            </label>
          ))}
          <label className="text-xs font-semibold sm:col-span-1">
            Display font
            <select
              value={form.fontDisplay}
              onChange={(e) => setForm((f) => ({ ...f, fontDisplay: e.target.value }))}
              className="mt-1 w-full rounded-lg border px-2 py-1.5 disabled:opacity-60"
            >
              {STUDIO_FONTS_CATALOG.filter((f) => f.role === "display" || f.role === "body").map((f) => (
                <option key={f.id} value={f.family}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-semibold sm:col-span-1">
            Body font
            <select
              value={form.fontBody}
              onChange={(e) => setForm((f) => ({ ...f, fontBody: e.target.value }))}
              className="mt-1 w-full rounded-lg border px-2 py-1.5 disabled:opacity-60"
            >
              {STUDIO_FONTS_CATALOG.filter((f) => f.role === "body" || f.role === "mono").map((f) => (
                <option key={f.id} value={f.family}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs sm:col-span-2">Imagery direction<textarea value={form.imageryRules.direction} onChange={e=>setForm(f=>({...f,imageryRules:{...f.imageryRules,direction:e.target.value}}))} className="mt-1 w-full rounded-lg border p-2 disabled:opacity-60" placeholder="Photography, illustration and composition direction"/></label><label className="text-xs sm:col-span-2">Brand voice<textarea value={form.voiceRules.voice} onChange={e=>setForm(f=>({...f,voiceRules:{...f.voiceRules,voice:e.target.value}}))} className="mt-1 w-full rounded-lg border p-2 disabled:opacity-60" placeholder="How this brand should sound"/></label><label className="flex items-center gap-2 text-xs sm:col-span-2"><input type="checkbox" checked={form.isDefault} onChange={e=>setForm(f=>({...f,isDefault:e.target.checked}))}/>Use as default Brand Space</label>      </div>
        {canEdit ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void saveKit()}
            className="rounded-full px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
            style={{ background: "#0F0D33" }}
          >
            {busy ? "Saving…" : selectedId ? "Update brand kit" : "Create brand kit"}
          </button>
        ) : null}
        {selectedId && canEdit ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void deleteKit()}
            className="rounded-full border border-red-300 px-4 py-2 text-xs font-bold text-red-700 disabled:opacity-50"
          >
            {STUDIO_FONTS_CATALOG.filter((f) => f.role === "body" || f.role === "mono").map((f) => (
              <option key={f.id} value={f.family}>
                {f.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs sm:col-span-2">Imagery direction<textarea value={form.imageryRules.direction} onChange={e=>setForm(f=>({...f,imageryRules:{...f.imageryRules,direction:e.target.value}}))} className="mt-1 w-full rounded-lg border p-2" placeholder="Photography, illustration and composition direction"/></label><label className="text-xs sm:col-span-2">Brand voice<textarea value={form.voiceRules.voice} onChange={e=>setForm(f=>({...f,voiceRules:{...f.voiceRules,voice:e.target.value}}))} className="mt-1 w-full rounded-lg border p-2" placeholder="How this brand should sound"/></label><label className="flex items-center gap-2 text-xs sm:col-span-2"><input type="checkbox" checked={form.isDefault} onChange={e=>setForm(f=>({...f,isDefault:e.target.checked}))}/>Use as default Brand Space</label>      </div>
      <button
        type="button"
        disabled={busy}
        onClick={() => void saveKit()}
        className="rounded-full px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
        style={{ background: "#0F0D33" }}
      >
        {busy ? "Saving…" : selectedId ? "Update brand kit" : "Create brand kit"}
      </button>
      {selectedId ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => void deleteKit()}
          className="rounded-full border border-red-300 px-4 py-2 text-xs font-bold text-red-700 disabled:opacity-50"
        >
          Delete this brand kit
        </button>
      ) : null}
      </fieldset>
      <div className="border-t pt-3 space-y-2">
        <p className="text-xs font-bold">Send brand → Builder</p>
        <select
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
          className="w-full rounded-lg border px-2 py-1.5 text-sm"
        >
          <option value="">Choose website…</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={busy || !selectedId || !projectId}
          onClick={() => void applyToBuilder()}
          className="rounded-full px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
          style={{ background: "#E05A2B" }}
        >
          Apply to website
        </button>
      </div>

      {selectedId ? (
        <div className="border-t pt-3 space-y-2">
          <button
            type="button"
            onClick={() => setShowHistory((s) => !s)}
            className="text-xs font-bold uppercase tracking-wider text-black/70"
          >
            {showHistory ? "Hide" : "Show"} version history
          </button>
          {showHistory ? (
            <ul className="space-y-1.5 text-xs">
              {versions.length === 0 ? <li className="opacity-60">No history yet.</li> : null}
              {versions.map((v) => (
                <li key={v.id} className="flex items-center justify-between gap-2 rounded-lg bg-black/[0.03] px-2 py-1.5">
                  <span>
                    <strong className="capitalize">{v.action}</strong>
                    {v.changed_fields.length ? ` · ${v.changed_fields.join(", ")}` : ""}
                    {" · "}
                    {new Date(v.created_at).toLocaleString()}
                  </span>
                  {canEdit && v.action !== "delete" ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void restoreVersion(v.id)}
                      className="shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase disabled:opacity-50"
                    >
                      Restore
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {canManageEditors ? (
        <div className="border-t pt-3 space-y-2">
          <button
            type="button"
            onClick={() => setEditorsOpen((s) => !s)}
            className="text-xs font-bold uppercase tracking-wider text-black/70"
          >
            {editorsOpen ? "Hide" : "Manage"} Brand Kit editors
          </button>
          {editorsOpen ? (
            <div className="space-y-2 text-xs">
              <div>
                <p className="font-semibold opacity-70">Already has write access by role</p>
                {roleGranted.length === 0 ? <p className="opacity-60">None.</p> : null}
                {roleGranted.map((m) => (
                  <p key={m.userId}>{memberLabel(m)} — {m.role}</p>
                ))}
              </div>
              <div>
                <p className="font-semibold opacity-70">Explicitly granted editors</p>
                {explicitGrants.length === 0 ? <p className="opacity-60">None.</p> : null}
                {explicitGrants.map((m) => (
                  <div key={m.userId} className="flex items-center justify-between gap-2">
                    <span>{memberLabel(m)}</span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void revokeEditor(m.userId)}
                      className="rounded-full border border-red-300 px-2 py-0.5 text-[10px] font-bold uppercase text-red-700 disabled:opacity-50"
                    >
                      Revoke
                    </button>
                  </div>
                ))}
              </div>
              <div>
                <p className="font-semibold opacity-70">Grant edit access</p>
                {eligibleMembers.length === 0 ? <p className="opacity-60">Every other member already has, or already could have, a role with access.</p> : null}
                {eligibleMembers.map((m) => (
                  <div key={m.userId} className="flex items-center justify-between gap-2">
                    <span>{memberLabel(m)} — {m.role}</span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void grantEditor(m.userId)}
                      className="rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase disabled:opacity-50"
                    >
                      Grant
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {note ? <p className="text-xs opacity-80">{note}</p> : null}
    </div>
  );
}
