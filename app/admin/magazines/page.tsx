import Link from "next/link";

/**
 * African Magazines — HQ admin placeholder.
 *
 * This is an honest "coming soon" listing inside Kebu Record (HQ /
 * headquarters admin), not a real feature. Per the founder's explicit
 * instruction, nothing here is built: there is no magazine content, no
 * publishing pipeline, no editorial accounts, and no database table for
 * magazine data. Reachable only by staff who already pass the `/admin`
 * session gate in `middleware.ts` (`ADMIN_SESSION_COOKIE`) — the same gate
 * every other Kebu Record page uses, so this page needs no auth check of
 * its own.
 *
 * If this is ever actually built, it gets a real content model, a real
 * editorial workflow and its own access rules — not a flag flip here.
 */
export default function AfricanMagazinesAdminPage() {
  return (
    <div className="min-h-screen bg-warm-ivory">
      <div className="bg-deep-green text-ivory py-10 px-4">
        <div className="max-w-5xl mx-auto">
          <p className="text-gold text-xs font-semibold uppercase tracking-widest mb-2">
            Internal · Team only · Coming soon
          </p>
          <h1 className="font-display text-3xl font-bold">African Magazines</h1>
          <p className="text-ivory/70 text-sm mt-2 max-w-2xl">
            A placeholder, nothing more. This HQ page exists so the team can
            see the idea is tracked. There is no magazine content, no
            publishing tools, and no editorial accounts here yet — none of
            it is built.
          </p>
          <Link href="/admin/record" className="underline text-ivory/80 text-sm mt-4 inline-block">
            ← Kebu Record
          </Link>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 py-10 space-y-6">
        <div className="bg-white border border-border rounded-2xl p-6 space-y-3">
          <h2 className="font-display text-lg font-bold">What this will be</h2>
          <p className="text-sm text-muted">
            African Magazines is a future idea for a Kebu HQ tool to manage
            editorial magazine content about Africa, operated from inside
            Kebu admin rather than as a separate product. It has not been
            scoped, designed or built.
          </p>
        </div>
        <div className="bg-white border border-border rounded-2xl p-6 space-y-3">
          <h2 className="font-display text-lg font-bold">What exists today</h2>
          <ul className="text-sm text-muted space-y-1 list-disc pl-5">
            <li>This placeholder page — no other code, routes or tables.</li>
            <li>No magazine issues, articles, authors or editorial accounts.</li>
            <li>No publishing workflow and nothing for the public to read.</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
