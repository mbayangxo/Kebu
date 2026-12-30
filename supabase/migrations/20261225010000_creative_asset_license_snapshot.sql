-- Creator Business Workspace (roadmap §11) — a real licensing/attribution record for a
-- creative-asset acquisition, reusing the existing Asset marketplace tables (no parallel
-- commerce system). Real gap this closes: `marketplace_creative_assets.license_note` is a
-- free-text field on the LISTING, editable by the seller at any time. A buyer's own
-- `creative_asset_library` row never recorded what that note actually said at the moment they
-- acquired it — only a live read off the listing, which means a seller editing their note
-- could silently change what every past buyer appears to have been granted, with no record of
-- what was actually agreed to. This adds a nullable, purely additive `license_terms` column
-- to snapshot the note's real text at acquisition time onto the buyer's own permanent row.
--
-- Nullable, not backfilled: an existing row predates this column and has no snapshot to
-- recover (the note it was acquired under may already have changed) — the application layer
-- must treat `license_terms is null` as "acquired before this feature; show the current
-- listing note with that caveat," never assume it's equivalent to today's note.

alter table public.creative_asset_library
  add column if not exists license_terms jsonb;

comment on column public.creative_asset_library.license_terms is
  'Real snapshot of the asset''s license_note text and capture time, taken at acquisition — see lib/studio/creative-asset-license.ts. Null for rows acquired before this column existed.';
