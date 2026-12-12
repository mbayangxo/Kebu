import { comingSoonApps } from "@/lib/live/coming-soon-apps";

/**
 * Renders the KEBU App Store's "Coming soon" listings — founder-dictated
 * future ideas (Interactive African Museum, African Language Learning,
 * African Social & Live) that are explicitly **not** built yet.
 *
 * Deliberately a plain, static, prop-less component (same shape as
 * `BusinessSoftwareLinks`/`DeveloperCatalog` in `app/components/marketplace/`)
 * so it can render in isolation — no Supabase, no auth, no fetch — and so
 * this exact markup is what gets unit-tested in
 * `tests/app-store/coming-soon-section.test.ts`.
 *
 * Visually distinct from a real, installable app card on purpose: dashed
 * border, muted (not brand-orange) badge, no icon, and no Add/Remove form
 * — nothing here is clickable or actionable, because nothing here exists
 * to add, remove or open.
 */
export function ComingSoonSection() {
  return (
    <section aria-labelledby="coming-soon-apps" className="space-y-3">
      <h2 id="coming-soon-apps" className="text-xl font-bold">
        Coming soon
      </h2>
      <p className="text-sm text-muted">
        Ideas KEBU is working toward. Nothing below is built: there is
        nothing to open, no account is created, and no data exists for any
        of these yet.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        {comingSoonApps.map((app) => (
          <article
            key={app.key}
            aria-label={`${app.title} — coming soon, not yet available`}
            className="flex flex-col gap-3 rounded-[20px] border border-dashed border-black/15 bg-[#f7f5f2] p-5"
          >
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-lg font-semibold text-[#5c5348]">
                {app.title}
              </h3>
              <span className="shrink-0 rounded-full bg-[#e7e3dc] px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[#5c5348]">
                Coming soon
              </span>
            </div>
            <p className="text-sm font-medium text-[#5c5348]">
              {app.tagline}
            </p>
            <p className="text-sm text-[#7a7266]">{app.info}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
