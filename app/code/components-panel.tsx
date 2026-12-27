"use client";

import { FormEvent, useEffect, useState } from "react";
import type { CodeWorkspace } from "@/lib/kebu-code/workspace";
import { COMPONENT_PROP_TYPES, type ComponentPropType } from "@/lib/kebu-code/components";
import styles from "./workspace.module.css";

type OwnedMarketplaceAsset = { id: string; acquiredAt: string; asset: { id: string; kind: string; name: string } };

/**
 * Lists the owner's already-acquired marketplace "component" listings
 * (section G) and adds one into this project's own library on request,
 * through the real ownership-checked addComponentFromMarketplace action —
 * never trusts a client-read payload directly.
 */
function MarketplaceComponentPicker({
  request,
  onWorkspaceUpdated,
  projectId,
  base,
  dirty,
}: {
  request: (path: string, body?: unknown) => Promise<{ workspace: CodeWorkspace }>;
  onWorkspaceUpdated: (workspace: CodeWorkspace) => void;
  projectId: string;
  base: number;
  dirty: boolean;
}) {
  const [items, setItems] = useState<OwnedMarketplaceAsset[] | null>(null);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/studio/creative-assets/library", { credentials: "include" })
      .then((res) => res.json())
      .then((data) => setItems(Array.isArray(data.items) ? data.items : []))
      .catch(() => setError("Could not load your acquired marketplace components."));
  }, []);

  const components = (items ?? []).filter((i) => i.asset.kind === "component");

  async function add(assetId: string) {
    if (dirty || busyId) return;
    setBusyId(assetId);
    setError("");
    try {
      onWorkspaceUpdated((await request("", { action: "addComponentFromMarketplace", id: projectId, base, assetId })).workspace);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not add this component.");
    } finally {
      setBusyId(null);
    }
  }

  if (items !== null && components.length === 0) return null; // nothing acquired yet — no empty section to show
  return (
    <div className={styles.form}>
      <h3>From the marketplace</h3>
      {error ? <p className={styles.problem} role="alert">{error}</p> : null}
      {items === null ? <p>Loading…</p> : null}
      {components.map((item) => (
        <div key={item.id} className={styles.toolbar}>
          <span>{item.asset.name}</span>
          <button type="button" className={styles.secondary} disabled={dirty || busyId !== null} onClick={() => void add(item.asset.id)}>
            {busyId === item.asset.id ? "Adding…" : "Add to this project"}
          </button>
        </div>
      ))}
    </div>
  );
}

type PropDraft = { key: string; label: string; type: ComponentPropType; default: string };
const emptyProp = (): PropDraft => ({ key: "", label: "", type: "text", default: "" });

function coerceDefault(prop: PropDraft): string | number | boolean {
  if (prop.type === "number") return Number(prop.default) || 0;
  if (prop.type === "boolean") return prop.default === "true";
  return prop.default;
}

/**
 * Kebu Code's reusable-components UI: build a template once (HTML + CSS with
 * `{{key}}` placeholders and a declared property list), then place and
 * re-edit as many instances of it as the project needs, each with its own
 * values — the editable-properties half of section E. The actual rendering
 * and marker-based file editing is server-side, pure and deterministic
 * (lib/kebu-code/components.ts); this panel only ever sends property
 * *values*, never generated markup, to the server.
 */
