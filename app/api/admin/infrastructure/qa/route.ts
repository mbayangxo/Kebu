import { NextResponse } from "next/server";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { assertAdminCookie } from "@/lib/admin/assert-admin-cookie";

export const dynamic = "force-dynamic";

/**
 * QA and Release Center — a real, read-only summary of this repo's CI/QA
 * gating, parsed from the actual workflow files (never a hand-maintained
 * duplicate that can drift from them). The authoritative 90-test
 * breakdown/completion percentage is owned by the ongoing completion-registry
 * reconciliation work elsewhere on this branch (docs/audits/, the
 * ALKEBULAN master register) — this console links to it rather than
 * re-deriving or duplicating those numbers, to avoid two disagreeing
 * sources of truth.
 */
export async function GET(req: Request) {
  if (!(await assertAdminCookie(req))) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const workflowsDir = join(process.cwd(), ".github", "workflows");
  let workflows: { file: string; name: string | null; gatedOnVar: string | null }[] = [];
  try {
    const files = readdirSync(workflowsDir).filter((f) => f.endsWith(".yml") || f.endsWith(".yaml"));
    workflows = files.map((file) => {
      let name: string | null = null;
      let gatedOnVar: string | null = null;
      try {
        const content = readFileSync(join(workflowsDir, file), "utf8");
        name = content.match(/^name:\s*(.+)$/m)?.[1]?.trim() ?? null;
        gatedOnVar = content.match(/vars\.([A-Z0-9_]+)\s*==/)?.[1] ?? null;
      } catch {
        /* unreadable individual workflow file — skip, don't fail the whole list */
      }
      return { file, name, gatedOnVar };
    });
  } catch {
    workflows = [];
  }

  return NextResponse.json({
    generatedAt: new Date().toISOString(),
    workflows,
    knownGates: [
      {
        gate: "Hosted Builder acceptance (26 authenticated staging cases)",
        workflow: "hosted-builder-acceptance.yml",
        gatedOnVar: "KEBU_HOSTED_QA_ENABLED",
        status: "Cannot be read from this running app — GitHub Actions repository variables are not exposed to the Next.js runtime. Check GitHub → Settings → Environments/Variables for the live value.",
        realBlocker: "Requires the Kebu-QA hosted Supabase project, which is paused (Supabase allowance covers only 2 active hosted projects: production + JOKKO sandbox).",
      },
      {
        gate: "Live AI provider tests (2 of the original 90)",
        status: "Requires a real ANTHROPIC_API_KEY (or equivalent) authorized for paid calls — not configured in this environment, and this console will never fabricate a passing result or make an unnecessary paid call to manufacture one.",
      },
    ],
    ciGateChain: "docs/CI_PIPELINE.md documents the required local gate chain (TypeScript -> Lint -> Tests -> Build) run via `npm run ci` before any work is considered done.",
    authoritativeRegistry: {
      note: "The canonical 90-test breakdown and completion percentages are maintained in the ongoing completion-registry reconciliation on this branch — this console intentionally does not duplicate those counts.",
      seeAlso: [
        "docs/audits/KEBU_QA_ENVIRONMENT_REQUIREMENTS.md",
        "docs/ALKEBULAN-MASTER-REGISTER.md",
        "docs/decisions/2026-12-16-joko-live-activation-plan.md",
      ],
    },
  });
}
