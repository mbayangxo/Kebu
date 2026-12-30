"use client";

import { CreativeWorld } from "./creative-world";
import { SceneStudio } from "./scene-studio";
import { SpaceSection } from "./space-section";
import { TelevisionRoom } from "./television-room";
import { VisualChapters } from "@/app/components/create/visual-chapters";
import { CampaignBoard } from "./campaign-board";
import { InteractiveGallery } from "./interactive-gallery";
import { ArtistArchive, MayListeningRoom, mayProject } from "./owner-story";
import { MayPageEffects } from "./may-page-effects";
import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { CrtScreen, DirectionGrid, EditorialCover } from "./creative-sections";
import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { buildIndex, isNodeId, type KcdDocument, type NodeId } from "@/lib/creative-core";
import { canonicalSiteChrome, pageRenderRoots } from "@/lib/create/kcd-adapter/chrome";
import { KcdSpatialControls } from "./kcd/spatial-controls";
import { KcdPrimitiveSubtree } from "./kcd/primitive-subtree";
import { KcdNodeErrorBoundary } from "./kcd/node-error-boundary";
import { AnimatePresence, motion as fx } from "motion/react";
import type { WebsiteDefinition } from "@/lib/create/website-schema";
import type { PageDeviceLayouts, SectionMotion } from "@/lib/create/website-extensions";
import { VideoGrid } from "@/app/components/video-embed";
import { NewsletterSignup } from "@/app/components/create/newsletter-signup";
import { SiteEmailPopup, type EmailPopupProps } from "@/app/components/create/site-email-popup";
import { PublicShopOrder } from "@/app/components/create/public-shop-order";
import { PublicProductActions } from "@/app/components/create/public-product-actions";
import { PublicShopCart } from "@/app/components/create/public-shop-cart";
import { PublicShopAssistantWidget } from "@/app/components/create/public-shop-assistant-widget";
import { SiteFormSection } from "@/app/components/create/site-form-section";
import { SiteBlogSection } from "@/app/components/create/site-blog-section";
import { SiteCountdown } from "@/app/components/create/site-countdown";
import { SiteScheduledDrops } from "@/app/components/create/site-scheduled-drops";
import { SiteSocialProof } from "@/app/components/create/site-social-proof";
import { SiteProductReviews } from "@/app/components/create/site-product-reviews";
import { PublicSiteCommunity } from "@/app/components/create/public-site-community";
import { readDeviceOverride, applyDeviceAwarePatch, mergeDeviceAwareSectionProps } from "@/lib/create/device-overrides";
import { heroContentPaddingClass, heroMinHeightCss, normalizeLegacyHeroProps, resolveHeroHeight } from "@/lib/create/hero-section";
import { normalizeLegacyEditorialHeroProps } from "@/lib/create/editorial-hero-section";
import { useViewportDevice } from "@/lib/create/use-viewport-device";
import {
  composeSectionsForDevice,
  orderPlanForDevice,
  planResponsiveComposition,
  responsiveItemClassName,
  responsiveItemStyle,
  type ComposableSection,
  type ResponsiveRenderItem,
} from "@/lib/create/device-composition";
import {
  isDirectAudioUrl,
  isDirectVideoUrl,
} from "@/lib/create/site-asset-upload";
import {
  commercePaymentLabels,
  mergeSiteCommerce,
  resolveMerchantWhatsApp,
  whatsAppOrderHref,
} from "@/lib/create/site-commerce";
import type { SiteSeo } from "@/lib/create/site-seo";
import {
  MaylecorHomeLayout,
  MaylecorMusicLayout,
  type MaylecorHomeProps,
  type MaylecorMusicProps,
} from "@/app/components/create/maylecor-layout";
import {
  LegallyBlondeHeroLayout,
  type LegallyBlondeHeroProps,
} from "@/app/components/create/legally-blonde-layout";
import { canonicalJson } from "@/lib/create/device-overrides";
import { THEME_FONT_VARIABLE_CLASSES } from "@/app/components/create/theme-font-faces";
import { cssFontStack } from "@/lib/create/site-theme-fonts";
import { layerMotionClass, type LayerMotion } from "@/app/components/create/circular-brand-ring";
import { OuestHouseLayout, type OuestHouseProps } from "@/app/components/create/ouest-layout";
import {
  KdirectionHomeLayout,
  KdirectionPageLayout,
  type KdirectionHomeProps,
  type KdirectionPageProps,
} from "@/app/components/create/kdirection-layout";
import { MaylecorMotionChrome } from "@/app/components/create/maylecor-motion-chrome";
import { MaylecorSiteFooter } from "@/app/components/create/maylecor-site-footer";
import { sanitizeMaylecorNavLinks } from "@/lib/create/maylecor-nav";
import { navChromeMetrics, parseNavLayout } from "@/lib/create/nav-chrome-size";
import "./artist-motion.css";
import "./kebu-scroll-entrance.css";
import "./kebu-motion-effects.css";
import { initScrollEntrances, ENTRANCE_MOTION } from "./kebu-scroll-entrance";
import { KEBU_SITE_ROOT_CLASS } from "@/lib/create/site-responsive";
import { Z_LAYERS } from "@/app/components/create/kebu-z-layers";
import { themeToCssVars } from "@/lib/create/site-aesthetics";
import { dataModeSiteClass, preferSystemFonts, type DataMode } from "@/lib/create/data-mode";
import { definitionHasShop } from "@/lib/create/site-shop";
import { labelForSectionType } from "@/lib/create/builder-section-catalog";
import type { BuilderElementSelection } from "@/lib/create/builder-selection";
import { builderDeviceFromWidth, type BuilderDevice } from "@/lib/create/builder-device";
import { BuilderInlineSectionDivider } from "@/app/components/create/builder-inline-section-divider";
import "./kebu-site-responsive.css";

const STRUCTURAL_SECTION_TYPES = new Set([
  "legally-blonde-hero",
  "kdirection-home",
  "maylecor-home",
  "ouest-house",
]);

function liveSubdomainFromBase(siteBase?: string): string | null {
  if (!siteBase) return null;
  const match = siteBase.match(/\/sites\/([a-z0-9]+(?:-[a-z0-9]+)*)/i);
  return match?.[1]?.toLowerCase() ?? null;
}

function resolvePage(definition: WebsiteDefinition, pageSlug?: string) {
  if (!definition.pages.length) return null;
  if (!pageSlug || pageSlug === "home") {
    return definition.pages.find((p) => p.slug === "home") ?? definition.pages[0]!;
  }
  return definition.pages.find((p) => p.slug === pageSlug) ?? definition.pages[0]!;
}

function sectionAnchor(section: { id?: string; type: string }): string | undefined {
  if (section.id) return section.id;
  switch (section.type) {
    case "text":
      return "about";
    case "features":
      return "services";
    case "gallery":
      return "gallery";
    case "events":
      return "events";
    case "map":
      return "map";
    case "testimonials":
      return "testimonials";
    case "faq":
      return "faq";
    case "products":
      return "products";
    case "contact":
      return "contact";
    case "newsletter":
      return "newsletter";
    case "form":
      return "contact";
    case "blog-list":
      return "blog";
    case "whatsapp":
      return "whatsapp";
    case "countdown":
      return "countdown";
    case "scheduled-drops":
      return "launches";
    case "reviews":
      return "reviews";
    default:
      return undefined;
  }
}

export type SiteRendererEditor = {
  selectedSectionId?: string | null;
  selectedElement?: BuilderElementSelection | null;
  inlineEdit?: boolean;
  /** Force desktop/tablet/phone layout while editing in the builder. */
  editDevice?: import("@/lib/create/builder-device").BuilderDevice;
  onSelectSection?: (sectionId: string) => void;
  onSelectElement?: (selection: BuilderElementSelection) => void;
  onSpatialChange?: (id: string, box: import("@/lib/creative-core").SpatialBox) => Promise<unknown>;
  onPatchSection?: (sectionId: string, patch: Record<string, unknown>) => void;
  onMoveFreeTextBlock?: (sectionId: string, blockId: string, x: number, y: number) => void;
  /** Switch the builder preview to another site page (keeps you in the editor). */
  onNavigatePage?: (slug: string) => void;
  /** In editor mode, clicking site navigation opens its inspector instead of leaving the editor. */
  onEditNavigation?: () => void;
  onDuplicateSection?: (sectionId: string) => void;
  onDeleteSection?: (sectionId: string) => void;
  onMoveSection?: (sectionId: string, direction: "up" | "down") => void;
  /** B8: insert section after id (null = top of page). */
  onAddSectionAfter?: (type: string, afterSectionId: string | null) => void | Promise<void>;
};

const BUILDER_MOTION_VARIANTS: Record<string, { initial: { opacity?: number; x?: number; y?: number; scale?: number }; animate: { opacity?: number; x?: number; y?: number; scale?: number } }> = {
  fade: { initial: { opacity: 0 }, animate: { opacity: 1 } },
  "fade-up": { initial: { opacity: 0, y: 24 }, animate: { opacity: 1, y: 0 } },
  "slide-left": { initial: { opacity: 0, x: 36 }, animate: { opacity: 1, x: 0 } },
  "slide-right": { initial: { opacity: 0, x: -36 }, animate: { opacity: 1, x: 0 } },
  scale: { initial: { opacity: 0, scale: 0.97 }, animate: { opacity: 1, scale: 1 } },
};

const SECTION_PAD_MAP: Record<string, string> = {
  tight: "1rem",
  normal: "3.5rem",
  spacious: "6rem",
  open: "10rem",
};

/** Stable event dispatch lets unchanged sections retain their React tree without retaining stale editor closures. */
function useStableRendererEditor(editor: SiteRendererEditor | undefined): SiteRendererEditor | undefined {
  const latest = useRef(editor);
  useLayoutEffect(() => { latest.current = editor; }, [editor]);
  const callbacks = useMemo(() => ({
    onSpatialChange: (id: string, box: import("@/lib/creative-core").SpatialBox) => Promise.resolve(latest.current?.onSpatialChange?.(id, box)),
    onSelectSection: (id: string) => latest.current?.onSelectSection?.(id),
    onSelectElement: (selection: BuilderElementSelection) => latest.current?.onSelectElement?.(selection),
    onEditNavigation: () => latest.current?.onEditNavigation?.(),
    onPatchSection: (id: string, patch: Record<string, unknown>) => latest.current?.onPatchSection?.(id, patch),
    onMoveFreeTextBlock: (id: string, blockId: string, x: number, y: number) => latest.current?.onMoveFreeTextBlock?.(id, blockId, x, y),
    onNavigatePage: (slug: string) => latest.current?.onNavigatePage?.(slug),
    onDuplicateSection: (id: string) => latest.current?.onDuplicateSection?.(id),
    onDeleteSection: (id: string) => latest.current?.onDeleteSection?.(id),
    onMoveSection: (id: string, direction: "up" | "down") => latest.current?.onMoveSection?.(id, direction),
    onAddSectionAfter: (type: string, id: string | null) => latest.current?.onAddSectionAfter?.(type, id),
  }), []);
  const present = Boolean(editor);
  const selectedSectionId = editor?.selectedSectionId;
  const selectedElement = editor?.selectedElement;
  const elementSelect = Boolean(editor?.onSelectElement);
  const editNavigation = Boolean(editor?.onEditNavigation);
  const inlineEdit = editor?.inlineEdit;
  const editDevice = editor?.editDevice;
  const spatial = Boolean(editor?.onSpatialChange);
  const select = Boolean(editor?.onSelectSection), patch = Boolean(editor?.onPatchSection);
  const freeText = Boolean(editor?.onMoveFreeTextBlock), navigate = Boolean(editor?.onNavigatePage);
  const duplicate = Boolean(editor?.onDuplicateSection), remove = Boolean(editor?.onDeleteSection);
  const move = Boolean(editor?.onMoveSection), add = Boolean(editor?.onAddSectionAfter);
  return useMemo(() => present ? {
    selectedSectionId, selectedElement, inlineEdit, editDevice,
    onSelectElement: elementSelect ? callbacks.onSelectElement : undefined,
    onEditNavigation: editNavigation ? callbacks.onEditNavigation : undefined,
    onSpatialChange: spatial ? callbacks.onSpatialChange : undefined,
    onSelectSection: select ? callbacks.onSelectSection : undefined,
    onPatchSection: patch ? callbacks.onPatchSection : undefined,
    onMoveFreeTextBlock: freeText ? callbacks.onMoveFreeTextBlock : undefined,
    onNavigatePage: navigate ? callbacks.onNavigatePage : undefined,
    onDuplicateSection: duplicate ? callbacks.onDuplicateSection : undefined,
    onDeleteSection: remove ? callbacks.onDeleteSection : undefined,
    onMoveSection: move ? callbacks.onMoveSection : undefined,
    onAddSectionAfter: add ? callbacks.onAddSectionAfter : undefined,
  } : undefined, [present, selectedSectionId, selectedElement, elementSelect, editNavigation, inlineEdit, editDevice, spatial, select, patch, freeText, navigate, duplicate, remove, move, add, callbacks]);
}

/** Published pages whose section order differs by device need an order-based layout. */
function DeviceFlow({ reorders, children }: { reorders: boolean; children: ReactNode }) {
  return reorders ? <div className="kebu-device-flow">{children}</div> : <>{children}</>;
}

function wrapEditorSection(
  sectionId: string | undefined,
  editor: SiteRendererEditor | undefined,
  children: ReactNode,
  sectionType?: string,
  /** Only fill the viewport when this is the sole section — otherwise the page must grow/scroll. */
  fillViewport = false,
  sectionPaddingY?: string,
  /** Scroll-entrance preset ("fade-up" / "fade-in" / ...) — only set when theme.motion === "expressive". */
  motionPreset?: string,
  /** Structured declarative motion spec (Phase 3B). Takes precedence over motionPreset. */
  motionSpec?: SectionMotion,
  presentation?: { minHeightPx?: number; maxWidthPx?: number; marginTopPx?: number; marginBottomPx?: number; overflow?: string; builderMotion?: { preset?: string; durationMs?: number; delayMs?: number } },
): ReactNode {
  const ownMotion = presentation?.builderMotion?.preset;
  const effectiveMotion = ownMotion && ownMotion !== "none" ? ownMotion : motionPreset;
  const variant = effectiveMotion ? BUILDER_MOTION_VARIANTS[effectiveMotion] : undefined;
  const presentationStyle: React.CSSProperties = {
    minHeight: presentation?.minHeightPx ? `${presentation.minHeightPx}px` : undefined,
    maxWidth: presentation?.maxWidthPx ? `${presentation.maxWidthPx}px` : undefined,
    marginLeft: presentation?.maxWidthPx ? "auto" : undefined,
    marginRight: presentation?.maxWidthPx ? "auto" : undefined,
    marginTop: presentation?.marginTopPx ? `${presentation.marginTopPx}px` : undefined,
    marginBottom: presentation?.marginBottomPx ? `${presentation.marginBottomPx}px` : undefined,
    overflow: presentation?.overflow as React.CSSProperties["overflow"],
  };
  const padStyle =
    sectionPaddingY && SECTION_PAD_MAP[sectionPaddingY]
      ? ({ "--kebu-section-pad": SECTION_PAD_MAP[sectionPaddingY] } as React.CSSProperties)
      : {};
  const motionSpecAttr = motionSpec ? JSON.stringify(motionSpec) : undefined;
  const hasMotion = Boolean(motionPreset || motionSpec);

  if (!editor || !sectionId) {
    if (motionSpec) {
      return (
        <div
          className="kebu-entrance"
          data-motion={motionPreset || undefined}
          data-motion-spec={motionSpecAttr}
          style={padStyle}
        >
          {children}
        </div>
      );
    }
    if (variant) {
      return (
        <fx.div
          initial={variant.initial}
          whileInView={variant.animate}
          viewport={{ once: true, amount: 0.12 }}
          transition={{ duration: (presentation?.builderMotion?.durationMs ?? 500) / 1000, delay: (presentation?.builderMotion?.delayMs ?? 0) / 1000 }}
          style={{ ...presentationStyle, ...padStyle }}
        >
          {children}
        </fx.div>
      );
    }
    return Object.keys(presentationStyle).some((key) => presentationStyle[key as keyof React.CSSProperties] !== undefined) || Object.keys(padStyle).length
      ? <div style={{ ...presentationStyle, ...padStyle }}>{children}</div>
      : children;
  }
  const selected = editor.selectedSectionId === sectionId;
  const structural = sectionType ? STRUCTURAL_SECTION_TYPES.has(sectionType) : false;
  const showToolbar = Boolean(
    editor.onDuplicateSection || editor.onDeleteSection || editor.onMoveSection,
  ) && (!structural || !fillViewport);
  const padVar = sectionPaddingY ? SECTION_PAD_MAP[sectionPaddingY] : undefined;
  return (
    <div
      data-section-id={sectionId}
      data-motion={motionPreset || undefined}
      data-motion-spec={motionSpecAttr}
      onClick={(e) => {
        e.stopPropagation();
        editor.onSelectSection?.(sectionId);
      }}
      className={`group relative ${hasMotion ? "kebu-entrance" : ""} ${fillViewport ? "flex h-full min-h-0 flex-1 flex-col" : ""} ${selected ? "outline outline-2 outline-[#2C6ECB] outline-offset-[-1px] z-10" : "hover:outline hover:outline-1 hover:outline-[#2C6ECB]/50"}`}
      style={{ cursor: "pointer", ...presentationStyle, ...(padVar ? { "--kebu-section-pad": padVar } as React.CSSProperties : {}) }}
    >
      {selected && sectionType ? (
        <div
          className="absolute -left-px top-0 z-40 flex items-center gap-1 rounded-br-md px-2 py-0.5 text-[10px] font-semibold tracking-tight text-white shadow-sm"
          style={{ background: "#111111" }}
        >
          <span aria-hidden className="opacity-80">
            ▦
          </span>
          {labelForSectionType(sectionType)}
        </div>
      ) : null}
      {showToolbar ? (
        <div
          className={`absolute right-2 top-2 z-40 flex flex-wrap gap-1 ${selected ? "opacity-100" : "opacity-0 group-hover:opacity-100"} pointer-events-auto`}
          onClick={(e) => e.stopPropagation()}
        >
          {editor.onMoveSection ? (
            <>
              <button
                type="button"
                aria-label="Move section up"
                className="min-h-7 rounded-lg border border-black/10 bg-white/95 px-2 text-[10px] font-bold text-black shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-[#FF6A00]"
                onClick={() => editor.onMoveSection?.(sectionId, "up")}
              >
                ↑
              </button>
              <button
                type="button"
                aria-label="Move section down"
                className="min-h-7 rounded-lg border border-black/10 bg-white/95 px-2 text-[10px] font-bold text-black shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-[#FF6A00]"
                onClick={() => editor.onMoveSection?.(sectionId, "down")}
              >
                ↓
              </button>
            </>
          ) : null}
          {editor.onDuplicateSection ? (
            <button
              type="button"
              aria-label="Duplicate section"
              className="min-h-7 rounded-lg border border-black/10 bg-white/95 px-2 text-[10px] font-bold text-black shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-[#FF6A00]"
              onClick={() => editor.onDuplicateSection?.(sectionId)}
            >
              Duplicate
            </button>
          ) : null}
          {editor.onDeleteSection ? (
            <button
              type="button"
              aria-label="Remove section"
              className="rounded-md bg-white/95 px-1.5 py-0.5 text-[10px] font-bold text-red-600 shadow"
              onClick={() => editor.onDeleteSection?.(sectionId)}
            >
              Remove
            </button>
          ) : null}
        </div>
      ) : null}
      {children}
      {selected && editor.onPatchSection && !structural ? (
        <button
          type="button"
          aria-label="Resize section height"
          title="Drag to resize section"
          className="absolute bottom-0 left-1/2 z-40 flex h-5 w-24 -translate-x-1/2 translate-y-1/2 cursor-ns-resize items-center justify-center rounded-full border border-[#FF6A00]/35 bg-white shadow-md outline-none focus-visible:ring-2 focus-visible:ring-[#FF6A00]"
          onPointerDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
            const handle = event.currentTarget;
            handle.setPointerCapture(event.pointerId);
            const sectionNode = handle.parentElement;
            const startY = event.clientY;
            const startHeight = sectionNode?.getBoundingClientRect().height ?? 0;
            const onMove = (move: PointerEvent) => {
              if (sectionNode) sectionNode.style.minHeight = `${Math.max(0, startHeight + move.clientY - startY)}px`;
            };
            const onUp = (up: PointerEvent) => {
              handle.releasePointerCapture(up.pointerId);
              handle.removeEventListener("pointermove", onMove);
              handle.removeEventListener("pointerup", onUp);
              const next = Math.round(Math.max(0, startHeight + up.clientY - startY));
              editor.onPatchSection?.(sectionId, { minHeightPx: Math.min(4000, next) });
            };
            handle.addEventListener("pointermove", onMove);
            handle.addEventListener("pointerup", onUp, { once: true });
          }}
        >
          <span aria-hidden className="h-0.5 w-8 rounded-full bg-[#FF6A00]" />
          <span className="sr-only">Resize section</span>
        </button>
      ) : null}
    </div>
  );
}

