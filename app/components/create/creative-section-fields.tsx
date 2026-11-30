"use client";
import { SectionPhotoField } from "./section-photo-field";
import { BUILDER } from "@/lib/create/builder-ui";

const directions = [["up", "Up"], ["right", "Right"], ["down", "Down"], ["left", "Left"]] as const;
type Link = { label: string; href: string };
const inputClass = "w-full rounded-lg border bg-white px-2.5 py-1.5 text-sm";

export function CreativeSectionFields({
  type, props, pages, projectId, onChange,
}: {
  type: "crt-screen" | "direction-grid" | "editorial-cover";
  projectId: string;
  props: Record<string, unknown>;
  pages: { slug: string; title: string }[];
  onChange: (patch: Record<string, unknown>) => void;
}) {
  const links = props.links as Record<string, Link> | undefined;
  const inputStyle = { borderColor: BUILDER.border, color: BUILDER.ink };
  const pageChoices = pages.map(({ slug, title }) => ({ path: slug === "home" ? "/" : `/${slug}`, title }));

  function textField(label: string, value: string, maxLength: number, set: (value: string) => void) {
    return (
      <label className="grid gap-1 text-xs font-medium">
        {label}
        <input className={inputClass} style={inputStyle} value={value} maxLength={maxLength}
          onChange={(event) => set(event.target.value)} />
      </label>
    );
  }

  function pageField(label: string, value: string, set: (value: string) => void) {
    return (
      <label className="grid gap-1 text-xs font-medium">
        {label}
        <select className={inputClass} style={inputStyle} value={value}
          onChange={(event) => set(event.target.value)}>
          {!pageChoices.some(({ path }) => path === value) && (
            <option disabled value={value}>Choose a page</option>
          )}
          {pageChoices.map(({ path, title }) => <option key={path} value={path}>{title}</option>)}
        </select>
      </label>
    );
  }

  return (
    <div className="space-y-3">
      {textField("Heading", String(props.title ?? ""), 100, (title) => onChange({ title }))}
      {textField("Caption", String(props.caption ?? ""), 220, (caption) => onChange({ caption }))}
      {type === "editorial-cover" && (
        <>
          {textField("Eyebrow", String(props.eyebrow ?? ""), 60, (eyebrow) => onChange({ eyebrow }))}
          <SectionPhotoField projectId={projectId} label="Cover image" value={String(props.imageUrl ?? "")}
            onChange={(imageUrl) => onChange({ imageUrl })} />
          {textField("Image description", String(props.imageAlt ?? ""), 160, (imageAlt) => onChange({ imageAlt }))}
        </>
      )}
      {type !== "direction-grid" ? (
        <>
          {textField("Entry button label", String(props.entryLabel ?? ""), 40, (entryLabel) => onChange({ entryLabel }))}
          {pageField("Entry destination", String(props.entryHref ?? "/"), (entryHref) => onChange({ entryHref }))}
        </>
      ) : directions.map(([key, label]) => {
        const link = { label: links?.[key]?.label ?? label, href: links?.[key]?.href ?? "/" };
        const update = (patch: Partial<Link>) => onChange({ links: { ...links, [key]: { ...link, ...patch } } });
        return (
          <fieldset key={key} className="space-y-2 border-t pt-2" style={{ borderColor: BUILDER.border }}>
            <legend className="pr-1 text-xs font-semibold">{label}</legend>
            {textField(`${label} link label`, link.label, 40, (value) => update({ label: value }))}
            {pageField(`${label} destination`, link.href, (href) => update({ href }))}
          </fieldset>
        );
      })}
    </div>
  );
}