export function ComponentsPanel({
  projects = [],
  project,
  request,
  onWorkspaceUpdated,
  dirty,
}: {
  projects?: { id: string; title: string }[];
  project: CodeWorkspace;
  request: (path: string, body?: unknown) => Promise<{ workspace: CodeWorkspace }>;
  onWorkspaceUpdated: (workspace: CodeWorkspace) => void;
  /** True when the source textarea has unsaved edits — component actions save a new revision from the server's own last-saved files, so they're blocked until those edits are saved, same rule as the store connection form below. */
  dirty: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [library, setLibrary] = useState<CodeWorkspace["components"] | null>(null);
  const [name, setName] = useState("");
  const [html, setHtml] = useState("");
  const [css, setCss] = useState("");
  const [props, setProps] = useState<PropDraft[]>([emptyProp()]);
  const [draftValues, setDraftValues] = useState<Record<string, Record<string, string>>>({});

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  function valuesFor(componentId: string, current: Record<string, string | number | boolean>) {
    return draftValues[componentId] ?? Object.fromEntries(Object.entries(current).map(([k, v]) => [k, String(v)]));
  }

  return (
    <section className={styles.card}>
      <h2>Reusable components</h2>
      <p>Build an HTML/CSS snippet once, with named properties, then place it on your page as many times as you like — each placement keeps its own values. Editing a property re-renders only that one placement; everything else you&rsquo;ve written stays untouched.</p>
      {error ? <p className={styles.problem} role="alert">{error}</p> : null}
      {dirty ? <p className={styles.notice}>Save your source edits above before changing components — they save a new revision from your last saved source.</p> : null}

      {projects.some(item => item.id !== project.id) && (
        <details>
          <summary>Copy from another project</summary>
          <p>Copy a template and its editable properties. The original and its placements stay unchanged.</p>
          <select aria-label="Source project" disabled={busy} value={sourceId} onChange={event => {
            const id = event.target.value;
            setSourceId(id);
            setLibrary(null);
            if (id) void run(async () => {
              const { workspace } = await request("?id=" + encodeURIComponent(id));
              setLibrary(workspace.components ?? []);
            });
          }}>
            <option value="">Choose a project</option>
            {projects.filter(item => item.id !== project.id).map(item =>
              <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
          {library?.length === 0 && <p>No components saved in this project.</p>}
          {library?.map(({ id, name, html, css, props }) => {
            const duplicate = project.components.some(item => item.name.toLowerCase() === name.toLowerCase());
            return <div className={styles.form} key={id}>
              <strong>{name}</strong>
              <pre>{html}</pre>
              <button type="button" disabled={busy || dirty || duplicate || project.components.length >= 20}
                onClick={() => void run(async () => {
                  const result = await request("", { action: "addComponent", id: project.id,
                    base: project.revision, draft: { name, html, css, props } });
                  onWorkspaceUpdated(result.workspace);
                })}>{duplicate ? "Name already in use" : "Copy " + name}</button>
            </div>;
          })}
        </details>
      )}

      <h3>Your library ({project.components.length}/20)</h3>
      {project.components.length === 0 ? <p>No components yet — build one below.</p> : null}
      {project.components.map((component) => {
        const placedCount = project.instances.filter((i) => i.componentId === component.id).length;
        const defaults = Object.fromEntries(component.props.map((p) => [p.key, p.default]));
        const values = valuesFor(component.id, defaults);
        return (
          <div key={component.id} className={styles.form}>
            <div className={styles.toolbar}>
              <strong>{component.name}</strong>
              <span>{placedCount} on this page</span>
            </div>
            {component.props.map((prop) => (
              <label key={prop.key} htmlFor={`cv-${component.id}-${prop.key}`}>
                {prop.label}
                {prop.type === "boolean" ? (
                  <input id={`cv-${component.id}-${prop.key}`} type="checkbox" checked={values[prop.key] === "true"} onChange={(e) => setDraftValues((d) => ({ ...d, [component.id]: { ...values, [prop.key]: e.target.checked ? "true" : "false" } }))} />
                ) : (
                  <input
                    id={`cv-${component.id}-${prop.key}`}
                    type={prop.type === "number" ? "number" : prop.type === "color" ? "color" : "text"}
                    value={values[prop.key] ?? ""}
                    onChange={(e) => setDraftValues((d) => ({ ...d, [component.id]: { ...values, [prop.key]: e.target.value } }))}
                  />
                )}
              </label>
            ))}
            <div className={styles.toolbar}>
              <button
                type="button"
                disabled={busy || dirty}
                onClick={() =>
                  void run(async () => {
                    const typed = Object.fromEntries(component.props.map((p) => [p.key, p.type === "number" ? Number(values[p.key]) : p.type === "boolean" ? values[p.key] === "true" : values[p.key]]));
                    onWorkspaceUpdated((await request("", { action: "insertComponentInstance", id: project.id, base: project.revision, componentId: component.id, values: typed })).workspace);
                  })
                }
              >
                Place on page
              </button>
              <button type="button" className={styles.secondary} disabled={busy || dirty || placedCount > 0} title={placedCount > 0 ? "Remove every placement of this component first" : undefined} onClick={() => void run(async () => { onWorkspaceUpdated((await request("", { action: "removeComponent", id: project.id, base: project.revision, componentId: component.id })).workspace); })}>
                Delete from library
              </button>
            </div>
          </div>
        );
      })}

      <h3>Placed on this page ({project.instances.length})</h3>
      {project.instances.length === 0 ? <p>Nothing placed yet.</p> : null}
      {project.instances.map((instance) => {
        const component = project.components.find((c) => c.id === instance.componentId);
        if (!component) return <div key={instance.id} className={styles.toolbar}><span>A component this instance used is no longer in your library.</span><button type="button" className={styles.secondary} disabled={busy || dirty} onClick={() => void run(async () => { onWorkspaceUpdated((await request("", { action: "removeComponentInstance", id: project.id, base: project.revision, instanceId: instance.id })).workspace); })}>Remove</button></div>;
        const values = valuesFor(instance.id, instance.values);
        return (
          <div key={instance.id} className={styles.form}>
            <div className={styles.toolbar}><strong>{component.name}</strong></div>
            {component.props.map((prop) => (
              <label key={prop.key} htmlFor={`iv-${instance.id}-${prop.key}`}>
                {prop.label}
                {prop.type === "boolean" ? (
                  <input id={`iv-${instance.id}-${prop.key}`} type="checkbox" checked={values[prop.key] === "true"} onChange={(e) => setDraftValues((d) => ({ ...d, [instance.id]: { ...values, [prop.key]: e.target.checked ? "true" : "false" } }))} />
                ) : (
                  <input
                    id={`iv-${instance.id}-${prop.key}`}
                    type={prop.type === "number" ? "number" : prop.type === "color" ? "color" : "text"}
                    value={values[prop.key] ?? ""}
                    onChange={(e) => setDraftValues((d) => ({ ...d, [instance.id]: { ...values, [prop.key]: e.target.value } }))}
                  />
                )}
              </label>
            ))}
            <div className={styles.toolbar}>
              <button
                type="button"
                disabled={busy || dirty}
                onClick={() =>
                  void run(async () => {
                    const typed = Object.fromEntries(component.props.map((p) => [p.key, p.type === "number" ? Number(values[p.key]) : p.type === "boolean" ? values[p.key] === "true" : values[p.key]]));
                    onWorkspaceUpdated((await request("", { action: "updateComponentInstance", id: project.id, base: project.revision, instanceId: instance.id, values: typed })).workspace);
                  })
                }
              >
                Save these values
              </button>
              <button type="button" className={styles.secondary} disabled={busy || dirty} onClick={() => void run(async () => { onWorkspaceUpdated((await request("", { action: "removeComponentInstance", id: project.id, base: project.revision, instanceId: instance.id })).workspace); })}>
                Remove from page
              </button>
            </div>
          </div>
        );
      })}

      <MarketplaceComponentPicker request={request} onWorkspaceUpdated={onWorkspaceUpdated} projectId={project.id} base={project.revision} dirty={dirty} />

      <h3>Build a new component</h3>
      <form
        className={styles.form}
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void run(async () => {
            const draft = {
              name,
              html,
              css,
              props: props.filter((p) => p.key.trim()).map((p) => ({ key: p.key.trim(), label: p.label.trim() || p.key, type: p.type, default: coerceDefault(p) })),
            };
            onWorkspaceUpdated((await request("", { action: "addComponent", id: project.id, base: project.revision, draft })).workspace);
            setName("");
            setHtml("");
            setCss("");
            setProps([emptyProp()]);
          });
        }}
      >
        <label htmlFor="component-name">Component name</label>
        <input id="component-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} />
        <label htmlFor="component-html">HTML template</label>
        <textarea id="component-html" className={styles.editor} value={html} onChange={(e) => setHtml(e.target.value)} required maxLength={4000} placeholder={'<h3>{{title}}</h3><a href="{{href}}">{{label}}</a>'} />
        <label htmlFor="component-css">CSS template (optional — use {"{{scopeClass}}"} to scope it to this instance)</label>
        <textarea id="component-css" className={styles.editor} value={css} onChange={(e) => setCss(e.target.value)} maxLength={4000} placeholder={".{{scopeClass}} h3 { color: {{accent}}; }"} />
        <p>Properties — every {"{{key}}"} used above must be declared here.</p>
        {props.map((prop, index) => (
          <div key={index} className={styles.toolbar}>
            <input aria-label="Property key" placeholder="key (e.g. title)" value={prop.key} onChange={(e) => setProps((list) => list.map((p, i) => (i === index ? { ...p, key: e.target.value } : p)))} maxLength={31} />
            <input aria-label="Property label" placeholder="Label shown to you" value={prop.label} onChange={(e) => setProps((list) => list.map((p, i) => (i === index ? { ...p, label: e.target.value } : p)))} maxLength={60} />
            <select aria-label="Property type" value={prop.type} onChange={(e) => setProps((list) => list.map((p, i) => (i === index ? { ...p, type: e.target.value as ComponentPropType } : p)))}>
              {COMPONENT_PROP_TYPES.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
            <input aria-label="Default value" placeholder="Default" value={prop.default} onChange={(e) => setProps((list) => list.map((p, i) => (i === index ? { ...p, default: e.target.value } : p)))} maxLength={300} />
            <button type="button" className={styles.secondary} onClick={() => setProps((list) => list.filter((_, i) => i !== index))}>Remove</button>
          </div>
        ))}
        <button type="button" className={styles.secondary} onClick={() => setProps((list) => [...list, emptyProp()])}>Add property</button>
        <button disabled={busy || dirty}>Save to library</button>
      </form>
    </section>
  );
}
