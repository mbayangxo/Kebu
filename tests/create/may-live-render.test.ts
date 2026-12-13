import { expect, test } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LegallyBlondeHeroLayout, type LegallyBlondeHeroProps } from "@/app/components/create/legally-blonde-layout";
import { defaultLegallyBlondeHeroProps } from "@/lib/create/legally-blonde-defaults";

const links = ["SoundCloud","Apple Music","Spotify","Instagram","Facebook","YouTube"]
  .map(label => ({ label, href: "", iconUrl: "/icon.png" }));
function render(socialLinks: typeof links) {
  const props = { ...defaultLegallyBlondeHeroProps(), title: "May Lecor", brandLabel: "May Lecor", socialLinks, showExtras: true, heroPhoto: "/artist.jpg" } as LegallyBlondeHeroProps;
  return renderToStaticMarkup(createElement(LegallyBlondeHeroLayout, { props }));
}
test("published hero keeps art and artist edits without imported reference captions or blank rail", () => {
  const html = render(links);
  expect(html).toContain("May Lecor");
  expect(html).toContain("lb-layer");
  expect(html).not.toMatch(/[А-Яа-я]|>RU<|href=""|aria-label="Social links"/);
});
test("only configured web profiles are clickable", () => {
  const html = render([...links, { ...links[0], href: "https://example.org/profile" }, { ...links[1], href: "#" }]);
  expect(html).toContain('href="https://example.org/profile"');
  expect(html).not.toMatch(/href="(#)?"/);
});
