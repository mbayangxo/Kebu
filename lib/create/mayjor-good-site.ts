import type { WebsiteDefinition } from "./website-schema";

/**
 * For The Mayjor Good — May Lecor’s foundation.
 * Living as an example of God’s love through art, opportunity, and service.
 * Focus: school supplies, SST & talibés, food & shower, medical, monthly groceries,
 * clinic visits, orphans, and job opportunities for youth.
 *
 * Owner direction (kebu-sites/collection/PROJECTS.md, Dec 14): a separate site that
 * shares May's visual identity. It carries information and member updates, with
 * no donations. This is the starter definition for new projects and the template
 * preview. A saved project is never overwritten from it.
 */
export const MAYJOR_GOOD_AESTHETIC_ID = "mayjor-grace" as const;

export const MAYJOR_CREAM = "#FFF8F3";
export const MAYJOR_ROSE = "#E9006B";
export const MAYJOR_INK = "#1A0F14";
export const MAYJOR_GOLD = "#C4A35A";

export function mayjorGoodTheme(): WebsiteDefinition["theme"] {
  return {
    primary: MAYJOR_INK,
    accent: MAYJOR_ROSE,
    background: MAYJOR_CREAM,
    text: MAYJOR_INK,
    fontDisplay: "Fraunces",
    fontBody: "system-ui",
    spacing: "airy",
    bodySize: "md",
    headingScale: "lg",
    letterSpacing: "normal",
    aestheticId: MAYJOR_GOOD_AESTHETIC_ID,
    // Cinematic home and chapters; ordinary pages stay quiet and readable.
    experience: "hybrid",
  };
}

export const MAYJOR_GOOD_NAV = [
  { label: "Home", href: "/" },
  { label: "Mission", href: "/mission" },
  { label: "Art", href: "/art" },
  { label: "Opportunity", href: "/opportunity" },
  { label: "Service", href: "/service" },
  { label: "Stories", href: "/impact" },
  { label: "Updates", href: "/updates" },
  { label: "Contact", href: "/contact" },
] as const;

function navSection(pageId: string) {
  return {
    id: `mayjor-nav-${pageId}`,
    type: "navigation" as const,
    props: { brand: "For The Mayjor Good", links: [...MAYJOR_GOOD_NAV] },
  };
}

function footerSection(pageId: string) {
  return {
    id: `mayjor-footer-${pageId}`,
    type: "footer" as const,
    props: {
      text: "For The Mayjor Good — youth · school · care · jobs. God’s love in action.",
      links: [
        { label: "Mission", href: "/mission" },
        { label: "Member updates", href: "/updates" },
        { label: "Contact", href: "/contact" },
      ],
    },
  };
}

