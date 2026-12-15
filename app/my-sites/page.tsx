import Link from "next/link";
import { normalizeHostname, validateCustomHostname } from "@/lib/create/dns-target";
import { createClient } from "@/lib/supabase/server";
import { AppShell } from "@/app/components/app-shell";
import { MySitesWithPortfolio } from "@/app/components/create/my-sites-with-portfolio";
import type { MySitesFilter } from "@/app/components/create/my-sites-grid";
import { MY_SITES_HREF } from "@/lib/navigation/product-nav";

export const dynamic = "force-dynamic";

function parseFilter(raw: string | undefined): MySitesFilter {
  if (raw === "live" || raw === "draft") return raw;
  return "all";
}

type Props = { searchParams: Promise<{ filter?: string; connectDomain?: string | string[] }> };

export default async function MySitesPage({ searchParams }: Props) {
  const { filter: filterParam, connectDomain } = await searchParams;
  const candidate = typeof connectDomain === "string" ? normalizeHostname(connectDomain) : "";
  const domain = candidate && validateCustomHostname(candidate).ok ? candidate : "";
  const returnPath = domain ? `${MY_SITES_HREF}?connectDomain=${encodeURIComponent(domain)}` : MY_SITES_HREF;
  const initialFilter = parseFilter(filterParam);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return (
      <AppShell title="My sites">
        <div className="max-w-3xl mx-auto px-4 py-16 text-center">
          <p className="text-muted mb-4">Sign in to see every site you have built on Kebu — drafts and live.</p>
          <a href={`/login?next=${encodeURIComponent(returnPath)}`} className="font-bold underline text-orange-600">
            Sign in
          </a>
        </div>
      </AppShell>
    );
  }

  const { data: projects, error: projectsError } = await supabase
    .from("projects")
    .select("id, title, status, subdomain, project_type, updated_at, published_at")
    .eq("owner_id", user.id)
    .order("updated_at", { ascending: false });

  if (domain) {
    return (
      <AppShell title="Choose a site">
        <main className="mx-auto max-w-3xl space-y-6 px-5 py-10">
          <Link href="/create/domains" className="text-sm underline">Back to Domains</Link>
          <header><h1 className="text-3xl font-bold">Where should this domain go?</h1>
            <p className="mt-2 break-all">{domain}</p>
            <p className="mt-2 text-sm">Choose a site. You’ll confirm the attachment in its domain settings.</p></header>
          {projectsError ? <p role="alert">Your sites could not load. <Link href={returnPath} className="underline">Try again</Link>.</p>
            : projects?.length ? (
              <ul className="grid gap-3">{projects.map(project => (
                <li key={project.id}>
                  <Link href={`${MY_SITES_HREF}/${project.id}?connectDomain=${encodeURIComponent(domain)}#domain`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-white p-4 hover:bg-stone-50">
                    <span className="font-semibold">{project.title || "Untitled site"}</span>
                    <span className="text-xs">{project.status === "published" ? "Live" : "Draft"} · Set up domain →</span>
                  </Link>
                </li>
              ))}</ul>
            ) : <p>This account has no sites to connect. <Link href={MY_SITES_HREF} className="underline">Go to My Sites</Link>.</p>}
        </main>
      </AppShell>
    );
  }

  return (
    <AppShell title="My sites">
      <MySitesWithPortfolio initialProjects={projects ?? []} initialFilter={initialFilter} />
    </AppShell>
  );
}
