-- AI Independence — real account-level and project-level AI enable/disable
-- toggles, per the owner's "KEBU — AI Independence, Professional Autonomy
-- and Platform Resilience" directive (2026-12-29/30).
--
-- Both default to TRUE: AI stays on exactly as it behaves today for every
-- existing account and project, and turning either one off is an explicit,
-- reversible choice, never a silent migration-time change. Turning AI off
-- must never block ordinary editing, rendering, asset export or publishing
-- -- only the AI-specific surfaces that read this column (Yande chat,
-- generation, structured edit-suggestions) are affected. See
-- lib/yande/ai-independence.ts for the one shared enforcement function
-- every such caller uses, and docs/audits/KEBU-AI-INDEPENDENCE-TOGGLE.md
-- for exactly which callers already check it and which do not yet.

ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS ai_enabled BOOLEAN NOT NULL DEFAULT TRUE;

COMMENT ON COLUMN public.user_profiles.ai_enabled IS
  'Account-level AI Independence toggle. FALSE: no Yande/AI request is made for anything this user does, account-wide (no model call, no credential use, no inference charge, no project data sent to any AI provider). Manual editing, rendering, asset export and publishing are unaffected. Already-published AI-generated content keeps working and stays fully editable through the ordinary manual path when this is FALSE.';

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS ai_enabled BOOLEAN NOT NULL DEFAULT TRUE;

COMMENT ON COLUMN public.projects.ai_enabled IS
  'Project-level AI Independence toggle. FALSE: no Yande/AI request is made for this specific project, regardless of the owner''s account-level setting. The effective setting is account_enabled AND project_enabled: either level can turn AI off for this project; neither level can turn it back on if the other is off. Manual editing, rendering, asset export and publishing of this project are unaffected.';
