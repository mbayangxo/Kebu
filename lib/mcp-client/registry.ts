/**
 * The known candidate external MCP servers Kebu could connect to as a client (D51), with an
 * honest assessment of which ones Kebu already has a direct SDK integration for — per the
 * directive's own instruction to check this before assuming MCP is the right fit. **No entry
 * here has a live credential configured; this is the foundation's registry shape, not a set of
 * active connections.** Grepped against the real `package.json` before writing this (2026-12-29):
 * `@supabase/supabase-js` and `playwright` are real direct dependencies; no Figma, Blender,
 * Vercel-management, or GitHub (Octokit) SDK is.
 */
export interface McpClientRegistryEntry {
  id: "figma" | "blender" | "playwright" | "supabase" | "vercel" | "github";
  displayName: string;
  /** Does Kebu already have a direct, non-MCP SDK integration for this surface? If true, say exactly what it already covers and why MCP would (or wouldn't) still add something. */
  existingDirectIntegration: { present: boolean; detail: string };
  /** What Kebu would concretely use this connection for, scoped to Kebu's own real workflows — never a speculative "everything this server can do". */
  concreteUseCase: string;
  /** The least-privilege tool allowlist this integration should request — never broader than concreteUseCase needs. Left empty until the real external server's own tools/list is read for real (see "status" below) rather than guessed at from documentation alone. */
  suggestedAllowedTools: string[];
  status: "foundation_only_no_live_connection";
}

export const MCP_CLIENT_REGISTRY: McpClientRegistryEntry[] = [
  {
    id: "figma",
    displayName: "Figma",
    existingDirectIntegration: {
      present: false,
      detail: "No Figma SDK or API client anywhere in this codebase. Kebu's own design surfaces (Studio canvas, Builder) are native, not Figma-backed, so this would be a genuinely new capability (importing a Figma file's layers/frames as design-reference input), not a duplicate of something Kebu already does.",
    },
    concreteUseCase: "Read-only import of a Figma frame's layer tree/styles as a Visual Reference Intelligence input (queue item #10) — never a round-trip editor, never a write back to the designer's real Figma file.",
    suggestedAllowedTools: [],
    status: "foundation_only_no_live_connection",
  },
  {
    id: "blender",
    displayName: "Blender",
    existingDirectIntegration: {
      present: false,
      detail: "No Blender integration anywhere in this codebase. Kebu's own 3D (immersive-space engine, D34) is three.js/WebGL-based and fully separate from Blender's own scene format.",
    },
    concreteUseCase: "A future pipeline step that imports a Blender-authored 3D asset (materials/mesh) into the native immersive-space engine's own object model — read-only asset import, never a live Blender-session control surface.",
    suggestedAllowedTools: [],
    status: "foundation_only_no_live_connection",
  },
  {
    id: "playwright",
    displayName: "Playwright (MCP server)",
    existingDirectIntegration: {
      present: true,
      detail: "`playwright` (1.61.0) is already a direct devDependency, used for Kebu's own e2e test suite (`npm run test:e2e`) and the browser-gate scripts cited throughout docs/KEBU_IMPLEMENTATION_QUEUE.md. A Playwright MCP SERVER is a different use case — giving Yandé itself a live, conversational browser-automation tool at generation time (e.g. visually inspecting a just-generated page the same way a human reviewer would, per the directive's own 'browser inspection' question) — not a replacement for Kebu's own CI e2e suite, which stays exactly as it is.",
    },
    concreteUseCase: "Yandé's own analyze→reconstruct→render-in-browser→inspect→correct loop (queue item #10) gaining a real, live screenshot/DOM-inspection tool during generation, rather than only static heuristics.",
    suggestedAllowedTools: [],
    status: "foundation_only_no_live_connection",
  },
  {
    id: "supabase",
    displayName: "Supabase (management MCP server)",
    existingDirectIntegration: {
      present: true,
      detail: "`@supabase/supabase-js` is Kebu's own database client for its OWN project's data — completely different from Supabase's own hosted MCP server, which manages SUPABASE PROJECTS/INFRASTRUCTURE (migrations, branches, logs) rather than application data. The two are not substitutes for each other.",
    },
    concreteUseCase: "An operator/support workflow (e.g. applying a prepared migration, checking advisors/logs) through a real MCP connection instead of a human using the Supabase dashboard by hand — infrastructure operations, never customer-data access (that already goes through app/api/mcp/route.ts's own scoped tools).",
    suggestedAllowedTools: [],
    status: "foundation_only_no_live_connection",
  },
  {
    id: "vercel",
    displayName: "Vercel",
    existingDirectIntegration: {
      present: false,
      detail: "`@vercel/analytics` is a client-side analytics SNIPPET, not a Vercel platform API/management SDK. No deployment/project-management integration exists in this codebase today.",
    },
    concreteUseCase: "Deployment status/log inspection for Kebu's own hosted QA environment — read-only operational visibility, never an automated production deploy/rollback triggered without a human.",
    suggestedAllowedTools: [],
    status: "foundation_only_no_live_connection",
  },
  {
    id: "github",
    displayName: "GitHub",
    existingDirectIntegration: {
      present: false,
      detail: "CI/release scripts shell out to the `gh` CLI directly; there is no Octokit/GitHub-API SDK dependency and no MCP connection. A `gh`-CLI script and an MCP connection are two different integration shapes for the same underlying API — this entry is about the latter specifically (e.g. a conversational Yandé workflow that needs PR/issue access, not CI scripting, which stays on `gh`).",
    },
    concreteUseCase: "A future Yandé workflow that needs to read/comment on a PR conversationally — never push/merge/delete without an explicit human action, and never a replacement for the CI scripts' own `gh` usage.",
    suggestedAllowedTools: [],
    status: "foundation_only_no_live_connection",
  },
];
