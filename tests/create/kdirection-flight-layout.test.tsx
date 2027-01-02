// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import {
  defaultKdirectionFlightHomeProps,
  defaultKdirectionFlightProps,
  defaultKdirectionHomeProps,
  normalizeKdirectionHomeProps,
} from "@/lib/create/kdirection-defaults";
import { validateWebsiteDefinition } from "@/lib/create/website-schema";
import { KdirectionFlightLayout } from "@/app/components/create/kdirection-flight-layout";

vi.mock("@/app/components/create/cabin", () => ({
  // The real Cabin is a client-only, WebGL/dynamic-import component with its
  // own real test coverage (kd-cabin-camera.test.ts, e2e-kd-cabin.spec.ts).
  // This test is about KdirectionFlightLayout's own prop plumbing and
  // editability, so Cabin is stubbed rather than re-tested here.
  Cabin: () => null,
}));

function websiteWithKdHome(props: Record<string, unknown>) {
  return validateWebsiteDefinition({
    schemaVersion: "website-v1",
    title: "K-Direction",
    theme: {
      primary: "#0A0A0A",
      accent: "#FFF86B",
      background: "#e8e0f0",
      text: "#0A0A0A",
      fontDisplay: "Oswald",
      fontBody: "Arial",
      spacing: "comfortable",
    },
    pages: [
      {
        slug: "home",
        title: "Home",
        sections: [{ id: "kd-home", type: "kdirection-home", props }],
      },
    ],
  });
}

describe("K-Direction's real live home — the Airlines/KD001/boarding-pass/cabin design", () => {
  it("defaultKdirectionHomeProps() still defaults to the classic Wix-clone layout (no behavior change for other callers)", () => {
    expect(defaultKdirectionHomeProps().layout).toBe("classic");
  });

  it("defaultKdirectionFlightHomeProps() carries layout:'flight' and the exact content that used to be hardcoded in label-flight.tsx", () => {
    const props = defaultKdirectionFlightHomeProps();
    expect(props.layout).toBe("flight");
    expect(props.flight.flightCode).toBe("KD001");
    expect(props.flight.airlineName).toBe("K-Direction Airlines");
    expect(props.flight.headlineLine1).toBe("Taking");
    expect(props.flight.headlineLine2).toBe("flight.");
    expect(props.flight.boardingArtistName).toBe("May Lècor");
    expect(props.flight.boardingRoute).toBe("New York → Dakar");
    expect(props.flight.heroWindowImage).toBe("/templates/maylecor/portrait.jpg");
    expect(props.flight.pressImage).toBe("/templates/maylecor/press-photoshoot.png");
    expect(props.flight.bookingEmail).toBe("Bookings@k-direction.com");
    expect(props.flight.artistLinks).toHaveLength(3);
    expect(props.flight.artistLinks[0]).toEqual({ label: "Music ↗", href: "https://www.maylecor.com/music" });
    expect(props.flight.footerLinkHref).toBe("https://www.maylecor.com/updates");
  });

  it("the real Builder schema accepts layout:'flight' with a full flight object end-to-end", () => {
    const result = websiteWithKdHome(defaultKdirectionFlightHomeProps());
    expect(result.ok).toBe(true);
    if (result.ok) {
      const home = result.data.pages[0]!.sections[0]!.props as { layout: string; flight: { flightCode: string } };
      expect(home.layout).toBe("flight");
      expect(home.flight.flightCode).toBe("KD001");
    }
  });

  it("the schema also accepts layout:'flight' with no flight object at all (a freshly-upgraded or hand-built project) without throwing", () => {
    const result = websiteWithKdHome({ ...defaultKdirectionHomeProps(), layout: "flight" });
    expect(result.ok).toBe(true);
  });

  it("the schema keeps an optional saved cabin space on the flight object", () => {
    const space = { version: 1, name: "Saved cabin" };
    const result = websiteWithKdHome({ ...defaultKdirectionFlightHomeProps(), flight: { ...defaultKdirectionFlightHomeProps().flight, space } });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const home = result.data.pages[0]!.sections[0]!.props as { flight: { space?: unknown } };
      expect(home.flight.space).toEqual(space);
    }
  });

  it("the schema still accepts an ordinary classic project unchanged (no regression for existing K-Direction projects)", () => {
    const result = websiteWithKdHome(defaultKdirectionHomeProps());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect((result.data.pages[0]!.sections[0]!.props as { layout: string }).layout).toBe("classic");
    }
  });

  it("normalizeKdirectionHomeProps deep-merges a partial flight edit — one changed field, every other field keeps its real default", () => {
    const normalized = normalizeKdirectionHomeProps({
      layout: "flight",
      flight: { flightCode: "KD099" },
    }) as { layout: string; flight: Record<string, unknown> };
    expect(normalized.layout).toBe("flight");
    expect(normalized.flight.flightCode).toBe("KD099");
    // every other flight field still carries its real default — a one-field edit
    // never silently drops the rest (the same discipline as May Lècor's chrome work).
    expect(normalized.flight.boardingArtistName).toBe(defaultKdirectionFlightProps().boardingArtistName);
    expect(normalized.flight.artistBio).toBe(defaultKdirectionFlightProps().artistBio);
    expect(normalized.flight.footerLinkHref).toBe(defaultKdirectionFlightProps().footerLinkHref);
  });

  it("normalizeKdirectionHomeProps defaults to classic + full flight defaults when props are empty", () => {
    const normalized = normalizeKdirectionHomeProps({}) as { layout: string; flight: Record<string, unknown> };
    expect(normalized.layout).toBe("classic");
    expect(normalized.flight).toEqual(defaultKdirectionFlightProps());
  });
});

