import { z } from "zod";
import { stickerSpecSchema } from "./sticker-kit";
import { STICKER_ANIMATIONS } from "./sticker-animation";

export const STICKER_COLLECTIONS_TABLE_MISSING =
  "Sticker collections aren't set up yet. Apply the sticker-collections rollout.";

export const stickerCollectionItemSchema = z.object({
  id: z.string().trim().min(1).max(60),
  spec: stickerSpecSchema,
  animation: z.enum(STICKER_ANIMATIONS).default("none"),
  label: z.string().trim().max(60).default(""),
});
export type StickerCollectionItem = z.infer<typeof stickerCollectionItemSchema>;

export const stickerCollectionInputSchema = z.object({
  name: z.string().trim().min(1).max(80).default("My stickers"),
  businessId: z.string().uuid().nullable().optional(),
  items: z.array(stickerCollectionItemSchema).max(200).default([]),
});
export type StickerCollectionInput = z.infer<typeof stickerCollectionInputSchema>;

export type StickerCollectionRow = {
  id: string;
  owner_id: string;
  business_id: string | null;
  name: string;
  items: StickerCollectionItem[];
  created_at: string;
  updated_at: string;
};

export const STICKER_COLLECTION_SELECT = "id, owner_id, business_id, name, items, created_at, updated_at";