function EditableText({
  value,
  tag: Tag = "span",
  className,
  style,
  editor,
  onChange,
}: {
  value: string;
  tag?: "span" | "h1" | "h2" | "p";
  className?: string;
  style?: CSSProperties;
  editor?: SiteRendererEditor;
  onChange?: (next: string) => void;
}) {
  if (!editor?.inlineEdit || !onChange) {
    return (
      <Tag className={className} style={style}>
        {value}
      </Tag>
    );
  }
  return (
    <Tag
      className={`${className ?? ""} outline-none focus:ring-1 focus:ring-[#FF5500]/60 rounded-sm`}
      style={{ ...style, cursor: "text" }}
      contentEditable
      suppressContentEditableWarning
      onPointerDown={(e) => {
        // Let parent handle drag unless user is clearly editing (double-click / focus)
        if (document.activeElement !== e.currentTarget) {
          /* bubble to parent for drag */
        } else {
          e.stopPropagation();
        }
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        e.currentTarget.focus();
      }}
      onBlur={(e) => onChange(e.currentTarget.textContent ?? "")}
      onClick={(e) => e.stopPropagation()}
    >
      {value}
    </Tag>
  );
}

function findEmailPopup(
  definition: WebsiteDefinition,
): { sectionId?: string; props: EmailPopupProps } | null {
  for (const p of definition.pages) {
    for (const s of p.sections) {
      if (s.type === "email-popup" && !(s.props as { hidden?: boolean }).hidden) {
        return { sectionId: s.id, props: s.props as EmailPopupProps };
      }
    }
  }
  return null;
}

function findMotionHeroProps(definition: WebsiteDefinition): LegallyBlondeHeroProps | null {
  for (const p of definition.pages) {
    for (const s of p.sections) {
      if (s.type === "legally-blonde-hero") {
        return s.props as LegallyBlondeHeroProps;
      }
    }
  }
  return null;
}

/** Drag handle for resizing the nav bar height in editor mode. */
function NavResizeHandle({ currentScale, onPatch }: { currentScale: number; onPatch: (s: number) => void }) {
  return (
    <div
      className="absolute bottom-0 left-0 right-0 z-50 flex cursor-ns-resize items-center justify-center opacity-0 hover:opacity-100 transition-opacity"
      style={{ height: 10, background: "rgba(44,110,203,0.3)" }}
      title="Drag to resize nav bar height"
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const startY = e.clientY;
        const base = currentScale;
        function onMove(ev: MouseEvent) {
          const delta = ev.clientY - startY;
          onPatch(Math.min(2.2, Math.max(0.7, base + delta / 80)));
        }
        function onUp() {
          window.removeEventListener("mousemove", onMove);
          window.removeEventListener("mouseup", onUp);
        }
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", onUp);
      }}
    >
      <div className="h-0.5 w-10 rounded-full" style={{ background: "#2C6ECB" }} />
    </div>
  );
}

