# Askaan ↔ Exchange: are they the same thing?

**Short answer: no, not today.** They solve different problems and currently live as
two separate, unconnected features.

## What each one actually does right now

**Askaan (B2B directory)** — `/b2b`, `app/b2b/page.tsx`, `app/api/b2b/directory/route.ts`,
`app/components/business/b2b-profile-editor.tsx`, table `business_b2b_profiles`.
General-purpose supplier/manufacturer discovery across Africa. Any verified Kebu
business can publish a public listing (headline, categories, min-order note, logo,
WhatsApp/email contact) and any other business can browse, search and filter it by
country or keyword. It is open discovery, not negotiation: contact happens off-platform
(WhatsApp/email), and Kebu records no offer, no price and no outcome.

**Exchange — private software offers** — `app/business/[id]/software/page.tsx`,
migration `supabase/migrations/20261129060000_exchange_private_software_offers.sql`,
table `exchange_software_offers`. A founder-to-founder, invite-only term sheet: one
business's founder/cofounder proposes a named software product, a monthly XOF price
and coverage/support/cancellation terms to a specific other business by Kebu ID; that
business's founder/cofounder can accept, decline, or the sender can withdraw. The
migration's own comment is explicit: *"acceptance never grants access or initiates a
charge."* There is no public listing, no checkout, no install step, and no payment
rail attached — it is a recorded negotiation outcome, nothing more.

## Why they're not the same feature

| | Askaan (B2B) | Exchange (software offers) |
|---|---|---|
| Visibility | Public directory, anyone can browse | Private, one named counterparty only |
| What's exchanged | Nothing — contact info only | A proposed price + terms, with accept/decline/withdraw state |
| Purchase | No | No |
| Install / provisioning | No | No |
| Payment | No | No |
| Scope | Any goods/services supplier relationship | Software subscriptions specifically |

Exchange is narrower (software only) and more structured (a real offer/decision
state machine) than Askaan, but it stops exactly where a real transaction would
start: no money moves and no software is ever actually delivered.

## Where this is likely headed

The founder has separately asked for Exchange to grow into a real software
marketplace — actual purchase, install/provisioning, and support for free-tier
distribution, not just a recorded handshake. When that work happens, the natural
home for it is **as a category within Askaan**, not as a permanently separate
private side-channel: software is just another kind of B2B product, and Askaan is
already the general discovery surface for B2B supply. Today's Exchange term-sheet
flow (`exchange_software_offers`, `exchange_offer_software`,
`exchange_decide_software`) would most likely become the negotiation step that
precedes a purchase inside that category, rather than being replaced outright.

**This document does not redesign anything.** It is a scoping note for whoever
picks up the "Exchange becomes a real software marketplace" work next: expect to
decide (a) whether `exchange_software_offers` moves/extends to live under an
Askaan software category, (b) what a purchase + install flow needs on top of the
existing offer/decision state machine, and (c) how free-tier distribution fits
a model that currently assumes every offer has a monthly price.
