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
  expect(html).toContain("data-kebu-layer"); // the saved artwork layers render
  expect(html).not.toMatch(/[А-Яа-я]|>RU<|href=""|aria-label="Social links"/);
});
test("only configured web profiles are clickable", () => {
  const html = render([...links, { ...links[0], href: "https://example.org/profile" }, { ...links[1], href: "#" }]);
  expect(html).toContain('href="https://example.org/profile"');
  expect(html).not.toMatch(/href="(#)?"/);
});

test("artist story is scoped to May's existing homepage and respects her saved photograph", () => {
  const props = {...defaultLegallyBlondeHeroProps(),heroPhoto:"/my-edit.jpg",scrollMode:"parallax",motionEnabled:true} as LegallyBlondeHeroProps;
  const site = (projectId:string,pageSlug="home")=>renderToStaticMarkup(createElement(LegallyBlondeHeroLayout,{
    props,projectId,pageSlug,sectionId:"62ad77aa-2e58-44ba-9efe-bc407ebf0407"
  }));
  const id="c11f9749-2d33-46d1-9649-8d762db4ce25";
  expect(site(id)).toContain("may-front");
  expect(site(id)).toContain("/my-edit.jpg");
  expect(site(id)).not.toContain("lb-splash");
  expect(site(id,"other")).not.toContain("may-front");
  expect(site("other")).not.toContain("may-front");
  // Template defaults keep May's bundled cutout rather than a generic portrait.
  const fallback={...props,heroPhoto:""} as LegallyBlondeHeroProps;
  expect(renderToStaticMarkup(createElement(LegallyBlondeHeroLayout,{props:fallback,projectId:id,pageSlug:"home",sectionId:"62ad77aa-2e58-44ba-9efe-bc407ebf0407"}))).toContain("/templates/maylecor/may-figure.png");
});
