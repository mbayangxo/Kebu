"use client";
import { useSilhouetteOutlineFilter, outlineFilterStyle } from "@/app/components/create/silhouette-outline";
import { DEFAULT_OUTLINE_STYLE } from "@/lib/create/outline-style";
import { KcdNativeParallax } from "@/app/components/create/kcd/native-parallax";
import type { NativeParallax } from "@/lib/creative-core";

const pinkOutline: typeof DEFAULT_OUTLINE_STYLE = {
  ...DEFAULT_OUTLINE_STYLE,
  enabled: true,
  color: "#ff1f7a",
  placement: "outside",
  width: 7,
  smoothing: 1.5,
};

const titleOutline: typeof DEFAULT_OUTLINE_STYLE = {
  ...DEFAULT_OUTLINE_STYLE,
  enabled: true,
  color: "#d6005e",
  placement: "outside",
  width: 5,
  smoothing: 0,
};

function parallax(xSpeed: number, ySpeed: number): NativeParallax {
  return {
    version: 1, enabled: true, axis: "both", xSpeed, ySpeed,
    xDistancePx: 1400, yDistancePx: 1400,
    easing: "linear",
    pin: { enabled: false, startOffsetPx: 0, durationPx: 800, release: "snap" },
    input: { scroll: true, mouse: { enabled: false, strength: 0 }, touch: { enabled: false, strength: 0 } },
    reducedMotion: "static",
  };
}

export default function DevMaylecorMotion() {
  const subject = useSilhouetteOutlineFilter(pinkOutline);
  const title = useSilhouetteOutlineFilter(titleOutline);

  return (
    <div style={{ background: "#0a0a0a" }}>
      {subject.defs}
      {title.defs}

      {/* Layer 1: outer pink/magenta duotone texture background — fixed, does not scroll independently, establishes the outer "page" layer behind the inset hero card */}
      <div
        style={{
          position: "relative",
          minHeight: "260vh",
          backgroundImage: `url(/dev-maylecor-motion/duotone-bg.jpg)`,
          backgroundSize: "cover",
          backgroundPosition: "center top",
          backgroundColor: "#c40060",
        }}
      >
        <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(196,0,96,0.55), rgba(10,10,10,0.75) 70%)" }} />

        {/*
          Layer 2: inset floating card with the sky/skyline scene. This must stay in normal
          document flow (NOT position:sticky) so each child's own getBoundingClientRect().top
          keeps changing continuously as the page scrolls — that is the real, now-confirmed
          root cause of "title appears frozen" (previously misdiagnosed as title-specific):
          KcdNativeParallax's non-pinned branch derives progress from
          viewportOffsetProgress(reg.el.getBoundingClientRect(), innerHeight) — "while the
          element crosses the viewport." A `position:sticky` ancestor holds its own rect.top
          nearly constant for most of the scroll range once stuck, which freezes EVERY child's
          progress together, not just one. Direct trace evidence (native getBoundingClientRect()
          read at scroll 0/300/900/1500 via a temporary instrumentation hook, see commit) showed
          all three layers' rect.top essentially frozen under the old sticky wrapper — skyline
          and subject showed only sub-pixel float drift (not real motion), and title's drift
          happened to quantize to exactly zero, which is what looked like a title-only bug.
          Removing position:sticky restores the normal continuous crossing range this component
          is actually designed for.
        */}
        <div
          style={{
            position: "relative",
            margin: "6vh auto 0",
            width: "min(92vw, 1100px)",
            height: "70vh",
            borderRadius: 28,
            overflow: "hidden",
            boxShadow: "0 30px 80px rgba(0,0,0,0.5)",
            background: "#bfe0ff",
          }}
        >
          {/*
            Each KcdNativeParallax's non-pinned wrapper renders `position: static` by design —
            in the real KCD renderer it sits inside a node's own already-absolutely-positioned
            wrapper (see the component's own comment). This demo page places three of them as
            plain siblings with no such wrapper, so without this fix they'd stack vertically in
            normal block flow instead of overlaying on top of one another — the real bug behind
            "only the skyline shows": the subject and title layers were being pushed below the
            visible, overflow:hidden card, not failing to render. Replicating the real node
            position-wrapper here with a plain `position:absolute; inset:0` div per layer.
          */}
          {/* Background skyline — slow drift (parallax speed 0.08) */}
          <div style={{ position: "absolute", inset: 0 }}>
            <KcdNativeParallax id="dev-skyline" parallax={parallax(0, 0.08)} device="desktop" runtime>
              <img
                src="/dev-maylecor-motion/skyline.png"
                alt=""
                style={{ position: "absolute", inset: 0, width: "100%", height: "130%", objectFit: "cover", objectPosition: "center 20%" }}
              />
            </KcdNativeParallax>
          </div>

          {/* Subject photo cutout — near-static (parallax speed 0.02) */}
          <div style={{ position: "absolute", inset: 0 }}>
            <KcdNativeParallax id="dev-subject" parallax={parallax(0, 0.02)} device="desktop" runtime>
              <img
                src="/dev-maylecor-motion/subject-cutout.png"
                alt="May Lècor"
                style={{
                  // Scaled to bleed past the card's bottom edge and nearly fill its height,
                  // matching the reference's proportion (subject dominates/fills the frame,
                  // only a small gap above the hair) rather than sitting comfortably inset
                  // with visible backdrop gap below the feet — a real, measured scaling bug
                  // in the prior pass, not a style preference.
                  position: "absolute", left: "10%", bottom: "-5%", height: "108%", width: "auto",
                  ...outlineFilterStyle(subject.filterId),
                }}
              />
            </KcdNativeParallax>
          </div>

          {/* Title text — fastest (parallax speed 1.1), exits far left */}
          <div style={{ position: "absolute", inset: 0 }}>
            <KcdNativeParallax
              id="dev-title"
              // Non-pinned viewport-crossing progress is what already proved correct for the
              // skyline/subject layers above (confirmed by real pixel-diff between scroll
              // positions). Pinning was tried here first and genuinely doesn't work in this
              // sticky-card + absolute-overlay nesting: the pin spacer never leaves normal flow
              // inside it, so its own bounding rect — and therefore pin progress — never
              // changes as the page scrolls further, leaving the title frozen at every depth
              // (verified: identical position at scroll 0, 300, 1200). Using the same model as
              // the other two layers, just with a modest, comparable magnitude instead of the
              // original xSpeed:-1.1/xDistancePx:1600 combination, which was large enough that
              // even the small nonzero initial crossing-progress at rest translated into a
              // ~973px immediate offscreen jump before any scrolling happened.
              parallax={{ ...parallax(-0.35, 0), xDistancePx: 480 }}
              device="desktop"
              runtime
            >
              <h1
                style={{
                  position: "absolute", right: "6%", top: "62%", margin: 0,
                  fontFamily: "system-ui, sans-serif", fontWeight: 900, fontSize: "clamp(32px, 6vw, 64px)",
                  color: "#ffffff", lineHeight: 1.05, textAlign: "right",
                  ...outlineFilterStyle(title.filterId),
                }}
              >
                A NEW YORK
                <br />
                AFRICAN LOVE STORY
              </h1>
            </KcdNativeParallax>
          </div>
        </div>

        <div style={{ height: "40vh" }} />
      </div>
    </div>
  );
}