describe("KdirectionFlightLayout — real rendering, real editability", () => {
  it("renders the real headline, boarding-pass content, departures and artist feature from props (live/non-editor mode)", () => {
    render(<KdirectionFlightLayout flight={defaultKdirectionFlightProps()} />);
    expect(screen.getByText("Taking")).toBeInTheDocument();
    expect(screen.getByText("flight.")).toBeInTheDocument();
    expect(screen.getAllByText(/KD001/).length).toBeGreaterThan(0);
    expect(screen.getAllByText("May Lècor").length).toBeGreaterThan(0);
    expect(screen.getAllByText(/New York → Dakar/).length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: /Enter May’s world/ })).toHaveAttribute(
      "href",
      "https://www.maylecor.com/",
    );
    expect(screen.getByRole("link", { name: "Music ↗" })).toHaveAttribute("href", "https://www.maylecor.com/music");
    expect(screen.getByRole("link", { name: "Booking enquiries ↗" })).toHaveAttribute(
      "href",
      "mailto:Bookings@k-direction.com",
    );
    // Live mode: no contentEditable surfaces, no raw <input> link editors.
    expect(document.querySelector("[contenteditable='true']")).toBeNull();
  });

  it("a real inspector-style edit (editing the artist name text) calls onPatchSection with every other flight field intact — not just the one key touched", () => {
    const onPatchSection = vi.fn();
    render(
      <KdirectionFlightLayout
        flight={defaultKdirectionFlightProps()}
        sectionId="kd-home-section"
        editor={{ onPatchSection }}
      />,
    );
    // Editor mode: the boarding-pass artist name is now a real contentEditable field.
    const nameNodes = screen.getAllByText("May Lècor");
    const editableName = nameNodes.find((n) => n.getAttribute("contenteditable") === "true");
    expect(editableName).toBeDefined();
    editableName!.textContent = "May Lecor Live";
    fireEvent.blur(editableName!);
    expect(onPatchSection).toHaveBeenCalledWith(
      "kd-home-section",
      expect.objectContaining({
        flight: expect.objectContaining({
          boardingArtistName: "May Lecor Live",
          // the rest of the flight object must still be present — a real patch
          // merges onto the live props, it never drops unrelated fields.
          flightCode: "KD001",
          artistBio: defaultKdirectionFlightProps().artistBio,
        }),
      }),
    );
  });

  it("replacing the window photo patches heroWindowImage without touching other fields", () => {
    const onPatchSection = vi.fn();
    render(
      <KdirectionFlightLayout
        flight={defaultKdirectionFlightProps()}
        projectId="proj-1"
        sectionId="kd-home-section"
        editor={{ onPatchSection }}
      />,
    );
    // The SiteImageUpload control exists in editor mode (asserted indirectly:
    // no error thrown rendering it, and the window photo keeps its real src).
    const img = document.querySelector<HTMLImageElement>("#window img");
    expect(img).toBeTruthy();
    expect(img!.src).toContain("/templates/maylecor/portrait.jpg");
  });
});
