import { getGovernmentRegistrationLink } from "@/lib/kebu-id/government-registration-links";
import { getRegistrationRouteForCountryCode } from "@/lib/register/country-registration-data";
import { KEBU } from "@/lib/kebu-brand";
import Link from "next/link";

type Props = {
  countryCode: string;
  countryName?: string | null;
  region?: string | null;
};

/**
 * Honest hand-off card: Kebu does not file legal business registration with
 * any government — tax ID, trade register, articles of incorporation, etc.
 * are a real government function. This card points the founder to the real,
 * verified official portal for their country, scoped by what they already
 * entered in the Kebu registration wizard. It never performs the filing and
 * never fabricates a URL — see lib/kebu-id/government-registration-links.ts.
 */
export function GovernmentRegistrationCard({ countryCode, countryName, region }: Props) {
  const link = getGovernmentRegistrationLink(countryCode);
  const displayCountry = countryName || link?.countryName || countryCode;
  const guideRoute = getRegistrationRouteForCountryCode(countryCode);

  if (!link || !link.verified || !link.url) {
    return (
      <section
        className="rounded-2xl p-5"
        style={{ background: KEBU.white, border: `1px solid ${KEBU.border}` }}
        aria-label="Government business registration"
      >
        <h2 className="mb-2 text-xs font-bold uppercase tracking-wider">
          Government registration
        </h2>
        <p className="text-[11px] leading-relaxed" style={{ color: KEBU.muted }}>
          Kebu doesn&apos;t file legal business registration — that&apos;s a real
          government process (tax ID, trade register, articles of incorporation).
        </p>
        <p className="mt-2 text-[11px] leading-relaxed" style={{ color: KEBU.faint }}>
          We haven&apos;t yet confirmed an official online portal for{" "}
          <strong style={{ color: KEBU.black }}>{displayCountry}</strong>
          {link?.authorityName ? ` (${link.authorityName})` : ""}. Ask at your local
          chamber of commerce, business registry office, or tax office for the
          right place to register — we don&apos;t want to point you to a link we
          can&apos;t verify.
        </p>
        <Link
          href={guideRoute}
          className="mt-3 inline-block text-[11px] font-semibold hover:underline"
          style={{ color: KEBU.muted }}
        >
          See the full country guide on Kebu →
        </Link>
      </section>
    );
  }

  return (
    <section
      className="rounded-2xl p-5"
      style={{ background: KEBU.white, border: `1px solid ${KEBU.border}` }}
      aria-label="Government business registration"
    >
      <h2 className="mb-2 text-xs font-bold uppercase tracking-wider">
        Government registration
      </h2>
      <p className="text-[11px] leading-relaxed" style={{ color: KEBU.muted }}>
        Kebu doesn&apos;t file legal business registration on your behalf — tax ID,
        trade register, and articles of incorporation are handled directly by
        your government. This is the real, verified official portal for{" "}
        <strong style={{ color: KEBU.black }}>{displayCountry}</strong>.
      </p>
      {region ? (
        <p className="mt-1 text-[11px]" style={{ color: KEBU.faint }}>
          Based on your region ({region}), the national portal below is your
          starting point — registration offices for your area may be listed
          once you&apos;re on the site.
        </p>
      ) : null}
      <a
        href={link.url}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="mt-3 inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-xs font-bold uppercase tracking-wider"
        style={{ background: KEBU.orange, color: KEBU.black }}
      >
        Next: register with {link.authorityName}
        <span aria-hidden>→</span>
      </a>
      <p className="mt-2 text-[10px]" style={{ color: KEBU.faint }}>
        Opens {new URL(link.url).hostname} in a new tab — an outbound link to the
        government&apos;s own site, not a Kebu page. Kebu points you to the right
        place; you complete registration directly with {link.authorityName}.
      </p>
      <Link
        href={guideRoute}
        className="mt-3 inline-block text-[11px] font-semibold hover:underline"
        style={{ color: KEBU.muted }}
      >
        See the full country guide on Kebu →
      </Link>
    </section>
  );
}
