import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

import { emptyStudioComposition } from "@/lib/studio/composition";
import { buildRemotionProgram } from "@/lib/studio/remotion-program";
import { remotionLicenseStatus, renderStudioCompositionWithRemotion, type RemotionRendererModule } from "@/lib/studio/remotion-render";

const program = buildRemotionProgram(emptyStudioComposition({ width: 1080, height: 1920 }));

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("remotionLicenseStatus — the real, honest gate (never flip this without a real purchased license)", () => {
  it("reports NOT licensed by default — this project has not purchased a Remotion company license", () => {
    vi.stubEnv("KEBU_REMOTION_LICENSE_CONFIRMED", "");
    const status = remotionLicenseStatus();
    expect(status.licensed).toBe(false);
    if (!status.licensed) {
      expect(status.reason).toMatch(/paid company license/i);
      expect(status.reason).toMatch(/\$100\/month/);
    }
  });

  it("reports licensed only on an explicit, exact confirmation flag", () => {
    vi.stubEnv("KEBU_REMOTION_LICENSE_CONFIRMED", "true");
    expect(remotionLicenseStatus()).toEqual({ licensed: true });
  });

  it("is case-insensitive but does not treat an unrelated truthy-looking string as confirmation", () => {
    vi.stubEnv("KEBU_REMOTION_LICENSE_CONFIRMED", "TRUE");
    expect(remotionLicenseStatus().licensed).toBe(true);
    vi.stubEnv("KEBU_REMOTION_LICENSE_CONFIRMED", "yes");
    expect(remotionLicenseStatus().licensed).toBe(false);
  });
});

describe("renderStudioCompositionWithRemotion — real calls into @remotion/renderer's documented API, gated, never silently activated", () => {
  it("refuses to render at all when unlicensed — never touches loadRenderer", async () => {
    vi.stubEnv("KEBU_REMOTION_LICENSE_CONFIRMED", "");
    const loadRenderer = vi.fn();
    const result = await renderStudioCompositionWithRemotion(program, { entryPoint: "remotion/Root.tsx", outputPath: "/tmp/out.mp4" }, loadRenderer);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/paid company license/i);
    expect(loadRenderer).not.toHaveBeenCalled();
  });

  it("the real DEFAULT loader (no @remotion/renderer installed) throws an honest 'not installed' error, even when licensed", async () => {
    vi.stubEnv("KEBU_REMOTION_LICENSE_CONFIRMED", "true");
    const result = await renderStudioCompositionWithRemotion(program, { entryPoint: "remotion/Root.tsx", outputPath: "/tmp/out.mp4" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/not installed/i);
  });

  it("when licensed and a real renderer is supplied, calls bundle → selectComposition → renderMedia with the documented argument shape, in order", async () => {
    vi.stubEnv("KEBU_REMOTION_LICENSE_CONFIRMED", "true");
    const calls: string[] = [];
    const fakeComposition = { id: program.compositionId };
    const renderer: RemotionRendererModule = {
      bundle: vi.fn(async (opts) => { calls.push("bundle"); expect(opts.entryPoint).toBe("remotion/Root.tsx"); return "file:///serve"; }),
      selectComposition: vi.fn(async (opts) => {
        calls.push("selectComposition");
        expect(opts.serveUrl).toBe("file:///serve");
        expect(opts.id).toBe(program.compositionId);
        expect(opts.inputProps).toBe(program.props);
        return fakeComposition;
      }),
      renderMedia: vi.fn(async (opts) => {
        calls.push("renderMedia");
        expect(opts.composition).toBe(fakeComposition);
        expect(opts.serveUrl).toBe("file:///serve");
        expect(opts.outputLocation).toBe("/tmp/out.mp4");
        expect(opts.inputProps).toBe(program.props);
      }),
    };
    const result = await renderStudioCompositionWithRemotion(
      program,
      { entryPoint: "remotion/Root.tsx", outputPath: "/tmp/out.mp4" },
      async () => renderer,
    );
    expect(result).toEqual({ ok: true, outputPath: "/tmp/out.mp4" });
    expect(calls).toEqual(["bundle", "selectComposition", "renderMedia"]);
  });

  it("passes a real codec through, defaulting to h264", async () => {
    vi.stubEnv("KEBU_REMOTION_LICENSE_CONFIRMED", "true");
    const renderMedia = vi.fn(async (_opts: Parameters<RemotionRendererModule["renderMedia"]>[0]) => undefined);
    const renderer: RemotionRendererModule = {
      bundle: async () => "file:///serve",
      selectComposition: async () => ({}),
      renderMedia,
    };
    await renderStudioCompositionWithRemotion(program, { entryPoint: "remotion/Root.tsx", outputPath: "/tmp/out.mp4" }, async () => renderer);
    expect(renderMedia.mock.calls[0]![0]!.codec).toBe("h264");

    await renderStudioCompositionWithRemotion(program, { entryPoint: "remotion/Root.tsx", outputPath: "/tmp/out.mp4", codec: "vp9" }, async () => renderer);
    expect(renderMedia.mock.calls[1]![0]!.codec).toBe("vp9");
  });

  it("returns an honest {ok:false} rather than throwing when the real renderer rejects", async () => {
    vi.stubEnv("KEBU_REMOTION_LICENSE_CONFIRMED", "true");
    const renderer: RemotionRendererModule = {
      bundle: async () => { throw new Error("webpack bundling failed"); },
      selectComposition: async () => ({}),
      renderMedia: async () => undefined,
    };
    const result = await renderStudioCompositionWithRemotion(program, { entryPoint: "remotion/Root.tsx", outputPath: "/tmp/out.mp4" }, async () => renderer);
    expect(result).toEqual({ ok: false, error: "webpack bundling failed" });
  });
});
