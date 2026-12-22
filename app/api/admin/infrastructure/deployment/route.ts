import { NextResponse } from "next/server";
import { assertAdminCookie } from "@/lib/admin/assert-admin-cookie";
import { readDeploymentFreezeState } from "@/lib/platform/deployment-freeze";

export const dynamic = "force-dynamic";

/**
 * Deployment Control — surfaces the REAL freeze state that
 * scripts/vercel-ignore-build.mjs (Vercel's Ignored Build Step) enforces on
 * every push, read from the same scripts/deployment-freeze.json file. There
 * is no second, parallel freeze mechanism here: this route is read-only and
 * never writes to the config file, so owner intent stays a deliberate
 * commit, not a one-click admin-panel toggle that could drift out of git
 * history.
 */
export async function GET(req: Request) {
  if (!(await assertAdminCookie(req))) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const freeze = readDeploymentFreezeState();

  return NextResponse.json({
    generatedAt: new Date().toISOString(),
    freeze,
    vercelProjectConfigured: Boolean(process.env.VERCEL_TOKEN?.trim() && process.env.VERCEL_PROJECT_ID?.trim()),
    notes: [
      "This reflects scripts/deployment-freeze.json exactly — the same file scripts/vercel-ignore-build.mjs reads on every Vercel build.",
      "To lift the freeze: edit scripts/deployment-freeze.json (\"frozen\": false) and commit. This console does not expose a toggle — a deploy-affecting change should be a reviewed commit, not a stateless admin click.",
      "Manual deploys (Vercel CLI / dashboard / MCP create_deployment) are unaffected by this freeze unless manualDeploysAllowed is explicitly false in the config.",
      "Vercel's own deploymentPolicy API would be the cleaner long-term mechanism but requires a Pro/Enterprise plan this account does not currently have.",
    ],
  });
}
