# For The Mayjor Good: saved-project upgrade, for owner review

**Status: prepared, NOT applied.** No saved project, published site or version history has been changed.

## How it works

- `lib/create/mayjor-good-upgrade-plan.ts` `planMayjorGoodUpgrade(saved)` reads the saved definition and returns a proposed definition, a list of changes and a hash. It never writes.
- **Preserved:** every saved page, section, section id, order, form, asset and owner edit. New material is only added. A saved section is touched only if it still exactly equals the old placeholder seed, and even then it is **hidden, not deleted**. The Give page stays published but leaves the menu. Body links that point to Give are flagged for you, not rewritten.
- **To apply (after approval):** load the saved snapshot (`buildSnapshotFromDb`), run the plan, confirm the hash matches the one reviewed, and save through `replaceWebsiteDefinition`. That records a `website_versions` snapshot first, so the previous version can be restored from version history. Keep it as a draft, preview it, and publish separately.
- The old automatic sync (`upgradeMayjorGoodPortfolioProject`), which added pages and deleted and replaced sections without a snapshot, is now disabled.

## Proposed changes against the original seed (hash `87c070c661bb39df`)

The live project may differ from the seed. Run the plan on the actual saved snapshot and review that output before approving.

- Add page “updates”: Member updates replaces giving in navigation (owner direction: no donations).
- Add to home: mayjor-home-scene. Scroll-driven opening scene with May's cutout.
- Add to home: mayjor-home-marquee. Programs marquee.
- Add to home: mayjor-home-chapters. Editorial chapters: Art, Opportunity, Service.
- Add to home: mayjor-home-updates. Member updates signup.
- Navigation (home menu): Give → /give becomes Updates → /updates
- Navigation (home footer): Give → /give becomes Member updates → /updates
- Navigation (mission menu): Give → /give becomes Updates → /updates
- Navigation (mission footer): Give → /give becomes Member updates → /updates
- Navigation (art menu): Give → /give becomes Updates → /updates
- Navigation (art footer): Give → /give becomes Member updates → /updates
- Navigation (opportunity menu): Give → /give becomes Updates → /updates
- Navigation (opportunity footer): Give → /give becomes Member updates → /updates
- Navigation (service menu): Give → /give becomes Updates → /updates
- Navigation (service footer): Give → /give becomes Member updates → /updates
- Navigation (impact menu): Give → /give becomes Updates → /updates
- Navigation (impact footer): Give → /give becomes Member updates → /updates
- Navigation (give menu): Give → /give becomes Updates → /updates
- Navigation (give footer): Give → /give becomes Member updates → /updates
- Navigation (contact menu): Give → /give becomes Updates → /updates
- Navigation (contact footer): Give → /give becomes Member updates → /updates
- Hide on impact: mayjor-impact-quotes. Placeholder contact details or sample quotes from the old seed, never edited. Hidden, not deleted.
- Hide on give: mayjor-give-whatsapp. Placeholder contact details or sample quotes from the old seed, never edited. Hidden, not deleted.
- Hide on contact: mayjor-contact. Placeholder contact details or sample quotes from the old seed, never edited. Hidden, not deleted.
- Hide on contact: mayjor-contact-whatsapp. Placeholder contact details or sample quotes from the old seed, never edited. Hidden, not deleted.
- Add to contact: mayjor-contact-form. Real Kebu contact form (messages go to the owner's inbox).
- Needs your decision on home: mayjor-home-cta. Links to the Give page, which stays published but leaves the menu. Owner decides: keep, point to /updates, or remove.
- Needs your decision on art: mayjor-art-hero. Links to the Give page, which stays published but leaves the menu. Owner decides: keep, point to /updates, or remove.
- Needs your decision on impact: mayjor-impact-hero. Links to the Give page, which stays published but leaves the menu. Owner decides: keep, point to /updates, or remove.