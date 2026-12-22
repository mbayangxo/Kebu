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
migrations `supabase/migrations/20261129060000_exchange_private_software_offers.sql`
and `20261201130000_exchange_software_offers_payments.sql`, table
`exchange_software_offers`. A founder-to-founder, invite-only term sheet: one
business's founder/cofounder proposes a named software product, a monthly XOF price
(or an explicit free tier) and coverage/support/cancellation terms to a specific
other business by Kebu ID; that business's founder/cofounder can accept, decline, or
the sender can withdraw. As of 20261201130000, accepting a **free** offer grants
access immediately with no payment provider ever contacted; accepting a **paid**
offer starts a real Kebu Checkout session (Paystack, or Stripe where Paystack isn't
configured — the same rails and the same "only a verified webhook can mark it paid"
law as every other first-party purchase in Kebu, see `lib/payments/kebu-checkout.ts`
and `lib/payments/mark-purchase-paid.ts`) and only turns access on once that payment
is confirmed. There is still no public listing and no install/provisioning step —
"access" here means `exchange_software_offers.access_granted_at` is set, nothing
more concrete exists yet to actually unlock.

## Why they're not the same feature

| | Askaan (B2B) | Exchange (software offers) |
|---|---|---|
| Visibility | Public directory, anyone can browse | Private, one named counterparty only |
| What's exchanged | Nothing — contact info only | A proposed price + terms, with accept/decline/withdraw state |
| Purchase | No | Yes — Paystack/Stripe, free tier supported |
| Install / provisioning | No | No |
| Payment | No | Yes (requirement #4's `is_free` path skips it on purpose for $0 offers) |
| Scope | Any goods/services supplier relationship | Software subscriptions specifically |

Exchange is narrower (software only) and more structured (a real offer/decision
state machine) than Askaan. Money now moves for a paid offer and access now really
turns on — but there is still no install step and no software is actually delivered;
"access" is a flag on the offer row, not a provisioned product.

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
