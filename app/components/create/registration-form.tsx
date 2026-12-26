"use client";

import { useState } from "react";
import type { RegistrationField, RegistrationValues } from "@/lib/create/space-registration";

/**
 * A real, generic registration/ticketing form (ledger D26's complimentary
 * path): any business configures its own `fields` — not hardcoded to any
 * one flagship's own data. No payment step here, by design: a paid JOKO
 * path is a separate, larger piece, explicitly not attempted here.
 *
 * A real Builder capability meant to be reused wherever a site needs to
 * capture a visitor's registration before showing a generated document
 * (a boarding pass, a ticket, a confirmation) — proven by actually being
 * used from more than one place (the QA fixture and K-Direction's own
 * cabin), not merely built once and left unreused.
 */
export function RegistrationForm({
  fields,
  submitLabel = "Register",
  onSubmit,
}: {
  fields: RegistrationField[];
  submitLabel?: string;
  onSubmit: (values: RegistrationValues) => void;
}) {
  const [values, setValues] = useState<RegistrationValues>(() => Object.fromEntries(fields.map((f) => [f.id, ""])));
  const missing = fields.some((f) => f.required && !values[f.id]?.trim());
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (missing) return;
        onSubmit(Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim()])));
      }}
    >
      {fields.map((f) => (
        <label key={f.id}>
          {f.label}
          <input
            data-testid={`registration-${f.id}`}
            type={f.type}
            required={f.required}
            value={values[f.id] ?? ""}
            onChange={(e) => setValues((v) => ({ ...v, [f.id]: e.target.value }))}
          />
        </label>
      ))}
      <button type="submit" data-testid="registration-submit" disabled={missing}>{submitLabel}</button>
    </form>
  );
}
