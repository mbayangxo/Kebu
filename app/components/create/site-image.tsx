"use client";

import NextImage, { type ImageProps as NextImageProps } from "next/image";
import { useState } from "react";

/**
 * Shared image element for every Builder-generated public site.
 *
 * Root-cause fix for: Builder sites were requesting full-resolution source
 * files (e.g. an 819x1024 portrait) for small display slots (e.g. 150x199)
 * and shrinking them down purely with CSS — four to eight times the bytes
 * actually needed, on every page, for every visitor.
 *
 * This wraps `next/image` so every call site gets, for free and from one
 * place:
 *  - real server-side resizing to the slot's actual rendered size
 *    (Vercel's built-in image optimizer in production — no extra
 *    infrastructure — and the Next.js dev-server optimizer locally),
 *  - responsive `srcset`/`sizes` so phones never download desktop-sized
 *    assets,
 *  - modern-format negotiation (AVIF/WebP, configured in next.config.ts)
 *    with automatic fallback,
 *  - lazy loading below the fold by default (the same default `next/image`
 *    already gives you — `loading="lazy"` unless `preload` is set).
 *
 * Use exactly like `next/image`: either pass `fill` (with a sized,
 * `position: relative`/`absolute` ancestor) or explicit `width`+`height`.
 *
 * `fallbackSrc` swaps to a known-good URL if the primary `src` 404s/errors
 * (e.g. a deleted upload) — the same recovery plain `<img onError>` call
 * sites used, kept so swapping the element doesn't regress that behavior.
 */
export type SiteImageProps = Omit<NextImageProps, "src" | "alt"> & {
  src: string | null | undefined;
  alt: string;
  fallbackSrc?: string;
};

export function SiteImage({ src, alt, fallbackSrc, onError, ...rest }: SiteImageProps) {
  const [failed, setFailed] = useState(false);
  const resolved = (failed && fallbackSrc ? fallbackSrc : src)?.trim();
  if (!resolved) return null;
  return (
    <NextImage
      src={resolved}
      alt={alt}
      onError={(event) => {
        if (fallbackSrc && resolved !== fallbackSrc) setFailed(true);
        onError?.(event);
      }}
      {...rest}
    />
  );
}
