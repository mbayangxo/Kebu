import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { upgradeKdirectionHomeToFlightLayout } from "@/lib/create/upgrade-portfolio-kdirection";
import { defaultKdirectionFlightProps, defaultKdirectionHomeProps } from "@/lib/create/kdirection-defaults";

/**
 * A minimal fake Supabase client covering exactly the calls
 * upgradeKdirectionHomeToFlightLayout makes: legacyProjectWriteBlocker's own
 * `projects` read, then `project_pages`/`project_sections` reads, then one
 * `project_sections` update. No real database — this is the same spirit as
 * legacy-helper-guards.integration.test.ts's own `client()` helper, extended
 * to also exercise the real success path (that file only covers the guard).
 */
function fakeClient(opts: {
  homeSectionProps: Record<string, unknown>;
  updateCapture: { props?: Record<string, unknown> };
}) {
  const from = vi.fn((table: string) => {
    if (table === "projects") {
      return {
        select: () => ({
          eq: () => ({ maybeSingle: async () => ({ data: { document_schema_version: null }, error: null }) }),
        }),
      };
    }
    if (table === "project_pages") {
      return {
        select: () => ({
          eq: async () => ({ data: [{ id: "home-page-1", slug: "home" }], error: null }),
        }),
      };
    }
    if (table === "project_sections") {
      return {
        select: () => ({
          eq: async () => ({
            data: [{ id: "kd-home-section-1", section_type: "kdirection-home", props: opts.homeSectionProps }],
            error: null,
          }),
        }),
        update: (payload: { props: Record<string, unknown> }) => ({
          eq: async () => {
            opts.updateCapture.props = payload.props;
            return { error: null };
          },
        }),
      };
    }
    throw new Error(`Unexpected table ${table}`);
  });
  return { db: { from } as unknown as SupabaseClient, from };
}

describe("upgradeKdirectionHomeToFlightLayout — the real migration to the editable flight design", () => {
  it("moves a classic kdirection-home section onto layout:'flight' with real content defaults", async () => {
    const capture: { props?: Record<string, unknown> } = {};
    const { db } = fakeClient({ homeSectionProps: defaultKdirectionHomeProps(), updateCapture: capture });

    const result = await upgradeKdirectionHomeToFlightLayout(db, "kd-project-1");

    expect(result.upgraded).toBe(true);
    expect(capture.props).toBeDefined();
    expect(capture.props!.layout).toBe("flight");
    expect((capture.props!.flight as Record<string, unknown>).flightCode).toBe("KD001");
    expect((capture.props!.flight as Record<string, unknown>).boardingArtistName).toBe("May Lècor");
  });

  it("is a safe no-op when the project is already on the flight layout", async () => {
    const capture: { props?: Record<string, unknown> } = {};
    const { db, from } = fakeClient({
      homeSectionProps: { ...defaultKdirectionHomeProps(), layout: "flight", flight: defaultKdirectionFlightProps() },
      updateCapture: capture,
    });

    const result = await upgradeKdirectionHomeToFlightLayout(db, "kd-project-1");

    expect(result).toMatchObject({ upgraded: false, detail: expect.stringMatching(/Already/) });
    expect(capture.props).toBeUndefined(); // never calls update
    expect(from).not.toHaveBeenCalledWith("project_sections", expect.anything()); // no write attempted beyond reads
  });

  it("preserves an already-customized flight object instead of overwriting it with fresh defaults", async () => {
    const capture: { props?: Record<string, unknown> } = {};
    const customFlight = { ...defaultKdirectionFlightProps(), flightCode: "KD777", boardingArtistName: "Someone Else" };
    const { db } = fakeClient({
      homeSectionProps: { ...defaultKdirectionHomeProps(), flight: customFlight },
      updateCapture: capture,
    });

    const result = await upgradeKdirectionHomeToFlightLayout(db, "kd-project-1");

    expect(result.upgraded).toBe(true);
    expect((capture.props!.flight as Record<string, unknown>).flightCode).toBe("KD777");
    expect((capture.props!.flight as Record<string, unknown>).boardingArtistName).toBe("Someone Else");
  });
});
