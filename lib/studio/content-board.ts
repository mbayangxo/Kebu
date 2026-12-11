import { z } from "zod";

export const CONTENT_CHANNELS = ["Instagram", "Facebook", "TikTok", "YouTube", "LinkedIn", "X", "Other"] as const;
export const CONTENT_STATES = ["draft", "review", "approved", "handoff", "posted"] as const;
export type ContentState = (typeof CONTENT_STATES)[number];
export const CONTENT_LABEL: Record<ContentState, string> = { draft: "Draft", review: "In review", approved: "Approved", handoff: "Ready for manual posting", posted: "Marked posted manually" };
export const NEXT_CONTENT_STATE: Partial<Record<ContentState, ContentState>> = { draft: "review", review: "approved", approved: "handoff", handoff: "posted" };
export const contentDraft = z.strictObject({
  title: z.string().trim().min(1).max(120),
  caption: z.string().trim().max(2200),
  channel: z.enum(CONTENT_CHANNELS),
  date: z.iso.date(),
  designId: z.uuid().nullable(),
  videoId: z.uuid().nullable(),
  handoff: z.string().trim().max(500),
}).refine((value) => !(value.designId && value.videoId));
export type ContentDraft = z.infer<typeof contentDraft>;
export type ContentCard = ContentDraft & { id: string; status: ContentState };

export function contentWeek(day: string, offset = 0) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7 + offset * 7);
  return Array.from({ length: 7 }, (_, index) => {
    const next = new Date(date);
    next.setUTCDate(next.getUTCDate() + index);
    return next.toISOString().slice(0, 10);
  });
}
