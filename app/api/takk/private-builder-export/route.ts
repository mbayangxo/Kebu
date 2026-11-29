import { isAbsolute } from "node:path";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ExportRuntime = { POST: (request: Request) => Promise<Response> };
type RuntimeModule = {
  openPrivateBuilderRuntime(options: { createServerAuthClient: typeof createClient }): Promise<ExportRuntime>;
};

const qaOrigin = "https://skqnxyaeimvbyrmdfzvk.supabase.co";
let starting: Promise<ExportRuntime> | undefined;

async function openRuntime(path: string) {
  // This operator-owned module is installed beside the private Node application.
  // Resolve it at runtime so Next never bundles another app's secret mounts.
  const nodeModule = process.getBuiltinModule("module");
  if (!nodeModule) throw new Error("Private Builder Node runtime unavailable");
  const requireOperatorModule = nodeModule.createRequire(path);
  const operatorModule = requireOperatorModule(path) as RuntimeModule;
  return operatorModule.openPrivateBuilderRuntime({ createServerAuthClient: createClient });
}

export async function POST(request: Request) {
  const modulePath = process.env.KEBU_QA_TAKK_RUNTIME_MODULE;
  if (process.env.KEBU_QA_TAKK_EXPORT !== "1" ||
      process.env.NEXT_PUBLIC_SUPABASE_URL !== qaOrigin ||
      process.env.VERCEL_ENV === "production" || !modulePath || !isAbsolute(modulePath)) {
    return Response.json({ error: "not_found" }, { status: 404, headers: { "cache-control": "no-store" } });
  }

  try {
    starting ??= openRuntime(modulePath).catch((error: unknown) => {
      starting = undefined;
      throw error;
    });
    return await (await starting).POST(request);
  } catch {
    return Response.json({ error: "private_runtime_unavailable" }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
