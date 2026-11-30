"use client";

import { SocialPlatformIcon } from "./social-link-icon";
import { SiteImage } from "@/app/components/create/site-image";
import { nextImageUrl } from "@/lib/create/image-transforms";

import { useEffect, useRef, useState } from "react";
import {
  EditableSocialRail,
  socialRailStyleFromProps,
  type SocialLinkItem,
} from "@/app/components/create/editable-social-rail";
import "./artist-motion.css";

export type MaylecorHomeProps = {
  artistName: string;
  backgroundImage: string;
  portraitMain: string;
  collageTop: string;
  collageMiddle: string;
  logoBanner: string;
  bottomLeft: string;
  bottomRight: string;
  logoSmall: string;
  ctaLabel: string;
  musicPageSlug: string;
  homeLogoHref: string;
  socialLinks: SocialLinkItem[];
  socialRailVisible?: boolean;
  socialRailBg?: string;
  socialRailLeftPct?: number;
  socialRailTopPct?: number;
  socialRailIconSize?: number;
  motionEnabled?: boolean;
};

type EditorHooks = {
  sectionId?: string;
  onPatchSection?: (sectionId: string, patch: Record<string, unknown>) => void;
  onSelectSection?: (sectionId: string) => void;
};

export function MaylecorHomeLayout({
  props,
  siteBase = "",
  sectionId,
  editor,
}: {
  props: MaylecorHomeProps;
  siteBase?: string;
  sectionId?: string;
  editor?: EditorHooks;
}) {
  const musicHref = siteBase ? `${siteBase}/${props.musicPageSlug}` : `/${props.musicPageSlug}`;
  const motion = props.motionEnabled !== false;
  const rootRef = useRef<HTMLDivElement>(null);
  const [scrollY, setScrollY] = useState(0);
  const editing = Boolean(editor?.onPatchSection && sectionId);

  useEffect(() => {
    if (!motion) return;
    const onScroll = () => setScrollY(window.scrollY);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [motion]);

  const motionClass = motion ? "artist-motion-on" : "";
  const bgShift = motion ? scrollY * 0.25 : 0;
  const bottomShift = motion ? scrollY * 0.08 : 0;

  return (
    <div id="top" ref={rootRef} className={`relative min-h-screen bg-black text-white ${motionClass}`}>
      <EditableSocialRail
        links={props.socialLinks ?? []}
        style={socialRailStyleFromProps(props as unknown as Record<string, unknown>)}
        editing={editing}
        onSelect={sectionId && editor?.onSelectSection ? () => editor.onSelectSection!(sectionId) : undefined}
        onPatch={
          sectionId && editor?.onPatchSection
            ? (patch) => editor.onPatchSection!(sectionId, patch)
            : undefined
        }
      />
      <div className="relative min-h-screen">
        <div
          className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-40 blur-md"
          style={{
            // Already blurred (`blur-md`) — fine detail is discarded anyway, so a
            // much smaller real resize is visually identical at a fraction of the bytes.
            backgroundImage: `url(${nextImageUrl(props.backgroundImage, 768)})`,
            transform: motion ? undefined : `scale(1.08)`,
            animation: motion ? `maylecor-kenburns 18s ease-in-out infinite alternate` : undefined,
            top: motion ? undefined : `${bgShift}px`,
          }}
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/30 via-black/60 to-black" />

        <div className="relative mx-auto max-w-6xl px-4 pb-16 pt-8 sm:px-8 sm:pt-12">
          <div className="relative mx-auto mb-8 flex min-h-[280px] max-w-4xl flex-col items-center justify-center sm:min-h-[420px] md:min-h-[520px]">
            <div
              className="relative w-full max-w-md sm:max-w-lg"
              style={{ animation: motion ? "maylecor-fade-up 1.2s ease-out both" : undefined }}
            >
              {props.collageTop ? (
                <div
                  className="absolute -top-4 right-0 z-10 w-[52%] shadow-2xl"
                  style={{
                    aspectRatio: "819 / 1024",
                    animation: motion ? "maylecor-float-a 8s ease-in-out infinite" : undefined,
                  }}
                >
                  <SiteImage src={props.collageTop} alt="" fill sizes="30vw" className="object-cover" />
                </div>
              ) : null}
              {props.portraitMain ? (
                <div
                  className="relative z-20 mx-auto w-[58%] shadow-2xl"
                  style={{
                    aspectRatio: "360 / 655",
                    animation: motion ? "maylecor-float-portrait 6s ease-in-out infinite" : undefined,
                  }}
                >
                  <SiteImage src={props.portraitMain} alt={props.artistName} fill sizes="34vw" className="object-cover" />
                </div>
              ) : null}
              {props.collageMiddle ? (
                <div
                  className="absolute bottom-0 left-0 z-10 w-[55%] shadow-2xl"
                  style={{
                    aspectRatio: "360 / 655",
                    animation: motion ? "maylecor-float-b 7s ease-in-out infinite" : undefined,
                  }}
                >
                  <SiteImage src={props.collageMiddle} alt="" fill sizes="32vw" className="object-cover" />
                </div>
              ) : null}
            </div>
          </div>

          <div
            className="mb-10 text-center"
            style={{ animation: motion ? "maylecor-fade-up 1.4s ease-out 0.2s both" : undefined }}
          >
            <a
              href={musicHref}
              className="inline-block border border-white/30 bg-black/50 px-6 py-4 text-xs font-semibold tracking-[0.35em] text-white transition hover:scale-[1.02] hover:bg-white hover:text-black sm:text-sm"
              onClick={(e) => editing && e.preventDefault()}
            >
              {props.ctaLabel}
            </a>
          </div>

          {props.logoBanner ? (
            <a
              href={props.homeLogoHref || "#top"}
              className="relative mx-auto mb-12 block w-full max-w-md"
              style={{
                aspectRatio: "512 / 412",
                animation: motion ? "maylecor-fade-up 1.5s ease-out 0.35s both" : undefined,
              }}
              onClick={(e) => editing && e.preventDefault()}
            >
              <SiteImage src={props.logoBanner} alt={props.artistName} fill sizes="28rem" className="object-contain" />
            </a>
          ) : null}

          <div
            className="grid items-end gap-4 sm:grid-cols-2 sm:gap-6"
            style={{
              transform: motion ? `translate3d(0, ${-bottomShift}px, 0)` : undefined,
            }}
          >
            {props.bottomLeft ? (
              <div className="relative w-full shadow-xl" style={{ aspectRatio: "819 / 1024" }}>
                <SiteImage src={props.bottomLeft} alt="" fill sizes="(max-width: 640px) 100vw, 50vw" className="object-cover" />
              </div>
            ) : (
              <div className="aspect-[3/4] bg-white/5" />
            )}
            {props.bottomRight ? (
              <div className="relative w-full shadow-xl" style={{ aspectRatio: "360 / 655" }}>
                <SiteImage src={props.bottomRight} alt="" fill sizes="(max-width: 640px) 100vw, 50vw" className="object-cover" />
              </div>
            ) : (
              <div className="aspect-[3/4] bg-white/5" />
            )}
          </div>

          {props.logoSmall ? (
            <div className="mt-10 flex justify-center">
              <SiteImage
                src={props.logoSmall}
                alt=""
                width={124}
                height={100}
                className="h-16 w-auto object-contain opacity-90 sm:h-24"
              />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export type MaylecorTrackLink = {
  platform: "spotify" | "apple" | "youtube" | "soundcloud" | "other";
  href?: string;
};

export type MaylecorTrack = {
  id: string;
  title: string;
  coverUrl?: string;
  links?: MaylecorTrackLink[];
};

export type MaylecorMusicProps = {
  artistName: string;
  albumArt: string;
  homePageSlug: string;
  tracks?: MaylecorTrack[];
  socialLinks: SocialLinkItem[];
  socialRailVisible?: boolean;
  socialRailBg?: string;
  socialRailLeftPct?: number;
  socialRailTopPct?: number;
  socialRailIconSize?: number;
  motionEnabled?: boolean;
};

const PLATFORM_LABEL: Record<string, string> = {
  spotify: "Spotify",
  apple: "Apple Music",
  youtube: "YouTube",
  soundcloud: "SoundCloud",
  other: "Listen",
};


export function MaylecorMusicLayout({
  props,
  siteBase = "",
  sectionId,
  editor,
}: {
  props: MaylecorMusicProps;
  siteBase?: string;
  sectionId?: string;
  editor?: EditorHooks;
}) {
  const homeHref = siteBase ? `${siteBase}` : `/${props.homePageSlug}`;
  const motion = props.motionEnabled !== false;
  const editing = Boolean(editor?.onPatchSection && sectionId);
  const tracks = props.tracks?.length ? props.tracks : [];

  function patchTrack(trackId: string, patch: Partial<MaylecorTrack>) {
    if (!sectionId || !editor?.onPatchSection) return;
    const next = tracks.map((t) => (t.id === trackId ? { ...t, ...patch } : t));
    editor.onPatchSection(sectionId, { tracks: next });
  }

  function patchLink(trackId: string, platform: string, href: string) {
    if (!sectionId || !editor?.onPatchSection) return;
    const next = tracks.map((t) => {
      if (t.id !== trackId) return t;
      const links = [...(t.links ?? [])];
      const idx = links.findIndex((l) => l.platform === platform);
      if (idx >= 0) links[idx] = { ...links[idx]!, href };
      else links.push({ platform: platform as MaylecorTrackLink["platform"], href });
      return { ...t, links };
    });
    editor.onPatchSection(sectionId, { tracks: next });
  }

  return (
    <div className={`relative min-h-screen bg-black text-white ${motion ? "artist-motion-on" : ""}`}>
      <EditableSocialRail
        links={props.socialLinks ?? []}
        style={socialRailStyleFromProps(props as unknown as Record<string, unknown>)}
        editing={editing}
        siteBase={editing ? undefined : homeHref}
        onSelect={sectionId && editor?.onSelectSection ? () => editor.onSelectSection!(sectionId) : undefined}
        onPatch={
          sectionId && editor?.onPatchSection
            ? (patch) => editor.onPatchSection!(sectionId, patch)
            : undefined
        }
      />
      <div className="relative mx-auto flex min-h-screen max-w-3xl flex-col px-5 py-16">
        <a
          href={homeHref}
          className="mb-8 text-[10px] uppercase tracking-[0.3em] text-white/60 hover:text-white"
          onClick={(e) => editing && e.preventDefault()}
        >
          ← {props.artistName}
        </a>
        {props.albumArt ? (
          <SiteImage
            src={props.albumArt}
            alt={`${props.artistName} — music`}
            width={512}
            height={412}
            className="mx-auto mb-10 h-auto max-w-[90vw] object-contain sm:max-w-md"
            style={{
              animation: motion ? "maylecor-float-portrait 5s ease-in-out infinite" : undefined,
            }}
          />
        ) : editing ? (
          <div className="mx-auto mb-8 flex h-40 w-80 items-center justify-center border border-white/20 text-sm text-white/50">
            Add album art URL in the editor
          </div>
        ) : null}
        <p className="mb-6 text-center text-[10px] uppercase tracking-[0.4em] text-white/50">Music</p>

        <ul className="space-y-5">
          {tracks.map((track) => (
            <li key={track.id} className="rounded-2xl border border-white/15 bg-white/[0.04] p-4">
              <div className="flex flex-wrap items-center gap-4">
                {track.coverUrl ? (
                  <SiteImage src={track.coverUrl} alt="" width={64} height={64} className="h-16 w-16 rounded-lg object-cover" />
                ) : (
                  <div className="flex h-16 w-16 items-center justify-center rounded-lg bg-white/10 text-[10px] text-white/40">
                    Cover
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  {editing ? (
                    <input
                      value={track.title}
                      onChange={(e) => patchTrack(track.id, { title: e.target.value })}
                      className="w-full rounded-lg border border-white/20 bg-black/40 px-2 py-1 text-sm font-semibold"
                    />
                  ) : (
                    <p className="truncate text-sm font-semibold">{track.title}</p>
                  )}
                  <p className="mt-2 text-[10px] uppercase tracking-wider text-white/45">Listen on</p>
                  <div className="mt-1.5 flex flex-wrap gap-2">
                    {(track.links ?? []).map((link) => {
                      const href = (link.href ?? "").trim();
                      if (editing) {
                        return (
                          <label key={link.platform} className="flex min-w-[10rem] flex-col gap-0.5">
                            <span className="text-[9px] uppercase text-white/40">
                              {PLATFORM_LABEL[link.platform] ?? link.platform}
                            </span>
                            <input
                              value={href}
                              placeholder="https://…"
                              onChange={(e) => patchLink(track.id, link.platform, e.target.value)}
                              className="rounded border border-white/20 bg-black/50 px-1.5 py-1 text-[11px]"
                            />
                          </label>
                        );
                      }
                      if (!href) return null;
                      return (
                        <a
                          key={link.platform}
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-full border border-white/20 px-3 py-1.5 text-[11px] font-semibold text-white/90 transition hover:border-[#E9006B] hover:text-white"
                          aria-label={`${PLATFORM_LABEL[link.platform]} — ${track.title}`}
                        >
                          <SocialPlatformIcon platform={link.platform} />
                          {PLATFORM_LABEL[link.platform] ?? "Listen"}
                        </a>
                      );
                    })}
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ul>

        {editing ? (
          <p className="mt-6 text-center text-[11px] text-white/45">
            Paste Spotify / Apple Music / YouTube / SoundCloud links per song. Empty links stay hidden live.
          </p>
        ) : null}
      </div>
    </div>
  );
}
