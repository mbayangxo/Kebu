-- Yande Customer Agent (Task 3 — docs/YANDE-AND-BUILDER.md's "Yande Customer:
-- site customer-service agent" row, previously "NOT IMPLEMENTED — no live
-- agent until catalog + policies + authz"). This is the live-toggle column:
-- a per-project on/off switch, read directly off `projects` at request time
-- (not baked into a published deployment snapshot), the same pattern this
-- repo already uses for `site_password_enabled` — flipping it takes effect
-- immediately, with no re-publish required.
--
-- The agent itself only ever answers from this project's real
-- `project_products` catalog and its own published FAQ/Shipping/Returns/
-- Privacy/Terms pages (read from the live deployment snapshot, so it never
-- leaks an unpublished draft edit) — see lib/yande/customer-knowledge.ts.
-- It cannot place orders, issue refunds, cancel orders or touch payments;
-- those stay explicit, human actions, per docs/YANDE-AND-BUILDER.md's own
-- "Dangerous actions ... require explicit permission" rule.

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS yande_customer_agent_enabled BOOLEAN NOT NULL DEFAULT FALSE;

COMMENT ON COLUMN public.projects.yande_customer_agent_enabled IS
  'When true, the published site shows a live Yande customer-service chat widget, grounded only in this project''s real Shop catalog and published FAQ/policy page content. No new RLS needed: the existing project-editor policies already govern this column like any other project field.';