/** Multi-page foundation site — owner portfolio on Kebu. */
export function mayjorGoodWebsiteDefinition(): WebsiteDefinition {
  const theme = mayjorGoodTheme();
  return {
    schemaVersion: "website-v1",
    title: "For The Mayjor Good",
    theme,
    pages: [
      {
        slug: "home",
        title: "Home",
        sections: [
          navSection("home"),
          {
            // Opening scene: May's cutout arcs across her city on a curved path as a
            // masked title wipes in; two click layers (Discover → See the moment) let
            // a visitor jump ahead, the second genuinely locked until the first is used.
            // Scroll-driven on the immersive/hybrid site; reduced motion shows the final frame.
            id: "mayjor-home-scene",
            type: "gallery",
            props: {
              heading: "For The Mayjor Good",
              layout: "immersive",
              sceneMode: "timeline",
              tempo: 900,
              depth: 45,
              items: [
                {
                  src: "/templates/maylecor/city-skyline.png",
                  alt: "Art, opportunity, service",
                  group: "May Lècor’s foundation",
                  copy: "School supplies, everyday care and a first step into work.",
                  tracks: [
                    {
                      id: "mayjor-figure",
                      kind: "image",
                      label: "May Lècor",
                      url: "/templates/maylecor/may-figure.png",
                      // A real curved path (not a straight line): she starts off to the
                      // left and sweeps to a rest position on the right, the control point
                      // bowing the path below the title's own band (y 24-34) so the arc
                      // never cuts through it — "crosses her city" made literal.
                      frames: [
                        { at: 0, x: 15, y: 74, rotation: -6, scale: 0.82, opacity: 100, ease: "smooth", curve: { x: 25, y: 65 } },
                        { at: 100, x: 72, y: 55, rotation: 0, scale: 1, opacity: 100, ease: "linear" },
                      ],
                    },
                    {
                      kind: "text",
                      label: "For The Mayjor Good",
                      url: "",
                      // Wipes in left-to-right instead of a plain fade — a circle mask reads
                      // as a messy partial-glyph clip on a wide, short heading like this one;
                      // a side wipe keeps every revealed letter whole.
                      mask: { shape: "rect-left" },
                      frames: [
                        { at: 0, x: 35, y: 27, rotation: -2, scale: 0.94, opacity: 100, maskReveal: 0, ease: "out" },
                        { at: 60, x: 38, y: 24, rotation: 0, scale: 1.15, opacity: 100, maskReveal: 100, ease: "linear" },
                      ],
                    },
                    {
                      kind: "link",
                      label: "Our mission",
                      url: "/mission",
                      frames: [
                        { at: 0, x: 26, y: 42, rotation: 0, scale: 1, opacity: 100, ease: "smooth" },
                        { at: 70, x: 22, y: 36, rotation: 0, scale: 1, opacity: 100, ease: "linear" },
                      ],
                    },
                    {
                      // Always available: jumps ahead to the resting arrangement. A pill
                      // (not plain 6cqw heading-sized text) keeps it a legible, self-
                      // contained control against a busy photo backdrop — stacked on the
                      // right, clear of the title, "Our mission" and the bottom info panel.
                      // scale 0.32 tames the layer system's headline-sized 6cqw font down
                      // to an ordinary small-button size (the transform scales the pill's
                      // painted size, confirmed in the browser — see the PR evidence).
                      id: "mayjor-discover",
                      kind: "text",
                      label: "Discover ↓",
                      url: "",
                      sticker: { shape: "pill", fill: "#E9006B" },
                      trigger: { on: "click", goto: 60 },
                      frames: [
                        { at: 0, x: 84, y: 48, rotation: 0, scale: 0.32, opacity: 0, ease: "smooth" },
                        { at: 30, x: 84, y: 48, rotation: 0, scale: 0.32, opacity: 100, ease: "out" },
                      ],
                    },
                    {
                      // A genuine lock, not a lesser visual treatment: this control is
                      // `disabled` (see scene-layers.tsx) until "Discover" has been used.
                      kind: "text",
                      label: "See the moment",
                      url: "",
                      sticker: { shape: "pill", fill: "#E9006B" },
                      trigger: { on: "click", goto: 100, requires: { track: "mayjor-discover", state: "active" } },
                      frames: [
                        { at: 0, x: 84, y: 62, rotation: 0, scale: 0.32, opacity: 0, ease: "smooth" },
                        { at: 30, x: 84, y: 62, rotation: 0, scale: 0.32, opacity: 100, ease: "out" },
                      ],
                    },
                  ],
                },
              ],
            },
          },
          {
            id: "mayjor-hero",
            type: "hero",
            props: {
              minHeight: "auto",
              heading: "Love you can see",
              subheading:
                "A school bag for the first day. Groceries for the month. A visit to the clinic. Our work starts with what a young person needs today.",
              buttonLabel: "Our mission",
              buttonHref: "/mission",
              align: "center",
              background: MAYJOR_CREAM,
            },
          },
          {
            id: "mayjor-home-marquee",
            type: "marquee",
            props: {
              items: ["School supplies", "SST & talibés", "Food & showers", "Clinic visits", "Monthly groceries", "Orphans", "Youth jobs"],
              speed: 28,
              separator: "✦",
              background: "#A50848",
              color: MAYJOR_CREAM,
            },
          },
          {
            // Editorial chapters: the three ways the foundation works.
            id: "mayjor-home-chapters",
            type: "gallery",
            props: {
              heading: "Three ways we show up",
              layout: "chapters",
              items: [
                {
                  src: "/templates/maylecor/portrait.jpg",
                  alt: "Art",
                  art: "art",
                  copy: "Creative expression that builds confidence, alongside the core care work of school, food, health and jobs.",
                  href: "/art",
                },
                {
                  src: "/templates/maylecor/hero-collage.png",
                  alt: "Opportunity",
                  art: "jobs",
                  copy: "Job opportunities and pathways so young people can earn and grow.",
                  href: "/opportunity",
                },
                {
                  src: "/templates/maylecor/press-photoshoot.png",
                  alt: "Service",
                  art: "home",
                  copy: "School supplies, SST and talibés care, food and showers, clinic days, monthly groceries and care for orphans.",
                  href: "/service",
                },
              ],
            },
          },
          {
            id: "mayjor-home-pillars",
            type: "features",
            props: {
              heading: "How we help youth",
              layout: "moodboard",
              items: [
                { title: "School supplies", body: "Bags, books, uniforms, and tools so students can show up ready to learn.", href: "/service" },
                { title: "SST & talibés", body: "Dignity and care for talibés and SST — food, showers, and steady support.", href: "/service" },
                { title: "Food · shower · medical", body: "Daily care basics plus clinic visits and medical help when needed.", href: "/service" },
                { title: "Monthly groceries", body: "Grocery supplies every month for students and families we walk with.", href: "/service" },
                { title: "Orphans", body: "Steady care for orphans — school, food, and belonging.", href: "/service" },
                { title: "Youth jobs", body: "Job opportunities and pathways so young people can earn and grow.", href: "/opportunity" },
              ],
            },
          },
          {
            id: "mayjor-home-about",
            type: "text",
            props: {
              heading: "May Lècor’s foundation",
              body:
                "For The Mayjor Good lives as an example of God’s love through art, opportunity, and service — with a clear goal: help youth.",
            },
          },
          {
            id: "mayjor-home-updates",
            type: "newsletter",
            props: {
              heading: "Member updates",
              subheading: "Supply days, care days, clinic visits and youth job openings — occasional, respectful emails.",
              buttonLabel: "Join the updates",
              successMessage: "Thank you — you’re on the member list.",
            },
          },
          footerSection("home"),
        ],
      },
      {
        slug: "mission",
        title: "Mission",
        sections: [
          navSection("mission"),
          {
            id: "mayjor-mission-hero",
            type: "hero",
            props: {
              minHeight: "auto",
              heading: "Our mission",
              subheading:
                "Live as an example of God’s love — and help youth with school, care, health, food, and work.",
              buttonLabel: "See our goals",
              buttonHref: "/impact",
              align: "left",
              background: MAYJOR_CREAM,
            },
          },
          {
            id: "mayjor-mission-body",
            type: "text",
            props: {
              heading: "Why we exist",
              body:
                "We want youth to eat, learn, stay clean and healthy, and find work. For The Mayjor Good focuses on school supplies; SST and talibés; food and showers; medical care and monthly clinic visits; monthly grocery supplies (including for students); care for orphans; and job opportunities for youth. We are a foundation — replace this page with your legal name, board, and registered details when ready. Never claim impact you have not verified.",
            },
          },
          {
            id: "mayjor-mission-goals",
            type: "features",
            props: {
              heading: "Our goals",
              items: [
                {
                  title: "Learn",
                  body: "School supplies so students can stay in class with what they need.",
                },
                {
                  title: "Care",
                  body: "SST & talibés, orphans, food, showers, and medical support with dignity.",
                },
                {
                  title: "Sustain",
                  body: "Monthly groceries and monthly clinic visits — not one-off photo ops.",
                },
                {
                  title: "Work",
                  body: "Job opportunities and pathways so youth can earn and build.",
                },
              ],
            },
          },
          {
            id: "mayjor-mission-faq",
            type: "faq",
            props: {
              heading: "In plain words",
              items: [
                {
                  question: "Who is this for?",
                  answer:
                    "Youth and children who need school supplies, food, hygiene, medical care, grocery support, and job pathways — including SST, talibés, students, and orphans. Exact communities are named as programs launch.",
                },
                {
                  question: "How is this different from May’s artist site?",
                  answer:
                    "May Lecor’s music site is her artistry. For The Mayjor Good is the foundation — service, opportunity and youth care.",
                },
                {
                  question: "Is faith part of the work?",
                  answer:
                    "Yes. We live as an example of God’s love. Everyone is welcome; we serve without shame or pressure.",
                },
              ],
            },
          },
          footerSection("mission"),
        ],
      },
      {
        slug: "art",
        title: "Art",
        sections: [
          navSection("art"),
          {
            id: "mayjor-art-hero",
            type: "hero",
            props: {
              minHeight: "auto",
              heading: "Art that uplifts youth",
              subheading:
                "Creative expression that builds confidence — while our core care work stays school, food, health, and jobs.",
              buttonLabel: "Get member updates",
              buttonHref: "/updates",
              align: "left",
              background: MAYJOR_CREAM,
            },
          },
          {
            id: "mayjor-art-body",
            type: "text",
            props: {
              heading: "Creativity with purpose",
              body:
                "Art programs under For The Mayjor Good help youth make and share beauty — music, dance, visual art, and story. Art sits beside practical care: school kits, meals, and job pathways. Add real workshops and dates as they go live.",
            },
          },
          {
            id: "mayjor-art-features",
            type: "features",
            props: {
              heading: "Art pillars",
              items: [
                {
                  title: "Workshops",
                  body: "Hands-on sessions where beginners and rising artists grow side by side.",
                },
                {
                  title: "Showcases",
                  body: "Stages that celebrate community talent with care.",
                },
                {
                  title: "Mentorship",
                  body: "Artists walking with youth — craft plus character.",
                },
              ],
            },
          },
          footerSection("art"),
        ],
      },
      {
        slug: "opportunity",
        title: "Opportunity",
        sections: [
          navSection("opportunity"),
          {
            id: "mayjor-opp-hero",
            type: "hero",
            props: {
              minHeight: "auto",
              heading: "Job opportunities for youth",
              subheading:
                "We want to help youth work — skills, introductions, and real pathways to earn — not empty promises.",
              buttonLabel: "Partner on jobs",
              buttonHref: "/contact",
              align: "left",
              background: MAYJOR_CREAM,
            },
          },
          {
            id: "mayjor-opp-body",
            type: "text",
            props: {
              heading: "From school to work",
              body:
                "Opportunity for us means job opportunities for youth: training, apprenticeships, employer intros, and tools to start small. Students we support with school supplies and monthly groceries should also see a path to earn. We name each program honestly when it launches — no fake application portals.",
            },
          },
          {
            id: "mayjor-opp-chapters",
            type: "gallery",
            props: {
              heading: "What opportunity looks like",
              layout: "chapters",
              items: [
                { src: "", alt: "Youth jobs", art: "jobs", copy: "Openings, apprenticeships, and paid work we help youth find or create.", href: "/contact" },
                { src: "", alt: "Learn for work", art: "school", copy: "Practical skills tied to real employers and creative careers.", href: "/contact" },
                { src: "", alt: "Student support", art: "groceries", copy: "Monthly groceries for students so hunger does not kill the chance to learn.", href: "/service" },
                { src: "", alt: "Build", art: "mission", copy: "Help youth start small projects and habits that lead to income.", href: "/contact" },
              ],
            },
          },
          footerSection("opportunity"),
        ],
      },
      {
        slug: "service",
        title: "Service",
        sections: [
          navSection("service"),
          {
            id: "mayjor-service-hero",
            type: "hero",
            props: {
              minHeight: "auto",
              heading: "Service with dignity",
              subheading:
                "School supplies · SST & talibés · food & shower · medical · monthly groceries · clinic visits · orphans.",
              buttonLabel: "Volunteer",
              buttonHref: "/contact",
              align: "left",
              background: MAYJOR_CREAM,
            },
          },
          {
            id: "mayjor-service-body",
            type: "text",
            props: {
              heading: "Love in motion",
              body:
                "Service is where love becomes visible. We focus on school supplies; care for SST and talibés; food and showers; medical help; grocery supplies every month; clinic visits every month; monthly groceries for students; and care for orphans. We serve people as image-bearers — never as projects. List next service days here when scheduled.",
            },
          },
          {
            // Interactive visual chapters: each service, its own original illustration, pinned scroll on desktop.
            id: "mayjor-service-chapters",
            type: "gallery",
            props: {
              heading: "How we serve",
              layout: "chapters",
              items: [
                { src: "", alt: "School supplies", art: "school", copy: "Kits for classrooms — bags, books, pens, uniforms when needed.", href: "/contact" },
                { src: "", alt: "SST & talibés", art: "mission", copy: "Food, showers, and steady care for talibés and SST with respect.", href: "/contact" },
                { src: "", alt: "Food & shower", art: "meal", copy: "Meals and clean water / shower days so dignity comes first.", href: "/contact" },
                { src: "", alt: "Medical & clinics", art: "clinic", copy: "Medical help and monthly clinic visits — not one emergency only.", href: "/contact" },
                { src: "", alt: "Monthly groceries", art: "groceries", copy: "Grocery supplies monthly for families and students we walk with.", href: "/contact" },
                { src: "", alt: "Orphans", art: "home", copy: "Ongoing support for orphans — school, food, health, belonging.", href: "/contact" },
              ],
            },
          },
          footerSection("service"),
        ],
      },
      {
        slug: "impact",
        title: "Stories",
        sections: [
          navSection("impact"),
          {
            id: "mayjor-impact-hero",
            type: "hero",
            props: {
              minHeight: "auto",
              heading: "Stories, told honestly",
              subheading:
                "We track school kits, meals, showers, clinic days, groceries, orphan care, and youth jobs. We only publish what we can stand behind.",
              buttonLabel: "Get member updates",
              buttonHref: "/updates",
              align: "left",
              background: MAYJOR_CREAM,
            },
          },
          {
            id: "mayjor-impact-body",
            type: "text",
            props: {
              heading: "Why there are no numbers here yet",
              body:
                "Stories and photos are shared only with the consent of the young people and families involved, and counts only once they are verified. We would rather publish nothing than publish an estimate. Members hear first when new stories are ready.",
            },
          },
          {
            id: "mayjor-impact-goals",
            type: "features",
            props: {
              heading: "What we measure",
              items: [
                {
                  title: "School kits",
                  body: "Supplies delivered to students who need them.",
                },
                {
                  title: "Care days",
                  body: "Food, shower, and SST/talibé support sessions.",
                },
                {
                  title: "Health",
                  body: "Clinic visits and medical help each month.",
                },
                {
                  title: "Youth work",
                  body: "Job and training placements we helped open.",
                },
              ],
            },
          },
          footerSection("impact"),
        ],
      },
      {
        slug: "updates",
        title: "Member updates",
        sections: [
          navSection("updates"),
          {
            id: "mayjor-updates-hero",
            type: "hero",
            props: {
              minHeight: "auto",
              heading: "Member updates",
              subheading:
                "Be the first to hear about school supply days, SST & talibés care days, clinic visits, monthly grocery runs and youth job openings.",
              buttonLabel: "Join below",
              buttonHref: "#mayjor-updates-signup",
              align: "left",
              background: MAYJOR_CREAM,
            },
          },
          {
            id: "mayjor-updates-what",
            type: "features",
            props: {
              heading: "What members receive",
              items: [
                { title: "Service days", body: "Dates and places for supply, food, shower and care days." },
                { title: "Youth jobs", body: "Job and training openings for young people we walk with." },
                { title: "Stories", body: "Consented stories from the work, when they are ready." },
              ],
            },
          },
          {
            id: "mayjor-updates-signup",
            type: "newsletter",
            props: {
              heading: "Join the member updates",
              subheading: "Occasional emails. Leave any time.",
              buttonLabel: "Join",
              successMessage: "Thank you — you’re on the member list.",
            },
          },
          footerSection("updates"),
        ],
      },
      {
        slug: "contact",
        title: "Contact",
        sections: [
          navSection("contact"),
          {
            id: "mayjor-contact-hero",
            type: "hero",
            props: {
              minHeight: "auto",
              heading: "Contact",
              subheading:
                "School supply drives, SST & talibés care, clinic days, groceries, orphan support, youth jobs, partnerships, and prayer — write clearly.",
              buttonLabel: "Write to us",
              buttonHref: "#mayjor-contact-form",
              align: "left",
              background: MAYJOR_CREAM,
            },
          },
          {
            // Messages go to the site owner's Kebu inbox. No invented phone or email.
            id: "mayjor-contact-form",
            type: "form",
            props: {
              heading: "Write to the foundation",
              subheading: "School partnerships, clinic days, youth jobs, volunteering and prayer. We reply by email.",
              buttonLabel: "Send message",
              successMessage: "Thank you — your message reached the foundation.",
              fields: [
                { id: "name", label: "Your name", type: "text", required: true, placeholder: "", options: [] },
                { id: "email", label: "Email", type: "email", required: true, placeholder: "", options: [] },
                { id: "topic", label: "About", type: "select", required: false, placeholder: "", options: ["School partnership", "Clinic or health", "Youth jobs", "Volunteering", "Prayer", "Something else"] },
                { id: "message", label: "Message", type: "textarea", required: true, placeholder: "", options: [] },
              ],
            },
          },
          {
            id: "mayjor-contact-newsletter",
            type: "newsletter",
            props: {
              heading: "Member updates",
              subheading: "Supply drives, care days, and youth job updates — respectful, occasional emails.",
              buttonLabel: "Subscribe",
              successMessage: "Thank you — you’re on the list.",
            },
          },
          footerSection("contact"),
        ],
      },
    ],
  };
}
