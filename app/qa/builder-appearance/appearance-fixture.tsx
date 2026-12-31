"use client";

import { useState } from "react";
import { BuilderAppearanceProvider } from "@/app/components/create/builder-appearance-provider";
import { BuilderStudioChrome, BuilderStudioRail, type BuilderStudioTab } from "@/app/components/create/builder-studio-chrome";
import type { BuilderDevice } from "@/lib/create/builder-device";
import { SaveReadinessFixture } from "./save-readiness-fixture";
import { YandeAppearanceFixture } from "./yande-appearance-fixture";
import { NativeInspectorFixture } from "./native-inspector-fixture";
import { ParallaxFixture } from "./parallax-fixture";
import { PageTransitionFixture } from "./page-transition-fixture";
import { CreativePresetFixture } from "./creative-preset-fixture";
import { KineticTextFixture } from "./kinetic-text-fixture";
import { InteractionActionFixture } from "./interaction-action-fixture";
import { AmbientMotionFixture } from "./ambient-motion-fixture";
import { MaylecorBiographyFixture } from "./maylecor-biography-fixture";
import { MaylecorHeroCopyPanelFixture } from "./maylecor-hero-copy-panel-fixture";
import { MaylecorDecorativeCutoutsFixture } from "./maylecor-decorative-cutouts-fixture";
import { MaylecorTornQuoteVideoFixture } from "./maylecor-torn-quote-video-fixture";
import { MaylecorDuotoneFixture } from "./maylecor-duotone-fixture";
import { LegallyBlondeDecompositionFixture } from "./legally-blonde-decomposition-fixture";
import { KdirectionFlightFixture } from "./kdirection-flight-fixture";
import { OuestHouseFixture } from "./ouest-house-fixture";
import { FreeNavigationFixture } from "./free-navigation-fixture";
import { SpaceCollisionFixture } from "./space-collision-fixture";
import { SpacePortalFixture } from "./space-portal-fixture";
import { SpacePanelFixture } from "./space-panel-fixture";
import { CanvasTranslatorFixture } from "./canvas-translator-fixture";
import { GenericCutoutOutlineFixture } from "./generic-cutout-outline-fixture";

/** Development-only fixture using the actual toolbar/store, never customer data. */
export function AppearanceFixture({ phoneFrame = false }: { phoneFrame?: boolean }) {
  const [device, setDevice] = useState<BuilderDevice>("desktop");
  const [tab, setTab] = useState<BuilderStudioTab>("content");
  const [feedback, setFeedback] = useState("No test action yet.");
  return (
    <main className="min-h-screen bg-white text-black">
      <p className="p-3 text-xs">QA fixture only. No customer data or real publishing. Auto uses local 8 pm–7 am.</p>
      <BuilderAppearanceProvider>
        <BuilderStudioChrome projectId="appearance-fixture" title="Appearance QA" saveLabel="Saved (fixture)" saveLabelColor="#009E40" device={device} onDevice={setDevice} canUndo={false} canRedo={false} onUndo={() => {}} onRedo={() => {}} publishing={false} publishLabel="Test action" onPublish={() => setFeedback("Publish callback observed; fixture only, no website published.")} />
        <div className="flex min-h-64">
          <BuilderStudioRail railTab={tab} panelOpen onRail={setTab} />
          <section className="min-w-0 flex-1 space-y-3 p-4">
            <p className="text-xs">Selected tool: {tab}. Device: {device}.</p>
            <div data-appearance-site-fixture style={{ background: "#FFF8E7", color: "#173B2B", border: "1px solid #D9B76E", padding: 16 }}>
              Customer website color fixture — stays cream and green in both toolbar themes.
            </div>
            <p role="status" className="text-xs">{feedback}</p>
            <SaveReadinessFixture />
            <NativeInspectorFixture />
            <YandeAppearanceFixture />
          </section>
        </div>
        <div style={{ borderTop: "4px solid #333" }}>
          <ParallaxFixture />
        </div>
        <div style={{ borderTop: "4px solid #333" }}>
          <PageTransitionFixture />
        </div>
        <div style={{ borderTop: "4px solid #333" }}>
          <CreativePresetFixture />
        </div>
        <div style={{ borderTop: "4px solid #333" }}>
          <KineticTextFixture />
        </div>
        <div style={{ borderTop: "4px solid #333" }}>
          <InteractionActionFixture />
        </div>
        <div style={{ borderTop: "4px solid #333" }}>
          <AmbientMotionFixture />
        </div>
        <div style={{ borderTop: "4px solid #333" }}>
          <MaylecorBiographyFixture />
        </div>
        <div style={{ borderTop: "4px solid #333" }}>
          <LegallyBlondeDecompositionFixture />
        </div>
        <div style={{ borderTop: "4px solid #333" }}>
          <MaylecorHeroCopyPanelFixture />
        </div>
        <div style={{ borderTop: "4px solid #333" }}>
          <MaylecorDecorativeCutoutsFixture />
        </div>
        <div style={{ borderTop: "4px solid #333" }}>
          <GenericCutoutOutlineFixture />
        </div>
        <div style={{ borderTop: "4px solid #333" }}>
          <MaylecorTornQuoteVideoFixture />
        </div>
        <div style={{ borderTop: "4px solid #333" }}>
          <MaylecorDuotoneFixture />
        </div>
        <div style={{ borderTop: "4px solid #333" }}>
          <KdirectionFlightFixture />
        </div>
        <div style={{ borderTop: "4px solid #333" }}>
          <OuestHouseFixture />
        </div>
        <div style={{ borderTop: "4px solid #333" }}>
          <FreeNavigationFixture />
        </div>
        <div style={{ borderTop: "4px solid #333" }}>
          <SpaceCollisionFixture />
        </div>
        <div style={{ borderTop: "4px solid #333" }}>
          <SpacePortalFixture />
        </div>
        <div style={{ borderTop: "4px solid #333" }}>
          <SpacePanelFixture />
          <CanvasTranslatorFixture />
        </div>
      </BuilderAppearanceProvider>
      {!phoneFrame ? (
        <section className="overflow-x-auto p-4">
          <h2 className="mb-2 text-sm font-semibold">390px phone viewport using the same components</h2>
          <iframe title="Phone appearance QA" src="/qa/builder-appearance?frame=phone" style={{ width: 390, height: 480, border: "1px solid #aaa" }} />
        </section>
      ) : null}
    </main>
  );
}
