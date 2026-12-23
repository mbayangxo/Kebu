export const SITE_ASSET_SPECS = {
  favicon: {
    label: "Favicon",
    hint: "Square PNG — 64×64 or 128×128 px works best.",
    accept: "image/png,image/jpeg,image/webp,image/x-icon",
    maxBytes: 512_000,
    storageKind: "image" as const,
  },
  logo: {
    label: "Site logo",
    hint: "PNG with transparent background — 512×512 px recommended.",
    accept: "image/png,image/webp,image/jpeg",
    maxBytes: 2_000_000,
    storageKind: "image" as const,
  },
  ogImage: {
    label: "Social preview image",
    hint: "1200×630 px — shows when you share the link on WhatsApp, Instagram, etc.",
    accept: "image/png,image/jpeg,image/webp",
    maxBytes: 3_000_000,
    storageKind: "image" as const,
  },
  product: {
    label: "Product photo",
    hint: "Square or 4:5 — at least 800×800 px for a sharp catalog.",
    accept: "image/png,image/jpeg,image/webp",
    maxBytes: 3_000_000,
    storageKind: "image" as const,
  },
  section: {
    label: "Image",
    hint: "JPG or transparent PNG cutout — keep under 5 MB. iPhone: use JPEG (not HEIC).",
    accept: "image/png,image/jpeg,image/jpg,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif",
    maxBytes: 5_000_000,
    storageKind: "image" as const,
  },
  audio: {
    label: "Music / audio file",
    hint: "MP3, M4A, WAV, or OGG from your computer — up to 25 MB.",
    accept: "audio/mpeg,audio/mp3,audio/mp4,audio/aac,audio/wav,audio/x-wav,audio/ogg,audio/webm,.mp3,.m4a,.wav,.ogg",
    maxBytes: 25_000_000,
    storageKind: "audio" as const,
  },
  model: {
    label: "3D model (GLB)",
    hint: "glTF Binary (.glb) with textures embedded — up to 25 MB.",
    accept: ".glb,model/gltf-binary",
    maxBytes: 25 * 1024 * 1024,
    // website_assets.kind keeps its existing vocabulary; the .glb URL identifies models.
    storageKind: "file" as const,
  },
  space: {
    label: "3D package",
    hint: "A Kebu 3D environment, object or animation (.kebu-space.json) — up to 600 KB.",
    accept: ".json,application/json",
    maxBytes: 600_000,
    // Validated against the 3D space schemas on upload; the .kebu-space.json URL identifies it.
    storageKind: "file" as const,
  },
  video: {
    label: "Video file",
    hint: "MP4 or WebM from your computer — up to 50 MB. Compress for slow networks.",
    accept: "video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov",
    maxBytes: 50_000_000,
    storageKind: "video" as const,
  },
} as const;

export type SiteAssetKind = keyof typeof SITE_ASSET_SPECS;

const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  ico: "image/x-icon",
  heic: "image/heic",
  heif: "image/heif",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  ogg: "audio/ogg",
  aac: "audio/aac",
  mp4: "video/mp4",
  glb: "model/gltf-binary",
  webm: "video/webm",
  mov: "video/quicktime",
};

/** Normalize browser quirks (image/jpg, empty, octet-stream) for Supabase bucket rules. */
export function normalizeMimeType(mime: string): string {
  const m = mime.toLowerCase().trim();
  if (m === "image/jpg" || m === "image/pjpeg") return "image/jpeg";
  if (m === "image/x-png") return "image/png";
  return m;
}

export function guessContentType(file: File): string {
  const raw = (file.type || "").toLowerCase().trim();
  if (raw && raw !== "application/octet-stream") {
    return normalizeMimeType(raw);
  }
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return MIME_BY_EXT[ext] ?? "application/octet-stream";
}

export function isHeicLike(file: File): boolean {
  const t = guessContentType(file);
  if (t === "image/heic" || t === "image/heif") return true;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return ext === "heic" || ext === "heif";
}

export function isHostedMediaUrl(src: string): boolean {
  const s = src.trim().toLowerCase();
  return (
    s.endsWith(".mp3") ||
    s.endsWith(".m4a") ||
    s.endsWith(".wav") ||
    s.endsWith(".ogg") ||
    s.endsWith(".aac") ||
    s.endsWith(".mp4") ||
    s.endsWith(".webm") ||
    s.endsWith(".mov") ||
    s.includes("/storage/v1/object/public/site-assets/")
  );
}

export function isDirectAudioUrl(src: string): boolean {
  return /\.(mp3|m4a|wav|ogg|aac|webm)(\?|$)/i.test(src) || isHostedMediaUrl(src);
}

export function isDirectVideoUrl(src: string): boolean {
  // Image files are never video, even when hosted on site-assets
  if (/\.(png|jpg|jpeg|webp|gif|svg|heic|heif|avif)(\?|$)/i.test(src)) return false;
  return /\.(mp4|webm|mov)(\?|$)/i.test(src) || (isHostedMediaUrl(src) && !isDirectAudioUrl(src));
}

/** Builder-side switch: Model uploads stay hidden until the storage rollout is applied. */
export function modelUploadsEnabled(): boolean {
  return process.env.NEXT_PUBLIC_KEBU_MODEL_UPLOADS === "enabled";
}

export function isModelAssetUrl(src: string): boolean {
  return /\.glb(?:[?#]|$)/i.test(src.trim());
}