/** Site navigation — hamburger drawer on mobile, top bar or side nav on desktop, or always-hamburger mode. */
function SiteNav({
  brand,
  brandEl,
  links,
  navBg,
  navColor,
  stickyClass,
  padY,
  padX,
  fontPx,
  gap,
  maxWidth,
  logoAlign,
  layout,
  navScale,
  resolveHref,
  onNavigate,
  onNavResize,
  fontFamily,
  fontWeight,
}: {
  brand: string;
  brandEl: ReactNode;
  links: { label: string; href: string; children?: { label: string; href: string; grandchildren?: { label: string; href: string }[] }[] }[];
  navBg: string | undefined;
  navColor: string;
  stickyClass: string;
  padY: number;
  padX: number;
  fontPx: number;
  gap: number;
  maxWidth: string | undefined;
  logoAlign: "left" | "center" | "right";
  layout?: "top" | "side" | "hamburger";
  /** Current scale value, passed so the drag handle can compute correctly. */
  navScale?: number;
  resolveHref: (h: string) => string;
  onNavigate?: (slug: string) => void;
  /** Editor-only: callback for nav drag-resize handle at bottom of bar. */
  onNavResize?: (newScale: number) => void;
  fontFamily?: string;
  fontWeight?: number;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const hamburgerRef = useRef<HTMLButtonElement | null>(null);

  // Escape closes the mobile drawer; focus returns to the hamburger button.
  useEffect(() => {
    if (!drawerOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setDrawerOpen(false);
        hamburgerRef.current?.focus({ preventScroll: true });
      }
    }
    document.addEventListener("keydown", onKey, true);
    // Move focus into the drawer so screen-reader/keyboard users can navigate it.
    const firstFocusable = drawerRef.current?.querySelector<HTMLElement>(
      'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    firstFocusable?.focus({ preventScroll: true });
    return () => document.removeEventListener("keydown", onKey, true);
  }, [drawerOpen]);

  function slugFromHref(href: string): string | null {
    const h = (href || "").trim();
    if (!h || h === "#" || h.startsWith("#") || h.startsWith("http") || h.startsWith("//") || h.startsWith("mailto:") || h.startsWith("tel:")) return null;
    const cleaned = h.replace(/^\//, "").split(/[?#]/)[0] ?? "";
    return cleaned || "home";
  }

  function handleNav(href: string) {
    const slug = slugFromHref(href);
    if (onNavigate && slug) {
      onNavigate(slug);
    }
    setDrawerOpen(false);
    setOpenGroup(null);
  }

  const logoJustify = logoAlign === "center" ? "justify-center" : logoAlign === "right" ? "justify-end" : "justify-start";

  /* Desktop link renderer */
  function renderDesktopLink(l: { label: string; href: string; children?: { label: string; href: string; grandchildren?: { label: string; href: string }[] }[] }) {
    const hasChildren = l.children && l.children.length > 0;
    if (!hasChildren) {
      const slug = slugFromHref(l.href);
      return onNavigate && slug ? (
        <button
          key={l.label}
          type="button"
          onClick={() => handleNav(l.href)}
          className="kebu-nav-link"
          style={{ fontSize: fontPx, fontFamily: fontFamily ? cssFontStack(fontFamily) : undefined, fontWeight }}
        >
          {l.label}
        </button>
      ) : (
        <a key={l.label} href={resolveHref(l.href)} className="kebu-nav-link" style={{ fontSize: fontPx, fontFamily: fontFamily ? cssFontStack(fontFamily) : undefined, fontWeight }}>
          {l.label}
        </a>
      );
    }
    const groupOpen = openGroup === l.label;
    return (
      <div key={l.label} className="relative">
        <button
          type="button"
          onClick={() => {
            // Mutually exclusive with the mobile drawer: opening a dropdown should never leave the
            // drawer open underneath it (see kebu-z-layers.ts for why both being open was a real risk).
            setDrawerOpen(false);
            setOpenGroup(groupOpen ? null : l.label);
          }}
          className="kebu-nav-link flex items-center gap-1"
          style={{ fontSize: fontPx, fontFamily: fontFamily ? cssFontStack(fontFamily) : undefined, fontWeight }}
        >
          {l.label}
          <span aria-hidden style={{ fontSize: "0.65em", opacity: 0.6, transform: groupOpen ? "rotate(180deg)" : "none", transition: "transform 0.15s", display: "inline-block" }}>▾</span>
        </button>
        {groupOpen && (
          <>
            <div className="fixed inset-0" style={{ zIndex: Z_LAYERS.dropdownBackdrop }} onClick={() => setOpenGroup(null)} aria-hidden />
            <div
              className="absolute left-0 top-full mt-1 overflow-hidden rounded-xl shadow-xl"
              style={{
                zIndex: Z_LAYERS.dropdownPanel,
                background: navBg || "#000",
                border: "1px solid rgba(255,255,255,0.12)",
                minWidth: l.children!.length > 4 ? 240 : 180,
              }}
            >
              {l.children!.length > 4 ? (
                /* Mega nav grid for 5+ children */
                <div className="grid grid-cols-2 gap-0">
                  {l.children!.map((child) => {
                    const cslug = slugFromHref(child.href);
                    const cls = "kebu-nav-dropdown-item text-left";
                    const childLink = onNavigate && cslug ? (
                      <button type="button" onClick={() => handleNav(child.href)} className={cls} style={{ color: navColor }}>{child.label}</button>
                    ) : (
                      <a href={resolveHref(child.href)} onClick={() => setOpenGroup(null)} className={cls} style={{ color: navColor }}>{child.label}</a>
                    );
                    return <div key={child.label} className="flex flex-col">{childLink}{child.grandchildren?.map((grand) => {
                      const gslug = slugFromHref(grand.href);
                      return onNavigate && gslug
                        ? <button key={grand.label} type="button" onClick={() => handleNav(grand.href)} className="px-4 py-1.5 text-left text-[0.85em] opacity-70" style={{ color: navColor }}>{grand.label}</button>
                        : <a key={grand.label} href={resolveHref(grand.href)} onClick={() => setOpenGroup(null)} className="px-4 py-1.5 text-[0.85em] opacity-70" style={{ color: navColor }}>{grand.label}</a>;
                    })}</div>;
                  })}
                </div>
              ) : (
                /* Standard dropdown list for 1–4 children */
                <div className="flex flex-col">
                  {l.children!.map((child) => {
                    const cslug = slugFromHref(child.href);
                    const cls = "kebu-nav-dropdown-item text-left";
                    const childLink = onNavigate && cslug ? (
                      <button type="button" onClick={() => handleNav(child.href)} className={cls} style={{ color: navColor }}>{child.label}</button>
                    ) : (
                      <a href={resolveHref(child.href)} onClick={() => setOpenGroup(null)} className={cls} style={{ color: navColor }}>{child.label}</a>
                    );
                    return <div key={child.label} className="flex flex-col">{childLink}{child.grandchildren?.map((grand) => {
                      const gslug = slugFromHref(grand.href);
                      return onNavigate && gslug
                        ? <button key={grand.label} type="button" onClick={() => handleNav(grand.href)} className="px-4 py-1.5 text-left text-[0.85em] opacity-70" style={{ color: navColor }}>{grand.label}</button>
                        : <a key={grand.label} href={resolveHref(grand.href)} onClick={() => setOpenGroup(null)} className="px-4 py-1.5 text-[0.85em] opacity-70" style={{ color: navColor }}>{grand.label}</a>;
                    })}</div>;
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    );
  }

  /* Mobile drawer link renderer */
  function renderDrawerLink(l: { label: string; href: string; children?: { label: string; href: string; grandchildren?: { label: string; href: string }[] }[] }) {
    const hasChildren = l.children && l.children.length > 0;
    if (!hasChildren) {
      const slug = slugFromHref(l.href);
      return onNavigate && slug ? (
        <button
          key={l.label}
          type="button"
          onClick={() => handleNav(l.href)}
          className="kebu-nav-drawer-link"
        >
          {l.label}
        </button>
      ) : (
        <a key={l.label} href={resolveHref(l.href)} onClick={() => setDrawerOpen(false)} className="kebu-nav-drawer-link">
          {l.label}
        </a>
      );
    }
    const groupOpen = openGroup === l.label;
    return (
      <div key={l.label}>
        <button
          type="button"
          onClick={() => setOpenGroup(groupOpen ? null : l.label)}
          className="kebu-nav-drawer-link flex w-full items-center justify-between"
        >
          {l.label}
          <span aria-hidden style={{ fontSize: "0.75em", opacity: 0.6, transform: groupOpen ? "rotate(180deg)" : "none", transition: "transform 0.18s", display: "inline-block" }}>▾</span>
        </button>
        {groupOpen && (
          <div className="kebu-nav-drawer-children">
            {l.children!.map((child) => {
              const cslug = slugFromHref(child.href);
              const childLink = onNavigate && cslug ? (
                <button type="button" onClick={() => handleNav(child.href)} className="kebu-nav-drawer-child">{child.label}</button>
              ) : (
                <a href={resolveHref(child.href)} onClick={() => setDrawerOpen(false)} className="kebu-nav-drawer-child">{child.label}</a>
              );
              return <div key={child.label} className="flex flex-col">{childLink}{child.grandchildren?.map((grand) => {
                const gslug = slugFromHref(grand.href);
                return onNavigate && gslug
                  ? <button key={grand.label} type="button" onClick={() => handleNav(grand.href)} className="kebu-nav-drawer-child pl-8 text-[0.9em] opacity-70">{grand.label}</button>
                  : <a key={grand.label} href={resolveHref(grand.href)} onClick={() => setDrawerOpen(false)} className="kebu-nav-drawer-child pl-8 text-[0.9em] opacity-70">{grand.label}</a>;
              })}</div>;
            })}
          </div>
        )}
      </div>
    );
  }

  const alwaysHamburger = layout === "hamburger";

  return (
    <header
      className={`kebu-site-nav relative ${stickyClass}`}
      style={{
        background: navBg,
        color: navColor,
        paddingTop: padY,
        paddingBottom: padY,
        paddingLeft: padX,
        paddingRight: padX,
      }}
    >
      <div
        className="mx-auto flex w-full items-center justify-between"
        style={{ maxWidth }}
      >
        {/* Brand */}
        <div className={`flex shrink-0 ${logoAlign === "center" ? "absolute left-1/2 -translate-x-1/2" : ""}`}>
          {brandEl}
        </div>

        {/* Desktop links — hidden on mobile, also hidden in hamburger-only layout */}
        {!alwaysHamburger && (
          <nav
            className="kebu-site-nav__links hidden items-center sm:flex"
            style={{ gap, fontSize: fontPx, marginLeft: logoAlign === "left" ? "auto" : undefined }}
            aria-label="Site navigation"
          >
            {links.map((l) => renderDesktopLink(l))}
          </nav>
        )}

        {/* Hamburger — mobile only by default; all sizes in hamburger layout */}
        {links.length > 0 && (
          <button
            ref={hamburgerRef}
            type="button"
            onClick={() => { setDrawerOpen((v) => !v); setOpenGroup(null); }}
            className={`kebu-nav-hamburger ${alwaysHamburger ? "" : "sm:hidden"}`}
            aria-label={drawerOpen ? "Close menu" : "Open menu"}
            aria-expanded={drawerOpen}
            aria-controls="kebu-nav-drawer"
            style={{ color: navColor }}
          >
            {drawerOpen ? (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
            ) : (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 6h16M4 12h16M4 18h12"/></svg>
            )}
          </button>
        )}
      </div>

      {/* Drawer — mobile only by default; all sizes in hamburger layout */}
      {drawerOpen && (
        <>
          <div
            className={`fixed inset-0 ${alwaysHamburger ? "" : "sm:hidden"}`}
            style={{ background: "rgba(0,0,0,0.35)", zIndex: Z_LAYERS.drawerBackdrop }}
            onClick={() => { setDrawerOpen(false); hamburgerRef.current?.focus({ preventScroll: true }); }}
            aria-hidden="true"
          />
          <div
            ref={drawerRef}
            id="kebu-nav-drawer"
            role="dialog"
            aria-modal="true"
            aria-label={`${brand} navigation`}
            className={`kebu-nav-drawer ${alwaysHamburger ? "" : "sm:hidden"}`}
            style={{ background: navBg || "#000", color: navColor, borderTop: "1px solid rgba(255,255,255,0.1)" }}
          >
            {links.map((l) => renderDrawerLink(l))}
          </div>
        </>
      )}

      {/* Editor-only drag-to-resize handle at the bottom edge */}
      {onNavResize ? (
        <NavResizeHandle currentScale={navScale ?? 1} onPatch={onNavResize} />
      ) : null}
    </header>
  );
}

type QuizStepDef = { id: string; question: string; options: string[]; icon?: string };

/**
 * Real, working multi-step quiz: pick an answer per step, then hand the full set of answers to
 * WhatsApp as a pre-filled message. Progress bar + back navigation, step transitions animate only
 * when `motionExpressive` is set (theme.motion === "expressive").
 */
function QuizSection({
  heading,
  subheading,
  ctaLabel,
  steps,
  whatsappPhone,
  whatsappIntro,
  fontDisplay,
  motionExpressive,
}: {
  heading: string;
  subheading: string;
  ctaLabel: string;
  steps: QuizStepDef[];
  whatsappPhone: string;
  whatsappIntro: string;
  fontDisplay: string;
  motionExpressive: boolean;
}) {
  const [stepIndex, setStepIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});

  if (steps.length === 0) return null;

  const total = steps.length;
  const isDone = stepIndex >= total;
  const current = !isDone ? steps[stepIndex] : null;

  function choose(option: string) {
    if (!current) return;
    setAnswers((prev) => ({ ...prev, [current.id]: option }));
    setStepIndex((i) => i + 1);
  }

  function reset() {
    setStepIndex(0);
    setAnswers({});
  }

  const message = [
    whatsappIntro,
    ...steps.map((s) => `${s.question} → ${answers[s.id] ?? "(skipped)"}`),
  ].join("\n");
  const waHref = whatsAppOrderHref(whatsappPhone, message);
  const progressPct = Math.round((Math.min(stepIndex, total) / total) * 100);

  const stepContent = isDone ? (
    <div className="text-center">
      <p className="text-lg font-bold">All done.</p>
      <p className="mt-2 text-sm opacity-70">Tap below to send your answers and get a real reply.</p>
      <a
        href={waHref}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-6 inline-block rounded-full px-6 py-3 text-sm font-bold text-white"
        style={{ background: "var(--kebu-accent)" }}
      >
        {ctaLabel}
      </a>
      <button
        type="button"
        onClick={reset}
        className="mt-4 block w-full text-center text-xs underline opacity-60"
      >
        Start over
      </button>
    </div>
  ) : current ? (
    <div>
      <p className="text-xs font-bold uppercase tracking-wider opacity-50">
        Step {stepIndex + 1} of {total}
      </p>
      <p className="mt-2 text-xl font-bold" style={{ fontFamily: cssFontStack(fontDisplay) }}>
        {current.icon ? <span className="mr-2">{current.icon}</span> : null}
        {current.question}
      </p>
      <div className="mt-5 flex flex-col gap-2">
        {current.options.map((opt) => (
          <button
            key={opt}
            type="button"
            onClick={() => choose(opt)}
            className="rounded-xl border px-4 py-3 text-left text-sm font-semibold transition-colors hover:border-[var(--kebu-accent)] hover:bg-[var(--kebu-accent)] hover:text-white"
            style={{ borderColor: "rgba(0,0,0,0.15)" }}
          >
            {opt}
          </button>
        ))}
      </div>
      {stepIndex > 0 ? (
        <button
          type="button"
          onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
          className="mt-4 text-xs underline opacity-60"
        >
          ← Back
        </button>
      ) : null}
    </div>
  ) : null;

  return (
    <section className="kebu-section mx-auto max-w-xl px-5 py-16">
      {heading ? (
        <h2
          className="text-center text-2xl font-bold"
          style={{ fontFamily: cssFontStack(fontDisplay) }}
        >
          {heading}
        </h2>
      ) : null}
      {subheading ? <p className="mt-2 text-center text-sm opacity-70">{subheading}</p> : null}
      <div className="mt-5 h-1 w-full overflow-hidden rounded-full bg-black/10">
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{ width: `${progressPct}%`, background: "var(--kebu-accent)" }}
        />
      </div>
      <div className="mt-8 rounded-2xl border p-6" style={{ borderColor: "rgba(0,0,0,0.1)" }}>
        {motionExpressive ? (
          <AnimatePresence mode="wait">
            <fx.div
              key={isDone ? "done" : current?.id}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -14 }}
              transition={{ duration: 0.3, ease: "easeOut" }}
            >
              {stepContent}
            </fx.div>
          </AnimatePresence>
        ) : (
          stepContent
        )}
      </div>
    </section>
  );
}

/** Public/preview renderer — approved section types only. */
type LegacySectionViewProps = {
  section: WebsiteDefinition["pages"][number]["sections"][number] & ComposableSection;
  sectionId: string;
  fillViewport: boolean;
  device: BuilderDevice;
  editor?: SiteRendererEditor;
  theme: WebsiteDefinition["theme"];
  themeKey: string;
  commerceKey: string;
  siteBase: string;
  projectId?: string;
  liveSubdomain?: string;
  mode: "live" | "preview";
  activeSlug: string;
  motionExpressive: boolean;
  dataMode: DataMode;
  merchantPhone: ReturnType<typeof resolveMerchantWhatsApp>;
  shopCommerce: ReturnType<typeof mergeSiteCommerce>;
  paymentLabels: string[];
  siteTitle: string;
  /** Live-only (undefined in the editor): owner-story sections read sibling pages. */
  definition?: WebsiteDefinition;
};

// Adapter-created theme/commerce objects use canonical keys computed once by
// the parent, so unchanged sections need only constant-time comparisons.
const SECTION_MEMO_FIELDS = [
  "section", "sectionId", "fillViewport", "device", "editor", "themeKey", "commerceKey", "siteTitle",
  "siteBase", "projectId", "liveSubdomain", "mode", "activeSlug", "motionExpressive", "dataMode", "merchantPhone", "definition",
] as const satisfies readonly (keyof LegacySectionViewProps)[];

const LegacySectionView = memo(function LegacySectionView({
  section, sectionId, fillViewport, device, editor, theme, siteBase, projectId,
  liveSubdomain, mode, activeSlug, motionExpressive, dataMode, merchantPhone, shopCommerce, paymentLabels, siteTitle, definition,
}: LegacySectionViewProps) {
  const mayEditorial = projectId === mayProject && !editor && activeSlug !== "home";
  const key = sectionId;
  const anchor = sectionAnchor(section);
        const sectionPaddingY = String((section.props as Record<string, unknown>)?.sectionPaddingY ?? "normal");
        const motionPreset = motionExpressive ? ENTRANCE_MOTION[section.type] : undefined;
        // Phase 3B: structured motion spec overrides the preset when present
        const sectionMotionSpec = (section as unknown as { motion?: SectionMotion }).motion ?? undefined;
        const wrap = (node: ReactNode) => {
          const editorialTypes = ["text", "free-text", "gallery", "image", "split", "maylecor-music", "video", "audio", "blog-list", "events", "contact", "form", "newsletter", "products", "hero", "editorial-hero", "features", "category-tiles"];
          const content = mayEditorial && editorialTypes.includes(section.type) ? (
            <div className="ml-editorial-sheet" data-content={section.type}>
              <div className="ml-editorial-sheet-content">{node}</div>
            </div>
          ) : node;
          return wrapEditorSection(sectionId, editor, content, section.type, fillViewport, sectionPaddingY, motionPreset, sectionMotionSpec, section.props as unknown as Parameters<typeof wrapEditorSection>[8]);
        };
        const _ep = mergeDeviceAwareSectionProps(section.props as Record<string, unknown>, device);
        const sectionEl = (() => {
        if(mayEditorial && definition){
          const p=section.props as Record<string,unknown>;
          const content=String(p.body||p.subheading||"");
          if(activeSlug==="shop"){
            if(section.type==="whatsapp"&&p.phone==="+221770000000")return null;
            if(section.type==="text"&&content.includes("later Kebu slice"))return null;
            if(section.type==="products"&&Array.isArray(p.items)&&p.items.map(x=>x.name).join("|")==="May Lecor — Digital Album|Tour T-shirt|Signed poster"&&definition.pages.find(candidate=>candidate.slug===activeSlug)?.sections.some(s=>s.props.phone==="+221770000000"))return <div className="may-note"><h2>Release notices</h2><p>Join May’s list for the next collection.</p><a href={siteBase+"/music"}>Visit the listening room ↗</a></div>;
          }
          if(section.type==="text"&&activeSlug==="mays-world"&&content.includes("Kebu site editor"))return <nav className="may-note" aria-label="Explore May’s world">{["music","photos","videos","audio","maygazine","may-by-may"].map(slug=><a key={slug} href={siteBase+"/"+slug}>{definition.pages.find(p=>p.slug===slug)?.title||slug} ↗</a>)}</nav>;
          if(activeSlug==="audio"){
            if(section.type==="audio"&&!p.src&&p.title==="Add a podcast or voice note")return null;
            if(section.type==="text"&&content.includes("paste stream links"))return <div className="may-note"><h2>On SoundCloud</h2><a href="https://soundcloud.com/maylecor">Listen to May ↗</a><a href={siteBase+"/music"}>Explore Yaw Laa Taan →</a></div>;
          }
          if(activeSlug==="maygazine"){
            if(section.type==="text"&&content.includes("Add issues"))return <article className="may-note"><small>ISSUE 01　 /　 ART DIRECTION</small><h2>From still to screen</h2><p>The cover of Yaw Laa Taan frames May in red roses and gold. In the lyric cut, the gold moves from the title into the words of the song. Compare the two frames below.</p><a href={siteBase+"/music"}>The cover ↗</a><a href="https://ndaoan-house.genial-wasp-1417.chatgpt.site/#ch27">The lyric cut ↗</a></article>;
            if(section.type==="features"&&JSON.stringify(p.items).includes("edit this cover story"))return null;
          }
          if(activeSlug==="may-by-may"){
            if(section.type==="hero"&&content.includes("Add clips"))return null;
            if(section.type==="text"&&content.includes("cooking lane"))return <div className="may-note"><h2>In the kitchen with May</h2><p>Three ideas for the kitchen notebook, from a slow Sunday sauce to snacks for the road.</p><a href={siteBase+"/mays-world"}>May’s World ↗</a></div>;
          }
          if(activeSlug==="mayjor-good"){
            if(section.type==="text"&&content.includes("Full foundation site"))return <div className="may-note"><h2>For The Mayjor Good</h2><p>School supplies, food and care throughout a child’s day.</p><a href="/templates/maylecor/for-the-mayjor-good.html">Explore the programs ↗</a></div>;
            if(content.includes("Update donation links")||JSON.stringify(p.items||[]).includes("mayjorgood.kebu.africa"))return null;
          }
        }

        switch (section.type) {
          case "editorial-cover":
            return wrap(<EditorialCover {...section.props as unknown as ComponentProps<typeof EditorialCover>} siteBase={siteBase} onNavigatePage={editor?.onNavigatePage} />);
          case "crt-screen":
            return wrap(<CrtScreen {...section.props as unknown as ComponentProps<typeof CrtScreen>} siteBase={siteBase} onNavigatePage={editor?.onNavigatePage} />);
          case "direction-grid":
            return wrap(<DirectionGrid {...section.props as unknown as ComponentProps<typeof DirectionGrid>} siteBase={siteBase} onNavigatePage={editor?.onNavigatePage} />);
          case "maylecor-home":
            return wrap(
              <MaylecorHomeLayout
                key={key}
                props={section.props as MaylecorHomeProps}
                siteBase={siteBase}
                sectionId={sectionId}
                editor={editor}
              />,
            );
          case "maylecor-music":
            if (projectId === mayProject && !editor && Array.isArray(section.props.tracks) && !section.props.tracks.length) {
              return wrap(<MayListeningRoom base={siteBase} />);
            }
            return wrap(
              <MaylecorMusicLayout
                key={key}
                props={section.props as MaylecorMusicProps}
                siteBase={siteBase}
                sectionId={sectionId}
                editor={editor}
              />,
            );
          case "kdirection-home":
            // Was hardcoded to one literal projectId+sectionId (bypassing the Builder's own
            // prop-driven model and making the live K-Direction home uneditable, with the
            // editor showing a different design than visitors saw). KdirectionHomeLayout now
            // reads `props.layout === "flight"` itself — real, reusable, and editable.
            return wrap(
              <KdirectionHomeLayout
                key={key}
                props={section.props as KdirectionHomeProps}
                siteBase={siteBase}
                sectionId={sectionId}
                editor={editor}
                projectId={projectId}
              />,
            );
          case "kdirection-page":
            return wrap(
              <KdirectionPageLayout
                key={key}
                props={section.props as KdirectionPageProps}
                siteBase={siteBase}
                sectionId={sectionId}
                editor={editor}
                projectId={projectId}
              />,
            );
          case "ouest-house":
            return wrap(
              <OuestHouseLayout key={key} props={section.props as OuestHouseProps} sectionId={sectionId} editor={editor} />,
            );
          case "legally-blonde-hero": {
            const raw = section.props as Record<string, unknown>;
            const resolved = mergeDeviceAwareSectionProps(raw, device);
            return wrap(
              <LegallyBlondeHeroLayout definition={definition}
                key={key}
                props={resolved as LegallyBlondeHeroProps}
                responsiveSocialProps={!editor ? raw : undefined}
                contained={mode === "preview"}
                fillCanvas={fillViewport}
                sectionId={sectionId}
                editor={
                  editor
                    ? {
                        ...editor,
                        onPatchSection: (id, patch) => {
                          applyDeviceAwarePatch(editor.onPatchSection, id, raw, device, patch);
                        },
                      }
                    : undefined
                }
                projectId={projectId}
                siteBase={siteBase}
                pageSlug={activeSlug}
              />,
            );
          }
          case "navigation": {
            const raw = section.props as Record<string, unknown>;
            const p = {
              brand: String(readDeviceOverride(raw, device, "brand") ?? ""),
              links: (raw.links as { label: string; href: string; children?: { label: string; href: string; grandchildren?: { label: string; href: string }[] }[] }[] | undefined) ?? [],
              navScale: raw.navScale as number | undefined,
              navSize: raw.navSize as "compact" | "comfortable" | "large" | "fullscreen" | undefined,
              navLayout: raw.navLayout as "top" | "side" | "hamburger" | undefined,
              logoUrl: String(raw.logoUrl ?? ""),
              logoAlt: String(raw.logoAlt ?? raw.brand ?? ""),
              logoScale: Math.min(4, Math.max(0.5, Number(raw.logoScale ?? 1))),
              fontFamily: String(raw.fontFamily ?? ""),
              fontWeight: Number(raw.fontWeight ?? 700),
              logoAlign: (raw.logoAlign as "left" | "center" | "right" | undefined) ?? "left",
              navSticky: raw.navSticky !== false,
            };
            const patchNav = (patch: Record<string, unknown>) =>
              applyDeviceAwarePatch(editor?.onPatchSection, sectionId, raw, device, patch);
            const m = navChromeMetrics({ scale: p.navScale, size: p.navSize });
            const side = parseNavLayout(p.navLayout) === "side";
            const stickyClass = p.navSticky ? "sticky top-0 z-30" : "relative z-20";
            const resolveNavHref = (href: string) => {
              const h = (href || "").trim();
              if (!h || h === "#") return siteBase || "/";
              if (h.startsWith("http") || h.startsWith("#") || h.startsWith("mailto:")) return h;
              if (h.startsWith("/")) {
                const base = siteBase.replace(/\/$/, "");
                return base ? `${base}${h === "/" ? "" : h}` : h;
              }
              const base = siteBase.replace(/\/$/, "");
              return base ? `${base}/${h}` : `/${h}`;
            };
            const brandEl = p.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={p.logoUrl}
                alt={p.logoAlt || p.brand || "Site logo"}
                className="kebu-site-nav__logo block max-w-none object-contain"
                style={{
                  height: Math.max(24, Math.round(m.brandPx * 1.75 * p.logoScale)),
                  width: "auto",
                }}
              />
            ) : (
              <EditableText
                tag="span"
                className="kebu-site-nav__brand tracking-wide"
                style={{
                  fontSize: m.brandPx,
                  fontFamily: p.fontFamily ? cssFontStack(p.fontFamily) : undefined,
                  fontWeight: p.fontWeight,
                }}
                value={p.brand}
                editor={editor}
                onChange={(brand) => patchNav({ brand })}
              />
            );
            const navBg = String(theme.primary ?? "#000");
            const navIsLight = (() => {
              const hex = navBg.replace(/\s/g, "");
              if (hex.startsWith("#") && hex.length >= 7) {
                const r = parseInt(hex.slice(1, 3), 16);
                const g = parseInt(hex.slice(3, 5), 16);
                const b = parseInt(hex.slice(5, 7), 16);
                if ([r, g, b].every((n) => !Number.isNaN(n))) {
                  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.55;
                }
              }
              return false;
            })();
            const navColor = navIsLight ? String(theme.text ?? "#0A0A0A") : "#fff";

            if (side) {
              return wrap(
                <aside
                  key={key}
                  className={`kebu-site-nav kebu-site-nav--side flex flex-col shrink-0 self-stretch ${stickyClass}`}
                  style={{
                    background: navBg,
                    color: navColor,
                    width: m.sideWidth,
                    paddingTop: m.padY + 8,
                    paddingBottom: m.padY + 8,
                    paddingLeft: m.padX,
                    paddingRight: m.padX,
                    gap: Math.max(10, m.gap * 0.65),
                  }}
                >
                  {brandEl}
                  <nav className="kebu-site-nav__links flex flex-col" style={{ gap: Math.max(10, m.gap * 0.65), fontSize: m.fontPx }}>
                    {p.links.map((l) => {
                      const slug = l.href ? l.href.replace(/^\//, "").split(/[?#]/)[0] || "home" : null;
                      return editor?.onNavigatePage && slug ? (
                        <button key={l.label} type="button" onClick={() => editor.onNavigatePage?.(slug)} className="kebu-nav-link text-left" style={{ fontFamily: p.fontFamily ? cssFontStack(p.fontFamily) : undefined, fontWeight: p.fontWeight }}>
                          {l.label}
                        </button>
                      ) : (
                        <a key={l.label} href={resolveNavHref(l.href)} className="kebu-nav-link" style={{ fontFamily: p.fontFamily ? cssFontStack(p.fontFamily) : undefined, fontWeight: p.fontWeight }}>{l.label}</a>
                      );
                    })}
                  </nav>
                </aside>,
              );
            }

            return wrap(
              <SiteNav
                key={key}
                brand={p.brand}
                brandEl={brandEl}
                links={p.links}
                navBg={navBg}
                navColor={navColor}
                stickyClass={stickyClass}
                padY={m.padY}
                padX={m.padX}
                fontPx={m.fontPx}
                gap={m.gap}
                maxWidth={m.maxWidth}
                logoAlign={p.logoAlign}
                layout={p.navLayout}
                navScale={m.scale}
                resolveHref={resolveNavHref}
                onNavigate={editor?.onNavigatePage}
                fontFamily={p.fontFamily}
                fontWeight={p.fontWeight}
                onNavResize={
                  editor?.onPatchSection
                    ? (newScale) => patchNav({ navScale: newScale })
                    : undefined
                }
              />,
            );
          }
          case "hero": {
            const raw = normalizeLegacyHeroProps(section.props) as Record<string, unknown>;
            const p = {
              heading: String(readDeviceOverride(raw, device, "heading") ?? ""),
              subheading: String(readDeviceOverride(raw, device, "subheading") ?? ""),
              buttonLabel: String(readDeviceOverride(raw, device, "buttonLabel") ?? ""),
              buttonHref: String(raw.buttonHref ?? "#"),
              secondaryButtonLabel: String(readDeviceOverride(raw, device, "secondaryButtonLabel") ?? "").trim(),
              secondaryButtonHref: String(raw.secondaryButtonHref ?? "#"),
              align: readDeviceOverride(raw, device, "align") === "left" ? "left" : "center",
              background: raw.background as string | undefined,
              image: raw.image as string | undefined,
              overlayOpacity: (raw.overlayOpacity as number | undefined) ?? 0.42,
              height: resolveHeroHeight(raw.minHeight),
            };
            const patchHero = (patch: Record<string, unknown>) =>
              // Patch the stored props, not the legacy-normalized view.
              applyDeviceAwarePatch(editor?.onPatchSection, sectionId, section.props as Record<string, unknown>, device, patch);
            const hasImage = Boolean(p.image?.trim());
            const bg = p.background || theme.primary;
            const textColor = (() => {
              if (hasImage) return "#fff";
              const hex = String(bg || "").replace(/\s/g, "");
              if (hex.startsWith("#") && hex.length >= 7) {
                const r = parseInt(hex.slice(1, 3), 16);
                const g = parseInt(hex.slice(3, 5), 16);
                const b = parseInt(hex.slice(5, 7), 16);
                if ([r, g, b].every((n) => !Number.isNaN(n))) {
                  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
                  return luminance > 0.55 ? (theme.text || "#1F1A17") : "#fff";
                }
              }
              return "#fff";
            })();
            const heroIsLight = textColor !== "#fff";
            const isCenter = p.align === "center";
            return wrap(
              <section
                key={key}
                className="relative flex items-end overflow-hidden"
                data-hero-height={p.height}
                style={{ minHeight: heroMinHeightCss(p.height), background: hasImage ? "#111" : bg, color: textColor }}
              >
                {hasImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={p.image}
                    alt=""
                    className="absolute inset-0 h-full w-full object-cover"
                    style={{ opacity: 0.88 }}
                  />
                ) : null}
                <div
                  className="absolute inset-0"
                  style={{
                    background: hasImage
                      ? `linear-gradient(to top, rgba(0,0,0,${(p.overlayOpacity + 0.28).toFixed(2)}) 0%, rgba(0,0,0,${(p.overlayOpacity * 0.2).toFixed(2)}) 60%, transparent 100%)`
                      : `linear-gradient(150deg, transparent 50%, rgba(0,0,0,0.1) 100%)`,
                  }}
                />
                <div className={`relative z-10 w-full px-6 sm:px-12 ${heroContentPaddingClass(p.height)} ${isCenter ? "text-center" : ""}`}>
                  <div className={isCenter ? "mx-auto max-w-2xl" : "max-w-2xl"}>
                    {device !== "desktop" && editor?.inlineEdit ? (
                      <p className="mb-2 text-[10px] uppercase tracking-wider opacity-60">
                        Editing {device} copy
                      </p>
                    ) : null}
                    <EditableText
                      tag="h1"
                      className="text-5xl font-bold leading-[1.04] tracking-tight sm:text-7xl"
                      style={{ fontFamily: cssFontStack(theme.fontDisplay) }}
                      value={p.heading}
                      editor={editor}
                      onChange={(heading) => patchHero({ heading })}
                    />
                    {p.subheading ? (
                      <EditableText
                        tag="p"
                        className="mt-5 text-base leading-relaxed sm:text-lg"
                        style={{ opacity: hasImage ? 0.85 : 0.72 }}
                        value={p.subheading}
                        editor={editor}
                        onChange={(subheading) => patchHero({ subheading })}
                      />
                    ) : null}
                    {p.secondaryButtonLabel ? (
                      // Two calls-to-action: the second is an outline of the first, same size.
                      <div className={`mt-8 flex flex-wrap items-center gap-3${isCenter ? " justify-center" : ""}`}>
                        {p.buttonLabel ? (
                          <a
                            href={p.buttonHref || "#"}
                            className="inline-block rounded-full px-8 py-3.5 text-sm font-bold tracking-wide transition-opacity hover:opacity-90"
                            style={{
                              background: heroIsLight ? theme.primary : "#fff",
                              color: heroIsLight ? "#fff" : "#0A0A0A",
                            }}
                          >
                            {p.buttonLabel}
                          </a>
                        ) : null}
                        <a
                          href={p.secondaryButtonHref || "#"}
                          className="inline-block rounded-full border px-8 py-3.5 text-sm font-bold tracking-wide transition-opacity hover:opacity-80"
                          style={{
                            borderColor: heroIsLight ? theme.primary : "rgba(255,255,255,0.75)",
                            color: heroIsLight ? theme.primary : "#fff",
                          }}
                        >
                          {p.secondaryButtonLabel}
                        </a>
                      </div>
                    ) : p.buttonLabel ? (
                      <a
                        href={p.buttonHref || "#"}
                        className="mt-8 inline-block rounded-full px-8 py-3.5 text-sm font-bold tracking-wide transition-opacity hover:opacity-90"
                        style={{
                          background: heroIsLight ? theme.primary : "#fff",
                          color: heroIsLight ? "#fff" : "#0A0A0A",
                        }}
                      >
                        {p.buttonLabel}
                      </a>
                    ) : null}
                  </div>
                </div>
              </section>,
            );
          }
          case "text": {
            const raw = section.props as Record<string, unknown>;
            const p = {
              heading: readDeviceOverride(raw, device, "heading") as string | undefined,
              body: String(readDeviceOverride(raw, device, "body") ?? ""),
            };
            const patchText = (patch: Record<string, unknown>) =>
              applyDeviceAwarePatch(editor?.onPatchSection, sectionId, raw, device, patch);
            return wrap(
              <section key={key} id={anchor} className="kebu-section px-5 max-w-3xl mx-auto scroll-mt-20">
                {device !== "desktop" && editor?.inlineEdit ? (
                  <p className="text-[10px] uppercase tracking-wider opacity-50 mb-2">Editing {device} copy</p>
                ) : null}
                {p.heading && (
                  <EditableText
                    tag="h2"
                    className="text-2xl font-bold mb-3"
                    style={{ fontFamily: cssFontStack(theme.fontDisplay) }}
                    value={p.heading}
                    editor={editor}
                    onChange={(heading) => patchText({ heading })}
                  />
                )}
                <EditableText
                  tag="p"
                  className="leading-relaxed opacity-80 whitespace-pre-wrap"
                  value={p.body}
                  editor={editor}
                  onChange={(body) => patchText({ body })}
                />
              </section>,
            );
          }
          case "features": {
            if (projectId === mayProject && !editor && definition && Array.isArray(section.props.items)) {
              const titles = section.props.items.map(item => item.title).join("|");
              const bodies = section.props.items.map(item => item.body).join("|");
              const defaults = activeSlug === "press" && titles === "Feature — add outlet name|Interview — add outlet name|Performance / festival" && bodies === "Paste the article title and link when a new interview or review lands.|Keep this list fresh so press always sees your latest story.|List notable stages, tours, or festival appearances here."
                || activeSlug === "updates" && titles === "New drop coming|On set / in studio|Meet May" && bodies === "Replace this with your real update — date, city, or link. Edit in Content → Latest.|Share a short note about what you are filming or recording this week.|Shows, pop-ups, or Mayjor Good moments — keep fans close.";
              if (defaults) return wrap(<ArtistArchive definition={definition} base={siteBase} press={activeSlug === "press"} />);
            }
            const raw = section.props as Record<string, unknown>;
            const layout = (raw.layout as "grid" | "moodboard" | undefined) ?? "grid";
            const heading = String(readDeviceOverride(raw, device, "heading") ?? "Features");
            const items =
              (readDeviceOverride(raw, device, "items") as
                | { title: string; body: string; href?: string; image?: string }[]
                | undefined) ?? [];
            const patchFeatures = (patch: Record<string, unknown>) =>
              applyDeviceAwarePatch(editor?.onPatchSection, sectionId, raw, device, patch);
            const moodboard = layout === "moodboard";
            return wrap(
              <section
                key={key}
                id={anchor}
                className={`kebu-section px-5 scroll-mt-20 ${moodboard ? "max-w-6xl mx-auto" : "max-w-5xl mx-auto"}`}
              >
                {device !== "desktop" && editor?.inlineEdit ? (
                  <p className="text-[10px] uppercase tracking-wider opacity-50 mb-2">Editing {device} copy</p>
                ) : null}
                <EditableText
                  tag="h2"
                  className="text-2xl font-bold mb-6"
                  style={{ fontFamily: cssFontStack(theme.fontDisplay) }}
                  value={heading}
                  editor={editor}
                  onChange={(nextHeading) => patchFeatures({ heading: nextHeading })}
                />
                <div
                  className={
                    moodboard
                      ? "mays-world-moodboard"
                      : "grid sm:grid-cols-3 gap-6"
                  }
                >
                  {items.map((item, itemIdx) => {
                    const img = String(item.image ?? "").trim();
                    const accentColor = theme.accent || theme.primary;
                    /** Tile background is picked independently of the page's ambient text color
                     *  (which can be white on a dark hero/footer theme) — without an explicit,
                     *  matching text color here, title/body silently inherit that ambient color
                     *  and render invisible (white-on-white) whenever the tile itself is light. */
                    const tileIsDark = Boolean(theme.surface)
                      ? false
                      : theme.background === "#0A0A0A" || theme.background === "#0D0D0D";
                    const tileTextColor = tileIsDark ? "#F5F5F5" : "#111111";
                    const card = moodboard ? (
                      <>
                        {img ? (
                          <div className="mays-world-moodboard__media" aria-hidden>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={img} alt="" loading="lazy" />
                          </div>
                        ) : null}
                        <div className="mays-world-moodboard__copy">
                          <EditableText
                            tag="h2"
                            className="font-semibold mb-2 text-base"
                            value={item.title}
                            editor={editor}
                            onChange={(title) => {
                              const next = items.map((it, i) => (i === itemIdx ? { ...it, title } : it));
                              patchFeatures({ items: next });
                            }}
                          />
                          <EditableText
                            tag="p"
                            className="text-sm opacity-70"
                            value={item.body}
                            editor={editor}
                            onChange={(body) => {
                              const next = items.map((it, i) => (i === itemIdx ? { ...it, body } : it));
                              patchFeatures({ items: next });
                            }}
                          />
                        </div>
                      </>
                    ) : (
                      <>
                        {img ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={img}
                            alt={item.title}
                            className="w-full rounded-xl object-cover mb-5"
                            style={{ height: 200 }}
                            loading="lazy"
                          />
                        ) : (
                          <div
                            className="mb-5 flex h-10 w-10 items-center justify-center rounded-full text-xs font-bold"
                            style={{ background: `${accentColor}18`, color: accentColor }}
                          >
                            {String(itemIdx + 1).padStart(2, "0")}
                          </div>
                        )}
                        <EditableText
                          tag="h2"
                          className="font-semibold mb-2 text-lg leading-snug"
                          style={{ fontFamily: cssFontStack(theme.fontDisplay), color: tileTextColor }}
                          value={item.title}
                          editor={editor}
                          onChange={(title) => {
                            const next = items.map((it, i) => (i === itemIdx ? { ...it, title } : it));
                            patchFeatures({ items: next });
                          }}
                        />
                        <EditableText
                          tag="p"
                          className="text-sm leading-relaxed opacity-68"
                          style={{ color: tileTextColor }}
                          value={item.body}
                          editor={editor}
                          onChange={(body) => {
                            const next = items.map((it, i) => (i === itemIdx ? { ...it, body } : it));
                            patchFeatures({ items: next });
                          }}
                        />
                        {item.href?.trim() && !editor?.inlineEdit ? (
                          <p className="mt-4 text-sm font-semibold" style={{ color: accentColor }}>
                            Learn more →
                          </p>
                        ) : null}
                      </>
                    );
                    const tileClass = moodboard
                      ? `mays-world-moodboard__tile mays-world-moodboard__tile--${(itemIdx % 6) + 1}`
                      : "rounded-2xl p-6";
                    const tileStyle = moodboard ? undefined : {
                      background: theme.surface || (theme.background === "#0A0A0A" || theme.background === "#0D0D0D" ? "#161616" : "#fff"),
                      border: "1px solid rgba(0,0,0,0.07)",
                      boxShadow: "0 1px 3px rgba(0,0,0,0.05)",
                    };
                    if (!moodboard && item.href?.trim() && !editor?.inlineEdit) {
                      return (
                        <a
                          key={`${item.title}-${itemIdx}`}
                          href={item.href.trim()}
                          className={`${tileClass} block transition-all hover:shadow-md`}
                          style={tileStyle}
                        >
                          {card}
                        </a>
                      );
                    }
                    return (
                      <div key={`${item.title}-${itemIdx}`} className={tileClass} style={tileStyle}>
                        {card}
                      </div>
                    );
                  })}
                </div>
              </section>,
            );
          }
          case "testimonials": {
            const p = _ep as { heading?: string; items?: { quote: string; name: string; role?: string }[] };
            const items = p.items ?? [];
            const accentColor = theme.accent || theme.primary;
            return wrap(
              <section key={key} id={anchor} className="kebu-section px-5 max-w-5xl mx-auto scroll-mt-20">
                <h2
                  className="text-2xl font-bold mb-10 tracking-tight"
                  style={{ fontFamily: cssFontStack(theme.fontDisplay) }}
                >
                  {p.heading || "What clients say"}
                </h2>
                <div className={`grid gap-5 ${items.length > 2 ? "sm:grid-cols-2 lg:grid-cols-3" : items.length === 2 ? "sm:grid-cols-2" : ""}`}>
                  {items.map((item, i) => (
                    <blockquote
                      key={`${item.name}-${i}`}
                      className="relative rounded-2xl p-7 overflow-hidden"
                      style={{
                        background: theme.surface || (theme.background === "#0A0A0A" ? "#1A1A1A" : "#fff"),
                        border: `1px solid ${accentColor}1A`,
                        boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
                      }}
                    >
                      <span
                        className="absolute top-2 left-4 text-8xl font-black leading-none select-none pointer-events-none"
                        style={{ color: accentColor, opacity: 0.12 }}
                        aria-hidden
                      >
                        "
                      </span>
                      <p className="relative text-[15px] leading-relaxed" style={{ opacity: 0.82 }}>
                        {item.quote}
                      </p>
                      <footer className="mt-5 flex items-center gap-3">
                        <div
                          className="h-8 w-8 shrink-0 rounded-full flex items-center justify-center text-xs font-bold"
                          style={{ background: `${accentColor}22`, color: accentColor }}
                        >
                          {item.name.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <cite className="not-italic text-sm font-semibold block">{item.name}</cite>
                          {item.role ? <span className="text-xs opacity-55">{item.role}</span> : null}
                        </div>
                      </footer>
                    </blockquote>
                  ))}
                </div>
              </section>,
            );
          }
          case "faq": {
            const raw = section.props as Record<string, unknown>;
            const heading = String(readDeviceOverride(raw, device, "heading") ?? "FAQ");
            const items =
              (readDeviceOverride(raw, device, "items") as
                | { question: string; answer: string }[]
                | undefined) ?? [];
            const patchFaq = (patch: Record<string, unknown>) =>
              applyDeviceAwarePatch(editor?.onPatchSection, sectionId, raw, device, patch);
            return wrap(
              <section key={key} id={anchor} className="kebu-section px-5 max-w-3xl mx-auto scroll-mt-20">
                {device !== "desktop" && editor?.inlineEdit ? (
                  <p className="text-[10px] uppercase tracking-wider opacity-50 mb-2">Editing {device} copy</p>
                ) : null}
                <EditableText
                  tag="h2"
                  className="text-2xl font-bold mb-6"
                  style={{ fontFamily: cssFontStack(theme.fontDisplay) }}
                  value={heading}
                  editor={editor}
                  onChange={(next) => patchFaq({ heading: next })}
                />
                <div className="space-y-4">
                  {items.map((item, itemIdx) => (
                    <div key={`${item.question}-${itemIdx}`}>
                      <EditableText
                        tag="p"
                        className="font-semibold"
                        value={item.question}
                        editor={editor}
                        onChange={(question) => {
                          const next = items.map((it, i) => (i === itemIdx ? { ...it, question } : it));
                          patchFaq({ items: next });
                        }}
                      />
                      <EditableText
                        tag="p"
                        className="text-sm opacity-70 mt-1"
                        value={item.answer}
                        editor={editor}
                        onChange={(answer) => {
                          const next = items.map((it, i) => (i === itemIdx ? { ...it, answer } : it));
                          patchFaq({ items: next });
                        }}
                      />
                    </div>
                  ))}
                </div>
              </section>,
            );
          }
          case "products": {
            const raw = section.props as Record<string, unknown>;
            const p = {
              heading: String(readDeviceOverride(raw, device, "heading") ?? "Products"),
              layout: raw.layout as "grid" | "grid-dense" | "list" | "featured" | undefined,
              columns: raw.columns as 2 | 3 | 4 | undefined,
              orderStyle: raw.orderStyle as "inline" | "sheet" | "card" | "minimal" | undefined,
              orderCtaLabel: raw.orderCtaLabel as string | undefined,
              items: raw.items as {
                name: string;
                description?: string;
                priceLabel?: string;
                imageUrl?: string;
                whatsappMessage?: string;
                productId?: string;
                isSubscription?: boolean;
                subscriptionInterval?: "weekly" | "monthly" | "quarterly" | "yearly";
                category?: string;
                isAvailable?: boolean;
                hasVariants?: boolean;
                variants?: {
                  id: string;
                  name: string;
                  option1: string;
                  option2: string;
                  option3: string;
                  priceLabel?: string;
                  imageUrl?: string;
                }[];
              }[] | undefined,
            };
            const patchProducts = (patch: Record<string, unknown>) =>
              applyDeviceAwarePatch(editor?.onPatchSection, sectionId, raw, device, patch);
            const liveSub =
              mode === "live" ? (liveSubdomain ?? liveSubdomainFromBase(siteBase)) : null;
            const layout = p.layout ?? "grid";
            const columns = p.columns ?? 3;
            const items = p.items ?? [];
            const gridClass =
              layout === "list"
                ? "flex flex-col gap-4"
                : layout === "grid-dense"
                  ? columns === 2
                    ? "grid gap-4 sm:grid-cols-2"
                    : columns === 4
                      ? "grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
                      : "grid gap-3 sm:grid-cols-2 lg:grid-cols-3 auto-rows-fr"
                  : columns === 2
                    ? "grid gap-6 sm:grid-cols-2"
                    : columns === 4
                      ? "grid gap-5 sm:grid-cols-2 lg:grid-cols-4"
                      : "grid gap-6 sm:grid-cols-2 lg:grid-cols-3";
            const featuredFirst = layout === "featured" && items.length > 0;
            const renderItem = (
              item: (typeof items)[number],
              opts?: { featured?: boolean },
            ) => {
              const message = item.whatsappMessage || `Hi — I want to order: ${item.name}`;
              const waHref = whatsAppOrderHref(merchantPhone, message);
              const isList = layout === "list";
              const isFeatured = Boolean(opts?.featured);
              return (
                <article
                  key={`${item.productId ?? item.name}`}
                  className={`kebu-card overflow-hidden ${motionExpressive ? "kebu-hover-zoom" : ""} ${
                    isList ? "flex flex-col sm:flex-row gap-0" : ""
                  } ${isFeatured ? "sm:col-span-2 lg:col-span-2" : ""}`}
                >
                  {item.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.imageUrl}
                      alt={item.name}
                      className={`${
                        isList
                          ? "w-full sm:w-44 h-40 sm:h-auto object-cover shrink-0"
                          : isFeatured
                            ? "w-full h-56 sm:h-72 object-cover"
                            : layout === "grid-dense"
                              ? "w-full h-36 object-cover"
                              : "w-full h-40 object-cover"
                      } ${motionExpressive ? "kebu-hover-zoom-img" : ""}`}
                      loading="lazy"
                      decoding="async"
                    />
                  ) : (
                    <div
                      className={`flex items-center justify-center text-sm opacity-40 bg-black/5 ${
                        isList ? "w-full sm:w-44 h-40 shrink-0" : "w-full h-40"
                      }`}
                    >
                      No image
                    </div>
                  )}
                  <div className={`p-4 ${isList ? "flex-1" : ""}`}>
                    {item.category ? (
                      <p className="text-[10px] font-bold uppercase tracking-wider opacity-50">{item.category}</p>
                    ) : null}
                    <h3 className={`font-semibold ${isFeatured ? "text-xl" : ""}`}>
                      {item.name}
                      {item.isAvailable === false ? (
                        <span
                          className="ml-2 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider align-middle"
                          style={{ background: "#FEE2E2", color: "#991B1B" }}
                        >
                          Sold out
                        </span>
                      ) : null}
                    </h3>
                    {item.priceLabel ? (
                      <p className="text-sm font-bold mt-1" style={{ color: theme.accent }}>
                        {item.priceLabel}
                      </p>
                    ) : null}
                    {item.description ? (
                      <p className={`text-sm opacity-70 mt-2 ${isFeatured ? "" : "line-clamp-3"}`}>
                        {item.description}
                      </p>
                    ) : null}
                    {item.isAvailable === false ? (
                      <p className="mt-3 text-xs opacity-60">Not available right now — check back soon.</p>
                    ) : (
                      <div className="flex flex-wrap gap-2 mt-3">
                        {liveSub && item.productId && !editor ? (
                          <PublicProductActions
                            subdomain={liveSub}
                            productId={item.productId}
                            productName={item.name}
                            priceLabel={item.priceLabel ?? ""}
                            variants={item.variants as import("@/app/components/create/public-product-variant-picker").ProductVariantOption[] | undefined}
                            commerce={shopCommerce}
                            orderStyle={p.orderStyle ?? "inline"}
                            ctaLabel={p.orderCtaLabel ?? "Place order"}
                            isSubscription={Boolean(item.isSubscription)}
                            subscriptionInterval={item.subscriptionInterval}
                          />
                        ) : null}
                        <a
                          href={waHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-block rounded-full px-4 py-2 text-xs font-bold"
                          style={{ background: "#25D366", color: "#fff" }}
                        >
                          WhatsApp
                        </a>
                      </div>
                    )}
                    {!merchantPhone ? (
                      <p className="text-[10px] mt-2 opacity-50">
                        Add your WhatsApp number in Shop → Payments so orders reach you.
                      </p>
                    ) : null}
                  </div>
                </article>
              );
            };
            return wrap(
              <section key={key} id={anchor} className="kebu-section px-5 max-w-5xl mx-auto scroll-mt-20">
                {device !== "desktop" && editor?.inlineEdit ? (
                  <p className="text-[10px] uppercase tracking-wider opacity-50 mb-2">Editing {device} copy</p>
                ) : null}
                <EditableText
                  tag="h2"
                  className="text-2xl font-bold mb-2"
                  style={{ fontFamily: cssFontStack(theme.fontDisplay) }}
                  value={p.heading || "Products"}
                  editor={editor}
                  onChange={(heading) => patchProducts({ heading })}
                />
                <div className="mb-5 flex flex-wrap gap-1.5">
                  {paymentLabels.map((label) => (
                    <span
                      key={label}
                      className="rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider"
                      style={{ background: `${theme.accent}18`, color: theme.accent }}
                    >
                      {label}
                    </span>
                  ))}
                </div>
                {shopCommerce.paymentInstructions?.trim() && shopCommerce.acceptMobileMoney ? (
                  <p className="mb-3 rounded-xl px-3 py-2 text-xs leading-relaxed opacity-80" style={{ background: "rgba(0,0,0,0.04)" }}>
                    <strong>Mobile money:</strong> {shopCommerce.paymentInstructions.trim()}
                  </p>
                ) : null}
                {shopCommerce.acceptCard && shopCommerce.cardInstructions?.trim() ? (
                  <p className="mb-3 rounded-xl px-3 py-2 text-xs leading-relaxed opacity-80" style={{ background: "rgba(0,0,0,0.04)" }}>
                    <strong>Card:</strong> {shopCommerce.cardInstructions.trim()}
                  </p>
                ) : null}
                {shopCommerce.acceptPaypal && shopCommerce.paypalHandle?.trim() ? (
                  <p className="mb-5 rounded-xl px-3 py-2 text-xs leading-relaxed opacity-80" style={{ background: "rgba(0,0,0,0.04)" }}>
                    <strong>PayPal:</strong> {shopCommerce.paypalHandle.trim()}
                  </p>
                ) : null}
                <div className={gridClass}>
                  {featuredFirst
                    ? [
                        renderItem(items[0]!, { featured: true }),
                        ...items.slice(1).map((item) => renderItem(item)),
                      ]
                    : items.map((item) => renderItem(item))}
                </div>
                {items.length === 0 ? (
                  <p className="text-sm opacity-60">
                    Add products in Kebu Shop (Products tab), then publish this site.
                  </p>
                ) : null}
              </section>,
            );
          }
          case "contact": {
            const p = _ep as { heading?: string; email?: string; phone?: string; address?: string };
            return wrap(
              <section key={key} id={anchor} className="kebu-section px-5 max-w-3xl mx-auto scroll-mt-20">
                <EditableText
                  tag="h2"
                  className="text-2xl font-bold mb-4"
                  value={p.heading || "Contact"}
                  editor={editor}
                  onChange={(heading) => editor?.onPatchSection?.(sectionId, { heading })}
                />
                <ul className="text-sm space-y-2 opacity-80">
                  {p.email && <li>Email: {p.email}</li>}
                  {p.phone && <li>Phone: {p.phone}</li>}
                  {p.address && <li>{p.address}</li>}
                  {!p.email && !p.phone && !p.address && <li>Contact details coming soon.</li>}
                </ul>
              </section>,
            );
          }
          case "form": {
            const p = _ep as import("@/lib/create/site-forms").SiteFormSectionProps;
            const liveSubForm =
              mode === "live" ? (liveSubdomain ?? liveSubdomainFromBase(siteBase) ?? undefined) : undefined;
            return wrap(
              <section key={key} id={anchor} className="kebu-section px-5 max-w-3xl mx-auto scroll-mt-20">
                <EditableText
                  tag="h2"
                  className="text-2xl font-bold mb-2"
                  value={p.heading || "Contact us"}
                  editor={editor}
                  onChange={(heading) => editor?.onPatchSection?.(sectionId, { heading })}
                />
                <EditableText
                  tag="p"
                  className="text-sm opacity-70 mb-2"
                  value={p.subheading || ""}
                  editor={editor}
                  onChange={(subheading) => editor?.onPatchSection?.(sectionId, { subheading })}
                />
                <SiteFormSection
                  sectionId={sectionId}
                  subdomain={liveSubForm}
                  props={p}
                  preview={mode !== "live"}
                />
              </section>,
            );
          }
          case "blog-list": {
            const p = _ep as {
              heading?: string;
              subheading?: string;
              postsPerPage?: number;
            };
            const liveSubBlog =
              mode === "live" ? (liveSubdomain ?? liveSubdomainFromBase(siteBase)) : liveSubdomain;
            return wrap(
              <SiteBlogSection
                key={key}
                heading={p.heading || "Blog"}
                subheading={p.subheading || ""}
                postsPerPage={p.postsPerPage ?? 6}
                siteBase={siteBase}
                subdomain={liveSubBlog ?? undefined}
                preview={mode === "preview"}
              />,
            );
          }
          case "community": {
            const p = _ep as { heading?: string; subheading?: string; signInPrompt?: string };
            const liveSubCommunity =
              mode === "live" ? (liveSubdomain ?? liveSubdomainFromBase(siteBase)) : liveSubdomain;
            if (mode === "preview" && !liveSubCommunity) {
              return wrap(
                <section
                  key={key}
                  className="kebu-section mx-5 my-4 rounded-xl border border-dashed px-4 py-10 text-center text-sm opacity-70"
                  style={{ borderColor: "#DDE0F0" }}
                >
                  Fan community board — sign-up, posts, and replies render on the published site.
                </section>,
              );
            }
            return wrap(
              <PublicSiteCommunity
                key={key}
                subdomain={liveSubCommunity ?? ""}
                heading={p.heading || "Community"}
                subheading={p.subheading || "Sign in to post and chat with other members."}
                signInPrompt={p.signInPrompt || "Sign in or create a free Kebu account to join."}
              />,
            );
          }
          case "newsletter": {
            const p = _ep as {
              heading?: string;
              subheading?: string;
              buttonLabel?: string;
              successMessage?: string;
            };
            return wrap(
              <NewsletterSignup
                key={key}
                projectId={mode === "live" ? projectId : undefined}
                preview={mode === "preview"}
                heading={p.heading || "Stay in the loop"}
                subheading={p.subheading || "Get updates by email."}
                buttonLabel={p.buttonLabel || "Subscribe"}
                successMessage={p.successMessage || "Thanks — you're on the list."}
              />,
            );
          }
          case "email-popup": {
            // Overlay mounts once at root — show a builder placeholder only.
            if (mode !== "preview") return null;
            return wrap(
              <section
                key={key}
                className="kebu-section mx-5 my-4 rounded-xl border border-dashed px-4 py-6 text-center text-sm opacity-70"
                style={{ borderColor: "#DDE0F0" }}
              >
                Email / consent popup (shows as overlay on the live site)
              </section>,
            );
          }
          case "whatsapp": {
            const p = _ep as { label?: string; phone: string; message?: string };
            const href = whatsAppOrderHref(p.phone ?? "", p.message ?? "");
            return wrap(
              <section key={key} id={anchor} className="kebu-section px-5 text-center scroll-mt-20">
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block rounded-full px-6 py-3 text-sm font-bold"
                  style={{ background: "#25D366", color: "#fff" }}
                >
                  {p.label || "WhatsApp"}
                </a>
              </section>,
            );
          }
          case "countdown": {
            const p = _ep as {
              heading?: string; subheading?: string; target?: string; expiredMessage?: string; expiredHref?: string;
              background?: string; color?: string; accentColor?: string;
              layout?: "hero" | "strip" | "card"; showDays?: boolean;
              labelDays?: string; labelHours?: string; labelMinutes?: string; labelSeconds?: string;
            };
            return wrap(
              <section key={key} id={anchor} className="kebu-section scroll-mt-20">
                <SiteCountdown
                  target={p.target || new Date(Date.now() + 30 * 86400000).toISOString()}
                  heading={p.heading}
                  subheading={p.subheading}
                  expiredMessage={p.expiredMessage}
                  expiredHref={p.expiredHref}
                  background={p.background}
                  color={p.color}
                  accent={p.accentColor}
                  layout={p.layout}
                  showDays={p.showDays}
                  labelDays={p.labelDays}
                  labelHours={p.labelHours}
                  labelMinutes={p.labelMinutes}
                  labelSeconds={p.labelSeconds}
                />
              </section>,
            );
          }
          case "scheduled-drops": {
            const p = _ep as {
              heading?: string; subheading?: string; background?: string;
              upcomingLabel?: string; liveLabel?: string;
              items?: { id?: string; title: string; description?: string; image?: string; revealAt: string; recurrence?: "none" | "weekly" | "monthly" | "yearly"; link?: string }[];
            };
            return wrap(
              <section key={key} id={anchor} className="kebu-section scroll-mt-20">
                <SiteScheduledDrops
                  heading={p.heading}
                  subheading={p.subheading}
                  background={p.background}
                  upcomingLabel={p.upcomingLabel}
                  liveLabel={p.liveLabel}
                  items={p.items ?? []}
                />
              </section>,
            );
          }
          case "social-proof": {
            const p = _ep as {
              items?: { name: string; location?: string; product?: string; minutesAgo?: number }[];
              interval?: number;
              position?: "bottom-left" | "bottom-right";
            };
            const items = p.items?.length
              ? p.items
              : [
                  { name: "Fatou", location: "Dakar", product: "Sérum Éclat", minutesAgo: 3 },
                  { name: "Aminata", location: "Abidjan", product: "Kit Rituel", minutesAgo: 7 },
                  { name: "Rokhaya", location: "Thiès", product: "Crème Nuit", minutesAgo: 12 },
                ];
            return wrap(
              <SiteSocialProof
                key={key}
                items={items}
                interval={p.interval}
                position={p.position}
                isPreview={mode === "preview"}
              />,
            );
          }
          case "reviews": {
            const p = _ep as {
              heading?: string; productId?: string; showForm?: boolean; maxVisible?: number; layout?: "list" | "grid";
            };
            return wrap(
              <section key={key} id={anchor} className="kebu-section px-5 max-w-4xl mx-auto scroll-mt-20">
                <SiteProductReviews
                  productId={p.productId}
                  subdomain={liveSubdomain}
                  heading={p.heading}
                  showForm={p.showForm}
                  maxVisible={p.maxVisible}
                  layout={p.layout}
                  accent={theme.accent || theme.primary}
                  preview={mode === "preview"}
                />
              </section>,
            );
          }
          case "image": {
            if (projectId === mayProject && !editor && sectionId === "1309afd9-3909-4e84-82fc-ae86f7dd1420" && section.props.src === "https://forthemayjorgood.com/") return null;
            const p = _ep as { src?: string; alt?: string; caption?: string };
            if (!p.src) return null;
            return wrap(
              <figure key={key} className="kebu-section px-5 max-w-4xl mx-auto">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.src} alt={p.alt || ""} className="w-full rounded-2xl" loading="lazy" />
                {p.caption && <figcaption className="text-xs mt-2 opacity-60">{p.caption}</figcaption>}
              </figure>,
            );
          }
          case "gallery": {
            const p = _ep as {
              heading?: string;
              items?: { src: string; alt?: string; href?: string; copy?: string; art?: import("@/app/components/create/chapter-illustrations").ChapterArt }[];
              layout?: "grid" | "single" | "featured" | "campaign-wall" | "directional-world" | "immersive" | "space" | "television-3d" | "board" | "chapters"; sceneMode?:string;tempo?:number;depth?:number;
              creativeWorld?: unknown;
              columns?: 1 | 2 | 3;
            };
            if (p.layout === "board") {
              const boardItems = (p.items ?? []).filter((item) => item.src);
              if (boardItems.length) return wrap(<div key={key} id={anchor}><CampaignBoard items={boardItems} heading={p.heading} /></div>);
            }
            if (p.layout === "chapters") {
              const chapterItems = (p.items ?? []).filter((item) => item.alt || item.copy);
              if (chapterItems.length) return wrap(<div key={key} id={anchor}><VisualChapters heading={p.heading} items={chapterItems} palette={{ a: theme.accent ?? theme.primary, b: theme.primary, c: theme.surface }} /></div>);
            }
            if (p.layout === "television-3d") {
              const tvItems = (p.items ?? []).filter((item) => item.src);
              if (tvItems.length) return wrap(<div key={key} id={anchor}><TelevisionRoom channels={tvItems} heading={p.heading} space={(_ep as { space?: unknown }).space} /></div>);
            }
            if (p.layout === "space") {
              const sp = _ep as { space?: unknown; spacePreset?: string };
              return wrap(<div key={key} id={anchor}><SpaceSection value={sp.space} preset={sp.spacePreset} items={p.items} heading={p.heading}
                editor={editor?.onPatchSection ? { onPatch: (patch) => editor.onPatchSection!(section.id ?? key, patch), projectId } : null} /></div>);
            }
            if (p.layout === "directional-world" || (p.layout === "campaign-wall" && p.creativeWorld)) {
              return wrap(<div key={key} id={anchor}><CreativeWorld value={p.creativeWorld} layout={p.layout} siteBase={siteBase} /></div>);
            }
            const rawItems = p.items ?? [];
            const items = rawItems.filter((item) => item.src && (!mayEditorial || item.src!=="https://forthemayjorgood.com/"));
            if (items.length && p.layout === "immersive") return wrap(<div key={key} id={anchor}><SceneStudio mode={definition?.theme.experience==="traditional"?"direct":p.sceneMode==="lineup"?"lineup":definition?.theme.experience==="immersive"?"timeline":p.sceneMode} siteBase={siteBase||""} heading={p.heading} items={items} editor={!!editor} tempo={p.tempo} depth={p.depth}/></div>);
            if (items.length && p.layout && ["reveal", "television", "campaign-wall", "scroll-story","cinema"].includes(p.layout)) {
              return wrap(<InteractiveGallery key={key} heading={p.heading} layout={p.layout} items={items} />);
            }
            const editingGallery = Boolean(editor?.inlineEdit);
            if (!items.length && !editingGallery) {
              // No populated images on a LIVE site: don't silently drop the whole section (it breaks
              // anchor links and makes page structure unpredictable) and don't show editor-only "Empty
              // slot / Drop photo here" language to a visitor. If there's at least a heading, show an
              // honest, visitor-appropriate placeholder; only truly empty sections render nothing.
              const hasHeading = Boolean(p.heading && p.heading.trim());
              if (!hasHeading) return null;
              return wrap(
                <section key={key} id={anchor} className="px-5 py-8 max-w-5xl mx-auto scroll-mt-20 space-y-4">
                  <h2 className="text-2xl font-bold" style={{ fontFamily: cssFontStack(theme.fontDisplay) }}>
                    {p.heading}
                  </h2>
                  <div className="flex items-center justify-center rounded-xl border border-dashed border-black/15 bg-black/[0.02] py-12 text-center text-sm opacity-60">
                    Photos coming soon.
                  </div>
                </section>,
              );
            }
            const layout = p.layout ?? "grid";
            const columns = p.columns ?? 3;
            if (editingGallery && rawItems.some((i) => !i.src)) {
              return wrap(
                <section key={key} id={anchor} className="px-5 py-8 max-w-5xl mx-auto scroll-mt-20 space-y-4">
                  {p.heading ? (
                    <h2 className="text-2xl font-bold" style={{ fontFamily: cssFontStack(theme.fontDisplay) }}>
                      {p.heading}
                    </h2>
                  ) : null}
                  <p className="text-xs opacity-60">
                    Photo slots — upload in Media, then drop onto a slot or set the image URL in Content.
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {rawItems.map((item, i) =>
                      item.src ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          key={`g-${i}`}
                          src={item.src}
                          alt={item.alt || ""}
                          className="rounded-xl w-full object-cover aspect-square"
                        />
                      ) : (
                        <div
                          key={`g-empty-${i}`}
                          className="flex aspect-square items-center justify-center rounded-xl border border-dashed border-black/25 bg-black/[0.03] text-center text-[11px] opacity-60"
                        >
                          Empty slot {i + 1}
                          <br />
                          Drop photo here
                        </div>
                      ),
                    )}
                  </div>
                </section>,
              );
            }
            if (layout === "single") {
              const first = items[0]!;
              return wrap(
                <section key={key} id={anchor} className="px-5 py-8 max-w-4xl mx-auto scroll-mt-20 space-y-4">
                  {p.heading ? (
                    <h2 className="text-2xl font-bold" style={{ fontFamily: cssFontStack(theme.fontDisplay) }}>
                      {p.heading}
                    </h2>
                  ) : null}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={first.src} alt={first.alt || ""} className="w-full rounded-2xl object-cover" loading="lazy" />
                </section>,
              );
            }
            const featured = layout === "featured" && items.length > 1;
            const rest = featured ? items.slice(1) : items;
            const colClass =
              columns === 1
                ? ""
                : columns === 2
                  ? "sm:grid-cols-2"
                  : "sm:grid-cols-2 lg:grid-cols-3";
            return wrap(
              <section key={key} id={anchor} className="px-5 py-8 max-w-5xl mx-auto scroll-mt-20 space-y-4">
                {p.heading ? (
                  <h2 className="text-2xl font-bold" style={{ fontFamily: cssFontStack(theme.fontDisplay) }}>
                    {p.heading}
                  </h2>
                ) : null}
                {featured ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={items[0]!.src}
                    alt={items[0]!.alt || ""}
                    className="w-full rounded-2xl object-cover max-h-[28rem]"
                  />
                ) : null}
                <div className={`grid gap-3 ${colClass}`}>
                  {rest.map((item, i) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={`${item.src}-${i}`}
                      src={item.src}
                      alt={item.alt || ""}
                      className="rounded-xl w-full object-cover aspect-square"
                    />
                  ))}
                </div>
              </section>,
            );
          }
          case "video": {
            const p = _ep as {
              heading?: string;
              src?: string;
              title?: string;
              caption?: string;
              thumbnail?: string;
              layout?: "grid" | "single" | "featured";
              columns?: 1 | 2 | 3;
              items?: { src?: string; title?: string; caption?: string; thumbnail?: string }[];
            };
            const editingVideo = Boolean(editor?.inlineEdit);
            const fromItems = (p.items ?? [])
              .map((it) => ({
                src: String(it.src ?? "").trim(),
                title: it.title,
                caption: it.caption,
                thumbnail: it.thumbnail,
              }))
              // In the builder canvas, show unfilled slots (thumbnail/title only) so the owner can see
              // and fill them. On a live or preview render, an empty src plays nothing when clicked —
              // drop those cards instead of showing a dim, broken-looking placeholder to visitors.
              .filter((it) => (editingVideo ? it.src || it.thumbnail || it.title : it.src));
            const legacy =
              p.src?.trim()
                ? [{ src: p.src.trim(), title: p.title, caption: p.caption, thumbnail: p.thumbnail }]
                : [];
            const populated = projectId === mayProject && !editor ? fromItems.filter(v => v.src) : fromItems;
            const videos = populated.length ? populated : legacy;
            if (!videos.length && projectId === mayProject && !editor && activeSlug === "videos") return wrap(
              <section className="may-media may-projector"><h1>Video archive</h1><a href="https://alkebulan-platform.vercel.app/ndaoan-house">Browse NDAOAN House films ↗</a>
              <a href="https://youtube.com/user/maylecor">Watch May Lècor on YouTube ↗</a>
              <a href={siteBase + "/music"}>Music →</a></section>);
            if (!videos.length) return null;
            return wrap(
              <section
                key={key}
                id={anchor}
                className={`kebu-heavy-media px-5 py-12 max-w-5xl mx-auto scroll-mt-20${dataMode === "ultra" || dataMode === "offline" ? " kebu-mode-hide-video" : ""}`}
              >
                {p.heading && (
                  <h2 className="text-2xl font-bold mb-6" style={{ fontFamily: cssFontStack(theme.fontDisplay) }}>
                    {p.heading}
                  </h2>
                )}
                {dataMode === "ultra" || dataMode === "offline" ? (
                  <p className="text-sm opacity-70">
                    Video hidden in {dataMode === "ultra" ? "Ultra" : "Offline"} mode to save data. Switch to Data
                    Saver or Normal to play.
                  </p>
                ) : (
                  <VideoGrid
                    videos={videos}
                    layout={p.layout ?? (videos.length > 1 ? "grid" : "single")}
                    columns={p.columns ?? 2}
                  />
                )}
              </section>,
            );
          }
          case "audio": {
            const p = _ep as { heading?: string; src: string; title?: string; artist?: string };
            if (!p.src) return null;
            const src = p.src.trim();
            const isHosted = isDirectAudioUrl(src);
            const spotifyEmbed = !isHosted && src.includes("open.spotify.com")
              ? src.replace("open.spotify.com/", "open.spotify.com/embed/")
              : null;
            return wrap(
              <section key={key} id={anchor} className="px-5 py-12 max-w-2xl mx-auto scroll-mt-20">
                {p.heading && <h2 className="text-2xl font-bold mb-4">{p.heading}</h2>}
                {(p.title || p.artist) && (
                  <p className="text-sm opacity-70 mb-3">
                    {p.title}
                    {p.artist ? ` · ${p.artist}` : ""}
                  </p>
                )}
                {isHosted ? (
                  // eslint-disable-next-line jsx-a11y/media-has-caption
                  <audio controls preload="metadata" className="w-full" src={src} />
                ) : spotifyEmbed ? (
                  <iframe
                    src={spotifyEmbed}
                    title={p.title || "Audio"}
                    className="w-full rounded-xl"
                    style={{ height: 152, border: 0 }}
                    allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                    loading="lazy"
                  />
                ) : (
                  <iframe
                    src={src}
                    title={p.title || "Audio embed"}
                    className="w-full rounded-xl"
                    style={{ height: 166, border: 0 }}
                    allow="autoplay"
                    loading="lazy"
                  />
                )}
              </section>,
            );
          }
          case "free-text": {
            const p = _ep as {
              heading?: string;
              minHeight?: number;
              backgroundImage?: string;
              blocks?: {
                id: string;
                text: string;
                x: number;
                y: number;
                width: number;
                fontSize: "sm" | "md" | "lg" | "xl" | "hero";
                fontSizePx?: number;
                align: "left" | "center" | "right";
                color?: string;
                fontFamily?: string;
                fontWeight?: number;
                letterSpacing?: number;
                lineHeight?: number;
                rotation?: number;
                opacity?: number;
                animation?: LayerMotion;
                animationDurationMs?: number;
                animationDelayMs?: number;
              }[];
            };
            const fontSizeMap = { sm: "0.875rem", md: "1rem", lg: "1.25rem", xl: "1.75rem", hero: "2.5rem" };
            return wrap(
              <section
                key={key}
                id={anchor}
                className="relative w-full scroll-mt-20 overflow-hidden"
                style={{
                  minHeight: p.minHeight ?? 420,
                  background: p.backgroundImage
                    ? `center/cover no-repeat url(${p.backgroundImage})`
                    : theme.background,
                }}
              >
                {p.heading ? (
                  <p className="absolute top-3 left-4 text-[10px] font-bold uppercase tracking-wider opacity-40 z-10">
                    {p.heading}
                  </p>
                ) : null}
                {(p.blocks ?? []).map((block) => (
                  <div
                    key={block.id}
                    className={`absolute px-2 select-none ${layerMotionClass(block.animation, !editor)}`}
                    style={{
                      left: `${block.x}%`,
                      top: `${block.y}%`,
                      width: `${block.width}%`,
                      textAlign: block.align,
                      fontSize: block.fontSizePx ? `${Math.min(240, Math.max(6, block.fontSizePx))}px` : fontSizeMap[block.fontSize] ?? fontSizeMap.md,
                      fontFamily: block.fontFamily
                        ? cssFontStack(block.fontFamily)
                        : cssFontStack(theme.fontDisplay),
                      color: block.color || theme.text,
                      fontWeight: block.fontWeight ?? 700,
                      letterSpacing: `${block.letterSpacing ?? 0}em`,
                      lineHeight: block.lineHeight ?? 1.1,
                      rotate: `${block.rotation ?? 0}deg`,
                      opacity: block.opacity ?? 1,
                      "--kebu-motion-duration": `${block.animationDurationMs ?? 650}ms`,
                      "--kebu-motion-delay": `${block.animationDelayMs ?? 0}ms`,
                      cursor: editor ? "grab" : "default",
                      touchAction: editor ? "none" : undefined,
                      userSelect: editor ? "none" : undefined,
                    } as CSSProperties & {
                      "--kebu-motion-duration"?: string;
                      "--kebu-motion-delay"?: string;
                    }}
                    onPointerDown={(e) => {
                      if (!editor?.onMoveFreeTextBlock) return;
                      // Double-click / text edit: don't start drag when targeting focused editable
                      if ((e.target as HTMLElement).isContentEditable) return;
                      if ((e.target as HTMLElement).dataset?.resize === "1") return;
                      e.stopPropagation();
                      e.preventDefault();
                      const parent = e.currentTarget.offsetParent as HTMLElement | null;
                      if (!parent) return;
                      const el = e.currentTarget;
                      try {
                        el.setPointerCapture(e.pointerId);
                      } catch {
                        /* ignore */
                      }
                      const startX = e.clientX;
                      const startY = e.clientY;
                      const originX = block.x;
                      const originY = block.y;
                      let lastX = originX;
                      let lastY = originY;
                      let didMove = false;
                      function onMove(ev: PointerEvent) {
                        const rect = parent!.getBoundingClientRect();
                        const dx = ((ev.clientX - startX) / rect.width) * 100;
                        const dy = ((ev.clientY - startY) / rect.height) * 100;
                        if (Math.abs(dx) + Math.abs(dy) > 0.5) didMove = true;
                        lastX = Math.min(95, Math.max(0, originX + dx));
                        lastY = Math.min(95, Math.max(0, originY + dy));
                        el.style.left = `${lastX}%`;
                        el.style.top = `${lastY}%`;
                      }
                      function onUp(ev: PointerEvent) {
                        window.removeEventListener("pointermove", onMove);
                        window.removeEventListener("pointerup", onUp);
                        window.removeEventListener("pointercancel", onUp);
                        try {
                          el.releasePointerCapture(ev.pointerId);
                        } catch {
                          /* ignore */
                        }
                        if (didMove) {
                          editor?.onMoveFreeTextBlock?.(sectionId, block.id, lastX, lastY);
                        }
                      }
                      window.addEventListener("pointermove", onMove);
                      window.addEventListener("pointerup", onUp);
                      window.addEventListener("pointercancel", onUp);
                    }}
                  >
                    <EditableText
                      tag="p"
                      className="leading-snug whitespace-pre-wrap"
                      value={block.text}
                      editor={editor}
                      onChange={(text) => {
                        const blocks = (p.blocks ?? []).map((b) =>
                          b.id === block.id ? { ...b, text } : b,
                        );
                        editor?.onPatchSection?.(sectionId, { blocks });
                      }}
                    />
                    {editor ? (
                      <button
                        type="button"
                        data-resize="1"
                        aria-label="Scale text"
                        className="absolute -bottom-1 -right-1 h-5 w-5 cursor-nwse-resize rounded-full border-2 border-white bg-[#FF5500]"
                        style={{ touchAction: "none" }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          e.preventDefault();
                          const parent = (e.currentTarget.parentElement?.offsetParent ??
                            null) as HTMLElement | null;
                          if (!parent) return;
                          const startX = e.clientX;
                          const originW = block.width;
                          const parentW = parent.getBoundingClientRect().width;
                          const onMove = (ev: PointerEvent) => {
                            const delta = ((ev.clientX - startX) / parentW) * 100;
                            const nextW = Math.min(90, Math.max(8, originW + delta));
                            const blocks = (p.blocks ?? []).map((b) =>
                              b.id === block.id ? { ...b, width: nextW } : b,
                            );
                            editor?.onPatchSection?.(sectionId, { blocks });
                          };
                          const onUp = () => {
                            window.removeEventListener("pointermove", onMove);
                            window.removeEventListener("pointerup", onUp);
                          };
                          window.addEventListener("pointermove", onMove);
                          window.addEventListener("pointerup", onUp);
                        }}
                      />
                    ) : null}
                  </div>
                ))}
              </section>,
            );
          }
          case "map": {
            const p = _ep as {
              heading?: string;
              address?: string;
              latitude: number;
              longitude: number;
              zoom?: number;
            };
            const z = p.zoom ?? 14;
            const bbox = `${p.longitude - 0.02},${p.latitude - 0.02},${p.longitude + 0.02},${p.latitude + 0.02}`;
            const embed = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${p.latitude}%2C${p.longitude}`;
            return (
              <section key={key} id={anchor} className="px-5 py-12 max-w-4xl mx-auto scroll-mt-20">
                <h2 className="text-2xl font-bold mb-2">{p.heading || "Find us"}</h2>
                {p.address && <p className="text-sm opacity-70 mb-4">{p.address}</p>}
                <iframe
                  title={p.heading || "Map"}
                  src={embed}
                  className="w-full rounded-2xl border border-black/10"
                  style={{ height: 320 }}
                  loading="lazy"
                />
              </section>
            );
          }
          case "events": {
            const p = _ep as {
              heading?: string;
              items?: {
                title: string;
                date: string;
                location?: string;
                description?: string;
                ticketUrl?: string;
              }[];
            };
            const items = p.items ?? [];
            if (!items.length) return null;
            return (
              <section key={key} id={anchor} className="px-5 py-12 max-w-3xl mx-auto scroll-mt-20">
                <h2 className="text-2xl font-bold mb-6">{p.heading || "Events"}</h2>
                <ul className="space-y-4">
                  {items.map((ev) => (
                    <li
                      key={`${ev.title}-${ev.date}`}
                      className="rounded-2xl p-5"
                      style={{ background: "#fff", border: "1px solid #E8E6DF" }}
                    >
                      <p className="text-xs font-bold uppercase tracking-wider opacity-50">{ev.date}</p>
                      <h3 className="font-semibold text-lg mt-1">{ev.title}</h3>
                      {ev.location && <p className="text-sm opacity-70 mt-1">{ev.location}</p>}
                      {ev.description && <p className="text-sm opacity-80 mt-2">{ev.description}</p>}
                      {ev.ticketUrl && ev.ticketUrl !== "#" && (
                        <a
                          href={ev.ticketUrl}
                          className="inline-block mt-3 text-sm font-bold"
                          style={{ color: theme.primary }}
                        >
                          Tickets / RSVP →
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            );
          }
          case "footer": {
            const p = _ep as {
              text?: string;
              links?: { label: string; href: string }[];
              bgColor?: string;
              textColor?: string;
              paddingTop?: number;
              paddingBottom?: number;
              fontFamily?: string;
              legalName?: string;
              copyrightYear?: number;
            };
            const hasCustomBg = Boolean(p.bgColor);
            const ptPx = p.paddingTop ?? 32;
            const pbPx = p.paddingBottom ?? 32;

            function makeFooterDragHandle(which: "top" | "bottom") {
              if (!editor?.onPatchSection) return null;
              return (
                <div
                  className="absolute left-0 right-0 z-50 flex cursor-ns-resize items-center justify-center opacity-0 hover:opacity-100 transition-opacity"
                  style={{
                    height: 10,
                    top: which === "top" ? 0 : undefined,
                    bottom: which === "bottom" ? 0 : undefined,
                    background: "rgba(44,110,203,0.3)",
                  }}
                  title={which === "top" ? "Drag to change top padding" : "Drag to change bottom padding"}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const startY = e.clientY;
                    const base = which === "top" ? ptPx : pbPx;
                    function onMove(ev: MouseEvent) {
                      const delta = (which === "top" ? -1 : 1) * (ev.clientY - startY);
                      const next = Math.min(200, Math.max(8, Math.round(base + delta)));
                      editor!.onPatchSection!(sectionId, which === "top" ? { paddingTop: next } : { paddingBottom: next });
                    }
                    function onUp() {
                      window.removeEventListener("mousemove", onMove);
                      window.removeEventListener("mouseup", onUp);
                    }
                    window.addEventListener("mousemove", onMove);
                    window.addEventListener("mouseup", onUp);
                  }}
                />
              );
            }

            return wrap(
              <footer
                key={key}
                className={`relative px-4 sm:px-5 mt-8 text-center text-sm${hasCustomBg ? "" : " opacity-60"}`}
                style={{
                  borderTop: "1px solid #E8E6DF",
                  background: p.bgColor || undefined,
                  color: p.textColor || undefined,
                  paddingTop: ptPx,
                  paddingBottom: pbPx,
                  fontFamily: p.fontFamily ? cssFontStack(p.fontFamily) : undefined,
                }}
              >
                {makeFooterDragHandle("top")}
                <p>
                  {p.text ||
                    `© ${p.copyrightYear ?? new Date().getFullYear()} ${p.legalName || siteTitle || ""}`.trim()}
                </p>
                <nav className="mt-3 flex flex-wrap justify-center gap-x-5 gap-y-2" aria-label="Footer navigation">
                  {(p.links ?? []).map((l) => {
                    const raw = (l.href || "").trim();
                    const slug =
                      raw && raw !== "#" && !raw.startsWith("http") && !raw.startsWith("mailto:") && !raw.startsWith("tel:")
                        ? (raw.replace(/^\//, "").split(/[?#]/)[0] || "home")
                        : null;
                    return editor?.onNavigatePage && slug ? (
                      <button
                        key={`${l.label}-${l.href}`}
                        type="button"
                        onClick={() => editor.onNavigatePage?.(slug)}
                        className="hover:underline"
                        style={{ color: p.textColor ? "inherit" : undefined }}
                      >
                        {l.label}
                      </button>
                    ) : (
                      <a
                        key={`${l.label}-${l.href}`}
                        href={(() => {
                          const href = (l.href || "").trim();
                          if (!href || href === "#") return siteBase || "/";
                          if (href.startsWith("http") || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) return href;
                          if (href.startsWith("/")) {
                            const base = siteBase.replace(/\/$/, "");
                            return base ? `${base}${href === "/" ? "" : href}` : href;
                          }
                          const base = siteBase.replace(/\/$/, "");
                          return base ? `${base}/${href}` : `/${href}`;
                        })()}
                        className="hover:underline"
                        style={{ color: p.textColor ? "inherit" : undefined }}
                      >
                        {l.label}
                      </a>
                    );
                  })}
                </nav>
                {makeFooterDragHandle("bottom")}
              </footer>
            );
          }
          case "announcement-bar": {
            const p = _ep as {
              text?: string;
              background?: string;
              color?: string;
              link?: string;
              paddingTop?: number;
              paddingBottom?: number;
            };
            const padY = `${p.paddingTop ?? 10}px`;
            const padYB = `${p.paddingBottom ?? 10}px`;
            const inner = (
              <p className="text-xs font-medium tracking-wide text-center leading-tight">
                {p.text || "Welcome — free shipping on orders over 10,000 XOF"}
              </p>
            );
            return wrap(
              <div
                key={key}
                style={{
                  background: p.background || theme.primary,
                  color: p.color || "#fff",
                  paddingTop: padY,
                  paddingBottom: padYB,
                  paddingLeft: "1rem",
                  paddingRight: "1rem",
                }}
              >
                {p.link ? (
                  <a href={p.link} className="block hover:opacity-90">
                    {inner}
                  </a>
                ) : (
                  inner
                )}
              </div>,
            );
          }
          case "marquee": {
            const p = _ep as {
              items?: string[];
              speed?: number;
              background?: string;
              color?: string;
              separator?: string;
            };
            const items = p.items?.length
              ? p.items
              : ["New arrivals", "Shop now", "Free delivery", "Made in Africa"];
            const sep = p.separator ?? " · ";
            const text = items.join(sep) + sep;
            const duration = `${p.speed ?? 28}s`;
            return wrap(
              <div
                key={key}
                className="overflow-hidden py-3"
                style={{ background: p.background || theme.primary, color: p.color || "#fff" }}
              >
                <style>{`@keyframes kebu-marquee{0%{transform:translateX(0)}100%{transform:translateX(-50%)}}`}</style>
                <div
                  style={{
                    display: "flex",
                    whiteSpace: "nowrap",
                    animation: `kebu-marquee ${duration} linear infinite`,
                    width: "max-content",
                  }}
                >
                  <span className="pr-8 text-sm font-semibold tracking-wide">{text}</span>
                  <span aria-hidden className="pr-8 text-sm font-semibold tracking-wide">{text}</span>
                  <span aria-hidden className="pr-8 text-sm font-semibold tracking-wide">{text}</span>
                  <span aria-hidden className="pr-8 text-sm font-semibold tracking-wide">{text}</span>
                </div>
              </div>,
            );
          }
          case "editorial-hero": {
            // Legacy template fields (primaryCta, secondaryCta, overlay, textAlign, …) are read as
            // their canonical keys; edits patch the stored props (lib/create/editorial-hero-section.ts).
            const raw = normalizeLegacyEditorialHeroProps(section.props) as Record<string, unknown>;
            const p = {
              eyebrow: String(readDeviceOverride(raw, device, "eyebrow") ?? "").trim(),
              heading: String(readDeviceOverride(raw, device, "heading") ?? "Your headline here"),
              subheading: String(readDeviceOverride(raw, device, "subheading") ?? ""),
              buttonLabel: String(readDeviceOverride(raw, device, "buttonLabel") ?? ""),
              buttonHref: String(raw.buttonHref ?? "#"),
              secondaryButtonLabel: String(readDeviceOverride(raw, device, "secondaryButtonLabel") ?? "").trim(),
              secondaryButtonHref: String(raw.secondaryButtonHref ?? "#"),
              // Schema field is `imageUrl` (website-schema.ts) — `image`/`minHeight` kept as a
              // fallback for any legacy content authored against the older field names.
              image: String(raw.imageUrl ?? raw.image ?? ""),
              imageAlt: String(raw.imageAlt ?? ""),
              overlayOpacity: (raw.overlayOpacity as number | undefined) ?? 0.35,
              align: readDeviceOverride(raw, device, "align") === "center" ? "center" : "left",
              minHeight: raw.heightVh ? `${raw.heightVh}vh` : String(raw.minHeight ?? "70vh"),
            };
            const patchHero = (patch: Record<string, unknown>) =>
              // Patch the stored props, not the legacy-normalized view.
              applyDeviceAwarePatch(editor?.onPatchSection, sectionId, section.props as Record<string, unknown>, device, patch);
            const overlayBg = `rgba(0,0,0,${p.overlayOpacity})`;
            const contentMaxW = p.align === "center" ? "max-w-2xl mx-auto text-center" : "max-w-2xl";
            return wrap(
              <section
                key={key}
                className="relative flex items-end overflow-hidden"
                style={{ minHeight: p.minHeight, background: "#111" }}
              >
                {p.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={p.image}
                    alt={p.imageAlt}
                    className={`absolute inset-0 h-full w-full object-cover${motionExpressive ? " kebu-kenburns" : ""}`}
                    style={{ opacity: 1 - p.overlayOpacity * 0.3 }}
                  />
                ) : (
                  <div className="absolute inset-0" style={{ background: theme.primary }} />
                )}
                <div className="absolute inset-0" style={{ background: overlayBg }} />
                <div className={`relative z-10 w-full px-8 pb-16 pt-32 ${p.align === "center" ? "text-center" : ""}`}>
                  <div className={contentMaxW}>
                    {device !== "desktop" && editor?.inlineEdit ? (
                      <p className="mb-2 text-[10px] uppercase tracking-wider text-white/60">
                        Editing {device} copy
                      </p>
                    ) : null}
                    {p.eyebrow ? (
                      <p className="mb-4 text-xs font-semibold uppercase tracking-[0.2em] text-white/80">{p.eyebrow}</p>
                    ) : null}
                    <EditableText
                      tag="h1"
                      className="text-4xl font-bold leading-tight text-white sm:text-6xl"
                      style={{ fontFamily: cssFontStack(theme.fontDisplay) }}
                      value={p.heading}
                      editor={editor}
                      onChange={(heading) => patchHero({ heading })}
                    />
                    {p.subheading ? (
                      <EditableText
                        tag="p"
                        className="mt-5 text-base text-white/80 sm:text-lg"
                        value={p.subheading}
                        editor={editor}
                        onChange={(subheading) => patchHero({ subheading })}
                      />
                    ) : null}
                    {p.secondaryButtonLabel ? (
                      // Two calls-to-action: the second is an outline of the first, same size.
                      <div className={`mt-8 flex flex-wrap items-center gap-3${p.align === "center" ? " justify-center" : ""}`}>
                        {p.buttonLabel ? (
                          <a
                            href={p.buttonHref || "#"}
                            className="inline-block rounded-full px-7 py-3 text-sm font-bold transition-opacity hover:opacity-90"
                            style={{ background: "#fff", color: "#000" }}
                          >
                            {p.buttonLabel}
                          </a>
                        ) : null}
                        <a
                          href={p.secondaryButtonHref || "#"}
                          className="inline-block rounded-full border px-7 py-3 text-sm font-bold text-white transition-opacity hover:opacity-80"
                          style={{ borderColor: "rgba(255,255,255,0.75)" }}
                        >
                          {p.secondaryButtonLabel}
                        </a>
                      </div>
                    ) : p.buttonLabel ? (
                      <a
                        href={p.buttonHref || "#"}
                        className="mt-8 inline-block rounded-full px-7 py-3 text-sm font-bold transition-opacity hover:opacity-90"
                        style={{ background: "#fff", color: "#000" }}
                      >
                        {p.buttonLabel}
                      </a>
                    ) : null}
                  </div>
                </div>
              </section>,
            );
          }
          case "split": {
            const raw = section.props as Record<string, unknown>;
            const p = {
              heading: String(readDeviceOverride(raw, device, "heading") ?? "Your heading"),
              body: String(readDeviceOverride(raw, device, "body") ?? ""),
              buttonLabel: String(readDeviceOverride(raw, device, "buttonLabel") ?? ""),
              buttonHref: String(raw.buttonHref ?? "#"),
              image: String(raw.imageUrl ?? raw.image ?? ""),
              imageAlt: String(raw.imageAlt ?? ""),
              imagePosition: (raw.imagePosition as "left" | "right" | undefined) ?? "left",
              background: (raw.background as string | undefined) ?? "",
            };
            const patchSplit = (patch: Record<string, unknown>) =>
              applyDeviceAwarePatch(editor?.onPatchSection, sectionId, raw, device, patch);
            const imgEl = p.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={p.image}
                alt={p.imageAlt}
                className="h-full w-full object-cover"
                style={{ minHeight: 320, maxHeight: 560 }}
              />
            ) : (
              <div
                className="flex items-center justify-center text-center text-xs opacity-40"
                style={{ minHeight: 320, background: theme.primary + "22" }}
              >
                {editor ? "No image — set in section props" : null}
              </div>
            );
            const textEl = (
              <div className="flex flex-col justify-center px-8 py-14">
                {device !== "desktop" && editor?.inlineEdit ? (
                  <p className="mb-2 text-[10px] uppercase tracking-wider opacity-50">Editing {device}</p>
                ) : null}
                <EditableText
                  tag="h2"
                  className="text-3xl font-bold leading-tight"
                  style={{ fontFamily: cssFontStack(theme.fontDisplay) }}
                  value={p.heading}
                  editor={editor}
                  onChange={(heading) => patchSplit({ heading })}
                />
                {p.body ? (
                  <EditableText
                    tag="p"
                    className="mt-4 text-base leading-relaxed opacity-70"
                    value={p.body}
                    editor={editor}
                    onChange={(body) => patchSplit({ body })}
                  />
                ) : null}
                {p.buttonLabel ? (
                  <a
                    href={p.buttonHref || "#"}
                    className="kebu-cta mt-8 self-start inline-block rounded-full px-6 py-2.5 text-sm font-bold"
                  >
                    {p.buttonLabel}
                  </a>
                ) : null}
              </div>
            );
            return wrap(
              <section
                key={key}
                className="overflow-hidden"
                style={{ background: p.background || "transparent" }}
              >
                <div className="grid md:grid-cols-2">
                  {p.imagePosition === "right" ? (
                    <>
                      {textEl}
                      {imgEl}
                    </>
                  ) : (
                    <>
                      {imgEl}
                      {textEl}
                    </>
                  )}
                </div>
              </section>,
            );
          }
          case "category-tiles": {
            const p = section.props as {
              title?: string;
              items?: { label: string; image?: string; href?: string }[];
              columns?: 2 | 3 | 4;
              background?: string;
              tileBackground?: string;
              tileColor?: string;
            };
            const items = p.items?.length
              ? p.items
              : [
                  { label: "Women", href: "#" },
                  { label: "Men", href: "#" },
                  { label: "Kids", href: "#" },
                ];
            const cols = p.columns ?? 3;
            const colClass = cols === 2 ? "grid-cols-2" : cols === 4 ? "grid-cols-2 md:grid-cols-4" : "grid-cols-2 md:grid-cols-3";
            return wrap(
              <section
                key={key}
                className="py-10 px-4"
                style={{ background: p.background || "transparent" }}
              >
                {p.title ? (
                  <h2
                    className="mb-6 text-center text-xl font-bold tracking-tight"
                    style={{ fontFamily: cssFontStack(theme.fontDisplay) }}
                  >
                    {p.title}
                  </h2>
                ) : null}
                <div className={`grid gap-3 max-w-5xl mx-auto ${colClass}`}>
                  {items.map((item, i) => (
                    <a
                      key={i}
                      href={item.href || "#"}
                      className="group relative overflow-hidden rounded-xl"
                      style={{ aspectRatio: "4/5" }}
                    >
                      {item.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.image}
                          alt={item.label}
                          className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                        />
                      ) : (
                        <div
                          className="h-full w-full"
                          style={{ background: p.tileBackground || theme.primary + "18" }}
                        />
                      )}
                      <div
                        className="absolute inset-x-0 bottom-0 p-4"
                        style={{ background: "linear-gradient(to top, rgba(0,0,0,0.6), transparent)" }}
                      >
                        <p
                          className="text-sm font-bold tracking-wide"
                          style={{ color: p.tileColor || "#fff" }}
                        >
                          {item.label}
                        </p>
                      </div>
                    </a>
                  ))}
                </div>
              </section>,
            );
          }
          case "quiz": {
            const raw = section.props as Record<string, unknown>;
            const rawSteps = Array.isArray(raw.steps) ? (raw.steps as Record<string, unknown>[]) : [];
            const steps: QuizStepDef[] = rawSteps
              .filter((s) => typeof s.id === "string" && typeof s.question === "string")
              .map((s) => ({
                id: String(s.id),
                question: String(s.question),
                options: Array.isArray(s.options) ? s.options.map((o) => String(o)) : [],
                icon: typeof s.icon === "string" ? s.icon : undefined,
              }));
            return wrap(
              <QuizSection
                key={key}
                heading={String(raw.heading ?? "")}
                subheading={String(raw.subheading ?? "")}
                ctaLabel={String(raw.ctaLabel ?? "Send on WhatsApp")}
                steps={steps}
                whatsappPhone={String(raw.whatsappPhone || merchantPhone || "")}
                whatsappIntro={String(raw.whatsappIntro ?? "Hi, here are my quiz answers:")}
                fontDisplay={theme.fontDisplay}
                motionExpressive={motionExpressive}
              />,
            );
          }
          default:
            return null;
        }
      })();
  return sectionEl;
}, (previous, next) => SECTION_MEMO_FIELDS.every((key) => previous[key] === next[key]));

export function SiteRenderer({
  definition,
  mode = "live",
  pageSlug,
  siteBase = "",
  liveSubdomain,
  projectId,
  editor: sourceEditor,
  dataMode = "normal",
  nativeDocument,
}: {
  definition: WebsiteDefinition;
  mode?: "live" | "preview";
  pageSlug?: string;
  /** e.g. /sites/maylecor for multi-page links */
  siteBase?: string;
  /** Publish subdomain for shop orders (works on custom domains too). */
  liveSubdomain?: string;
  /** Required for live newsletter capture */
  projectId?: string;
  editor?: SiteRendererEditor;
  /** Africa low-data mode from DataModeProvider / public site. */
  dataMode?: DataMode;
  /** S6 render-only native source. Never projected into website-v1 content. */
  nativeDocument?: KcdDocument;
}) {
  const editor = useStableRendererEditor(sourceEditor);
  const theme = definition.theme;
  const themeKey = canonicalJson(theme);
  const nativeIndex = useMemo(() => nativeDocument ? buildIndex(nativeDocument) : null, [nativeDocument]);
  const nativeChrome = useMemo(() => nativeDocument ? canonicalSiteChrome(nativeDocument) : null, [nativeDocument]);
  /** Opt-in richer motion for aesthetics that specifically declare it — no-op for every other template. */
  const motionExpressive = theme.motion === "expressive";
  const rootRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!motionExpressive || !rootRef.current) return;
    return initScrollEntrances(rootRef.current);
  }, [motionExpressive, pageSlug]);
  /** Published pages compose for the viewport's device (Desktop during server render/hydration). */
  const viewportDevice = useViewportDevice();
  const merchantPhone = resolveMerchantWhatsApp(definition, definition.seo as SiteSeo | undefined);
  const shopCommerce = mergeSiteCommerce((definition.seo as SiteSeo | undefined)?.commerce);
  const paymentLabels = commercePaymentLabels(shopCommerce);
  const commerceKey = canonicalJson(shopCommerce);
  const page = resolvePage(definition, pageSlug);
  if (!page) return null;

  const nativePage = nativeDocument?.pages.find((candidate) => candidate.slug === page.slug);
  const hasNativePage = Boolean(nativePage && nativeIndex?.children(nativePage.id, null).some((node) => !node.type.startsWith("legacy-section:")));
  const maylecorOnly = !hasNativePage && page.sections.every((s) =>
    s.type === "maylecor-home" || s.type === "maylecor-music",
  );
  const legallyBlondeOnly = !hasNativePage && page.sections.every((s) => s.type === "legally-blonde-hero");
  const hasKdirection = page.sections.some(
    (s) => s.type === "kdirection-home" || s.type === "kdirection-page",
  );
  const hasOuestHouse = page.sections.some((s) => s.type === "ouest-house");
  const motionHeroSectionId = page.sections.find(s => s.type === "legally-blonde-hero")?.id;
  const motionHero = findMotionHeroProps(definition);
  const emailPopup = findEmailPopup(definition);
  const motionSite = motionHero !== null;
  const activeSlug = pageSlug && pageSlug !== "home" ? pageSlug : "home";
  const mayEditorial = projectId === mayProject && !editor && activeSlug !== "home";
  const viewportHome =
    motionSite && activeSlug === "home" && motionHero?.scrollMode === "viewport";

  const editingPreview = mode === "preview" && Boolean(editor);
  const motionBuilderPreview = editingPreview && motionSite;
  const themeVars = themeToCssVars(theme);
  const shellStyle = maylecorOnly
    ? {
        background: editingPreview ? "#FFE4F0" : "#000",
        color: editingPreview ? "#111" : "#fff",
        minHeight: mode === "preview" ? "100%" : "100vh",
      }
    : legallyBlondeOnly
      ? {
          background: editingPreview ? "#FFE4F0" : "#fff",
          color: "#111",
          minHeight: mode === "preview" ? "100%" : "100vh",
          ...(editingPreview
            ? { height: "100%", display: "flex", flexDirection: "column" as const }
            : {}),
        }
      : hasKdirection
        ? { background: "transparent", color: "#111", minHeight: mode === "preview" ? "100%" : "100vh" }
      : hasOuestHouse
        ? { background: "transparent", color: "#111", minHeight: mode === "preview" ? "100%" : "100vh" }
      : motionSite && activeSlug !== "home"
        ? {
            background: motionBuilderPreview ? "#FFE4F0" : "#0a0a0a",
            color: motionBuilderPreview ? "#111" : "#fff",
            minHeight: mode === "preview" ? "100%" : "100vh",
          }
        : viewportHome
          ? {
              background: "#fff",
              color: "#111",
              height: mode === "preview" ? "100%" : "100vh",
              overflow: "hidden",
            }
        : {
          background: theme.background,
          color: theme.text,
          minHeight: mode === "preview" ? "100%" : "100vh",
          fontFamily: cssFontStack(theme.fontBody),
        };

  const rootClass =
    mode === "preview"
      ? `${KEBU_SITE_ROOT_CLASS} kebu-site--preview ${dataModeSiteClass(dataMode)}`
      : `${KEBU_SITE_ROOT_CLASS} ${dataModeSiteClass(dataMode)}`;

  const sideNav = Boolean(motionSite && motionHero && parseNavLayout(motionHero.navLayout) === "side");

  const hideOuterChrome = (projectId !== mayProject || Boolean(editor)) && activeSlug === "home" && page.sections.some((section) => section.type === "legally-blonde-hero");
  const chrome =
    motionSite && motionHero && !hideOuterChrome ? (
      <MaylecorMotionChrome
        foundationPage={projectId === mayProject ? "/templates/maylecor/for-the-mayjor-good.html" : undefined}
        siteBase={siteBase}
        brandLabel={motionHero.brandLabel ?? motionHero.title}
        titleLogo={
          motionHero.showChromeLogo === false
            ? undefined
            : String(motionHero.chromeLogo ?? "").trim() ||
              "/templates/maylecor/logo-stacked.png"
        }
        showChromeLogo={motionHero.showChromeLogo !== false}
        currentSlug={activeSlug}
        accentColor={motionHero.accentColor}
        contained={mode === "preview"}
        overlayOnSite
        navLinks={sanitizeMaylecorNavLinks(motionHero.navLinks)}
        navDisplay={
          motionHero.navDisplay === "icons" || motionHero.navDisplay === "photos"
            ? motionHero.navDisplay
            : "text"
        }
        socialLinks={motionHero.socialLinks}
        navScale={motionHero.navScale}
        navSize={motionHero.navSize}
        navLayout={parseNavLayout(motionHero.navLayout)}
        onNavigate={editor?.onNavigatePage}
      />
    ) : null;

  const body = (
    <>
      {motionSite && !mayEditorial && activeSlug !== "home" ? (
        <div
          className={`border-b border-white/10 bg-black/90 px-4 py-2 backdrop-blur-md ${
            mode === "preview" ? "relative z-20" : "sticky top-[52px] z-20"
          }`}
        >
          {editor?.onNavigatePage ? (
            <button
              type="button"
              onClick={() => editor.onNavigatePage!("home")}
              className="inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.25em] text-white/80 hover:text-white"
            >
              ← Back
            </button>
          ) : (
            <a
              href={siteBase || "/"}
              className="inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.25em] text-white/80 hover:text-white"
            >
              ← Back
            </a>
          )}
        </div>
      ) : null}
      {(() => {
        // Device composition (lib/create/device-composition.ts), one DOM representation:
        //   • editor present (Builder canvas / preview iframe) — the edited device;
        //   • no editor (published page) — the viewport's device, so DOM, screen-reader and
        //     keyboard order follow the visible composition. Per-device order/visibility are
        //     also exposed to CSS, so the server render is correct before hydration.
        type LegacyRenderSection = (typeof page.sections)[number] & ComposableSection;
        type NativeRenderSection = ComposableSection & { id: string; type: "kcd-native" };
        type RenderSection = LegacyRenderSection | NativeRenderSection;
        const legacySections = new Map(page.sections.map((section) => [section.id, section]));
        const sections: RenderSection[] = nativeDocument && nativePage && nativeChrome
          ? pageRenderRoots(nativeDocument, nativePage.id, nativeChrome).map((node): RenderSection => {
              if (node.type.startsWith("legacy-section:")) {
                const legacy = legacySections.get(node.id);
                if (!legacy) throw new Error("A legacy element is missing from the render view.");
                return legacy;
              }
              return { id: node.id, type: "kcd-native", props: node.props, visibility: node.visibility };
            })
          : page.sections;
        const deviceLayouts = (page as { deviceLayouts?: PageDeviceLayouts }).deviceLayouts;
        const editDevice: BuilderDevice | undefined = editor ? (editor.editDevice ?? "desktop") : undefined;
        const responsivePlan = editDevice ? null : planResponsiveComposition(sections, deviceLayouts);
        const visibleSections: RenderSection[] = editDevice
          ? composeSectionsForDevice(sections, deviceLayouts, editDevice)
          : [...new Set(responsivePlan!.items.map((i) => i.section))];
        // Published device order may differ from this list; preserve its divider/key indices
        // without scanning all sections once per rendered item on large Builder documents.
        const visibleSectionIndices = new Map(visibleSections.map((section, index) => [section, index]));
        const renderItems: { section: RenderSection; device: BuilderDevice; item: ResponsiveRenderItem<RenderSection> | null }[] =
          editDevice
            ? visibleSections.map((section) => ({ section, device: editDevice, item: null }))
            : orderPlanForDevice(responsivePlan!.items, viewportDevice).map((item) => ({ section: item.section, device: viewportDevice, item }));

        const showInlineStack = editingPreview && Boolean(editor?.onAddSectionAfter);

        function renderDivider(afterSectionId: string | null) {
          if (!showInlineStack || !editor?.onAddSectionAfter) return null;
          return (
            <BuilderInlineSectionDivider
              afterSectionId={afterSectionId}
              selectedSectionId={editor.selectedSectionId}
              onAdd={editor.onAddSectionAfter}
            />
          );
        }

        if (showInlineStack && visibleSections.length === 0) {
          return renderDivider(null);
        }

        if (editingPreview && visibleSections.length === 0) {
          return (
            <div className="flex min-h-[50vh] flex-col items-center justify-center gap-2 px-6 py-16 text-center">
              <p className="text-sm font-semibold" style={{ color: "#1a1a1a" }}>
                This page is empty
              </p>
              <p className="max-w-sm text-xs leading-relaxed" style={{ color: "#6b6b6b" }}>
                Open Sections in the left rail and use + Add section to build this page. The canvas stays clean —
                add and remove only from the nav.
              </p>
            </div>
          );
        }

        return (
          <DeviceFlow reorders={Boolean(responsivePlan?.reorders)}>
            {renderItems.map(({ section, device, item }) => {
        const idx = visibleSectionIndices.get(section)!;
        const baseKey = section.id ?? `${section.type}-${idx}`;
        const key = baseKey;
        const sectionId = section.id ?? baseKey;
        const fillViewport =
          !editingPreview && STRUCTURAL_SECTION_TYPES.has(section.type) && visibleSections.length === 1;
        const sectionEl = section.type === "kcd-native" && nativeDocument && nativeIndex ? (
          <div data-kcd-root-id={sectionId} role="group" aria-label="Native section" tabIndex={editor?.onSelectSection ? 0 : undefined}
            style={editor?.selectedSectionId === sectionId ? { outline: "2px solid #00C851", outlineOffset: -2 } : undefined}
            onClick={editor?.onSelectSection ? (event) => {
              const target = event.target instanceof Element ? event.target.closest("[data-kcd-node-id]") : null;
              event.preventDefault(); event.stopPropagation(); editor.onSelectSection?.(target?.getAttribute("data-kcd-node-id") ?? sectionId);
            } : undefined}
            onKeyDown={editor?.onSelectSection ? (event) => { if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); editor.onSelectSection?.(sectionId); } } : undefined}>
            {editor?.selectedSectionId && isNodeId(editor.selectedSectionId) ? <style>{`[data-kcd-root-id="${sectionId}"] [data-kcd-node-id="${editor.selectedSectionId}"] { outline: 2px solid #00C851; outline-offset: 2px; }`}</style> : null}
            <KcdNodeErrorBoundary revision={nativeDocument}>
              <KcdPrimitiveSubtree document={nativeDocument} rootId={sectionId as NodeId} device={device} index={nativeIndex} siteBase={siteBase} responsive={!editDevice} />
            </KcdNodeErrorBoundary>
            {editor?.onSpatialChange ? <KcdSpatialControls document={nativeDocument} rootId={sectionId as NodeId} selectedId={editor.selectedSectionId} device={device} onChange={editor.onSpatialChange} /> : null}
          </div>
        ) : section.type !== "kcd-native" ? (
          <LegacySectionView section={section} sectionId={sectionId} fillViewport={fillViewport}
            device={device} editor={editor} theme={theme} themeKey={themeKey} commerceKey={commerceKey}
            siteBase={siteBase} projectId={projectId} liveSubdomain={liveSubdomain} mode={mode}
            activeSlug={activeSlug} motionExpressive={motionExpressive} dataMode={dataMode}
            merchantPhone={merchantPhone} shopCommerce={shopCommerce} paymentLabels={paymentLabels} siteTitle={definition.title}
            definition={editor ? undefined : definition} />
        ) : null;
      if (item && responsivePlan?.varies) {
        return (
          <div key={key} className={responsiveItemClassName(item.showOn)} style={responsiveItemStyle(item.order) as CSSProperties}>
            {sectionEl}
          </div>
        );
      }
      return (
        <Fragment key={key}>
          {renderDivider(idx === 0 ? null : visibleSections[idx - 1]?.id ?? null)}
          {sectionEl}
        </Fragment>
      );
    })}
            {showInlineStack && visibleSections.length > 0
              ? renderDivider(visibleSections[visibleSections.length - 1]?.id ?? null)
              : null}
          </DeviceFlow>
        );
      })()}
      {motionSite && motionHero ? (
        <MaylecorSiteFooter
          brandLabel={motionHero.brandLabel ?? motionHero.title}
          accentColor={motionHero.accentColor}
          socialLinks={motionHero.socialLinks}
          siteBase={siteBase}
          paddingTop={motionHero.embeddedFooterPaddingTop ?? 20}
          paddingBottom={motionHero.embeddedFooterPaddingBottom ?? 20}
          editing={editingPreview}
          selected={editor?.selectedElement?.elementId === "siteFooter"}
          onSelect={
            editingPreview && editor?.onSelectElement && motionHeroSectionId
              ? () =>
                  editor.onSelectElement?.({
                    sectionId: motionHeroSectionId,
                    elementId: "siteFooter",
                    kind: "control",
                    label: "Footer",
                  })
              : undefined
          }
          onResize={
            editingPreview && editor?.onPatchSection && motionHeroSectionId
              ? (patch) => editor.onPatchSection?.(motionHeroSectionId, patch)
              : undefined
          }
        />
      ) : null}
    </>
  );

  return (
    <div
      ref={rootRef}
      className={`${rootClass} relative${
        // Self-hosted theme fonts (Ultra/Offline data modes keep system fonts — nothing to download).
        preferSystemFonts(dataMode) ? "" : ` ${THEME_FONT_VARIABLE_CLASSES}`
      }${sideNav ? " md:flex md:flex-row md:items-stretch" : ""}${
        editingPreview && !sideNav ? " flex min-h-full flex-col" : ""
      }`}
      data-kebu-button={theme.buttonStyle ?? "solid"}
      data-kebu-aesthetic={theme.aestheticId}
      key={editingPreview?"editor":page.slug}
      data-kebu-entrance={editingPreview?"none":theme.entrance??(projectId===mayProject?"focus":"none")}
      data-kebu-page={page.slug}
      style={{
        ...themeVars,
        ...shellStyle,
        animationDuration:(theme.entranceMs??850)+"ms",
        width: "100%",
        maxWidth: "100%",
        overflowX: "clip" as const,
      }}
    >
      {theme.customCss ? <style>{theme.customCss}</style> : null}
      {theme.aestheticId === "may-reference" && motionExpressive && !editingPreview ? <MayPageEffects key={page.slug} pageSlug={page.slug} /> : null}
      {projectId === mayProject && !editor ? <div className="may-top">{chrome}</div> : chrome}
      {mayEditorial ? (
        <div className="ml-editorial-page min-w-0 flex-1" data-chapter={activeSlug}>
          <div className="ml-editorial-masthead" aria-hidden="true">
            <p>{activeSlug==="mays-world"?"May’s World":activeSlug==="may-by-may"?"May by May":activeSlug==="mayjor-good"?"Mayjor Good":page.title}</p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/templates/maylecor/may-figure.png" alt="" />
          </div>
          {body}
        </div>
      ) : sideNav ? (
        <div className="min-w-0 flex-1">{body}</div>
      ) : editingPreview ? (
        <div className="min-h-0 flex-1">{body}</div>
      ) : (
        body
      )}
      {emailPopup && emailPopup.props.enabled !== false ? (
        <SiteEmailPopup
          projectId={mode === "live" ? projectId : undefined}
          sectionId={emailPopup.sectionId}
          preview={mode === "preview"}
          props={emailPopup.props}
        />
      ) : null}
      {(() => {
        const cartSub =
          mode === "live" ? (liveSubdomain ?? liveSubdomainFromBase(siteBase)) : null;
        const shopReady = definitionHasShop(definition);
        return cartSub && shopReady && !editor ? (
          <PublicShopCart subdomain={cartSub} commerce={shopCommerce} preview={false} />
        ) : null;
      })()}
      {(() => {
        const liveSub = mode === "live" ? (liveSubdomain ?? liveSubdomainFromBase(siteBase)) : null;
        return liveSub && shopCommerce.assistantEnabled && !editor ? (
          <PublicShopAssistantWidget subdomain={liveSub} commerce={shopCommerce} />
        ) : null;
      })()}
    </div>
  );
}
