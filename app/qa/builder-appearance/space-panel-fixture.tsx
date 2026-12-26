"use client";

import { useState } from "react";
import { SpaceSection } from "@/app/components/create/space-section";
import { RegistrationForm } from "@/app/components/create/registration-form";
import { registrationConfirmationCode, type RegistrationField, type RegistrationValues } from "@/lib/create/space-registration";
import { restaurantRoom, type ImmersiveSpace } from "@/lib/create/immersive-space";

/**
 * Real-browser proof for ledger D34's business-workflow integration on a
 * 3D screen (the structural blocker named for ledger D26's registration
 * flow and D27's personalized-document generator): a real counter object
 * wired to the generic `open-panel` action, the SAME shared, generic
 * `RegistrationForm` component and `registrationConfirmationCode`
 * function K-Direction's own cabin now uses (real reuse across two
 * independent call sites, not built once and left unreused), and a
 * genuinely per-visitor generated document (not static copy) — all
 * through `SpaceSection`'s own real `onPanel`/`panel` props, the same
 * component any customer's site already uses. Development-only fixture,
 * no customer data; the confirmation DISPLAY here is this fixture's own
 * simple styling, not K-Direction's real boarding-pass design (ledger
 * D26/D27 remain their own, separately-scoped, larger builds).
 */
const FIELDS: RegistrationField[] = [
  { id: "name", label: "Name", type: "text", required: true },
  { id: "email", label: "Email", type: "email", required: true },
];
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

function ConfirmationDocument({ values, code }: { values: RegistrationValues; code: string }) {
  return (
    <div data-testid="panel-document">
      <h3>Registration confirmed</h3>
      <p>
        <b data-testid="document-name">{values.name}</b> ({values.email})
      </p>
      <p>
        Confirmation code: <b data-testid="document-code">{code}</b>
      </p>
    </div>
  );
}

export function SpacePanelFixture() {
  const [openPanel, setOpenPanel] = useState<"registration" | null>(null);
  const [confirmed, setConfirmed] = useState<RegistrationValues | null>(null);

  return (
    <div data-space-panel-fixture style={{ padding: 12 }}>
      <p style={{ fontSize: 12 }}>Form/document QA fixture (ledger D34 business-workflow integration). Click the counter near screen centre. Not shown to customers.</p>
      <div style={{ width: 480, height: 320, position: "relative" }}>
        <SpaceSection
          value={SPACE}
          heading="Panel QA fixture"
          onPanel={(id) => { if (id === "registration") { setConfirmed(null); setOpenPanel("registration"); } }}
          panel={
            confirmed
              ? { label: "Registration confirmed", onDismiss: () => { setOpenPanel(null); setConfirmed(null); }, content: <ConfirmationDocument values={confirmed} code={registrationConfirmationCode(confirmed)} /> }
              : openPanel === "registration"
                ? { label: "Register for the show", onDismiss: () => setOpenPanel(null), content: <RegistrationForm fields={FIELDS} onSubmit={setConfirmed} /> }
                : null
          }
        />
      </div>
    </div>
  );
}
