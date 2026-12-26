"use client";

import { useState } from "react";
import { SpaceSection } from "@/app/components/create/space-section";
import { restaurantRoom, type ImmersiveSpace } from "@/lib/create/immersive-space";

/**
 * Real-browser proof for ledger D34's business-workflow integration on a
 * 3D screen (the structural blocker named for ledger D26's registration
 * flow and D27's personalized-document generator): a real counter object
 * wired to the generic `open-panel` action, a real controlled form, and a
 * genuinely per-visitor generated document (not static copy) — all
 * through `SpaceSection`'s own real `onPanel`/`panel` props, the same
 * component any customer's site already uses. Development-only fixture,
 * no customer data; the form/document content here is a deliberately
 * simple demonstration of the MECHANISM, not K-Direction's own real
 * ticketing/boarding-pass business logic (ledger D26/D27 remain their
 * own, separately-scoped, larger builds).
 */
function withOnlyCounter(): ImmersiveSpace {
  const base = restaurantRoom();
  return {
    ...base,
    // `layout` drives a SECOND, procedural round of furniture inside
    // expandSpace() regardless of `objects` — the real restaurant preset's
    // own counter (id "counter") would otherwise be generated too, at its
    // own real position, and silently win over this custom one by id
    // collision. Clearing every layout flag is what actually leaves only
    // the one counter object placed below, same lesson the portal
    // fixture's occluding-furniture finding already taught.
    layout: { kind: "room", tableRows: 0, tableCols: 0, chairsPerTable: 0, pendants: false, windowsOnBackWall: 0, counter: false },
    objects: [{ id: "counter", type: "counter", position: [0, 0, -2], rotationY: 0 }],
    // A real custom stop whose camera is actually aimed AT the counter —
    // the base preset's own default dining-overview camera looks roughly
    // level across the room (eye height the whole way), and a counter's
    // real geometry sits low (y≈0–1.1); a centre-click under that default
    // camera misses it entirely (found by this fixture's own first real
    // browser run). A real site authoring a kiosk/counter interaction
    // needs its own framed stop for exactly this reason — not a gap in
    // the primitive itself.
    stops: [{ id: "kiosk", title: "Kiosk", heading: "Register at the counter", body: "Click the counter to register.", camera: { position: [0, 1.9, 2.2], target: [0, 0.05, -2], fov: 50 } }],
    surfaces: [],
    timelines: [],
    state: {},
    interactions: [
      { id: "kiosk", trigger: { type: "click", target: "counter" }, conditions: [], actions: [{ type: "open-panel", panelId: "registration" }] },
    ],
  };
}

const SPACE = withOnlyCounter();

type Confirmation = { name: string; email: string; code: string };

/** A real, deterministic per-visitor code from the actual submitted data — not a static placeholder. */
function confirmationCode(name: string, email: string): string {
  let h = 0;
  for (const ch of `${name}:${email}`) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `KD-${(h % 100000).toString().padStart(5, "0")}`;
}

function RegistrationForm({ onSubmit }: { onSubmit: (data: { name: string; email: string }) => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim() && email.trim()) onSubmit({ name: name.trim(), email: email.trim() });
      }}
    >
      <h3>Register for the show</h3>
      <label>
        Name
        <input data-testid="panel-name" value={name} onChange={(e) => setName(e.target.value)} required />
      </label>
      <label>
        Email
        <input data-testid="panel-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </label>
      <button type="submit" data-testid="panel-submit">Register</button>
    </form>
  );
}

function ConfirmationDocument({ confirmation }: { confirmation: Confirmation }) {
  return (
    <div data-testid="panel-document">
      <h3>Registration confirmed</h3>
      <p>
        <b data-testid="document-name">{confirmation.name}</b> ({confirmation.email})
      </p>
      <p>
        Confirmation code: <b data-testid="document-code">{confirmation.code}</b>
      </p>
    </div>
  );
}

export function SpacePanelFixture() {
  const [openPanel, setOpenPanel] = useState<"registration" | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);

  return (
    <div data-space-panel-fixture style={{ padding: 12 }}>
      <p style={{ fontSize: 12 }}>Form/document QA fixture (ledger D34 business-workflow integration). Click the counter near screen centre. Not shown to customers.</p>
      <div style={{ width: 480, height: 320, position: "relative" }}>
        <SpaceSection
          value={SPACE}
          heading="Panel QA fixture"
          onPanel={(id) => { if (id === "registration") { setConfirmation(null); setOpenPanel("registration"); } }}
          panel={
            confirmation
              ? { label: "Registration confirmed", onDismiss: () => { setOpenPanel(null); setConfirmation(null); }, content: <ConfirmationDocument confirmation={confirmation} /> }
              : openPanel === "registration"
                ? { label: "Register for the show", onDismiss: () => setOpenPanel(null), content: <RegistrationForm onSubmit={(data) => setConfirmation({ ...data, code: confirmationCode(data.name, data.email) })} /> }
                : null
          }
        />
      </div>
    </div>
  );
}
