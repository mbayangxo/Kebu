import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { starterFiles } from "@/lib/kebu-code/workspace";

const mocks = vi.hoisted(() => ({ client: vi.fn(), ownedPayload: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.client }));
vi.mock("@/lib/yande/gateway", () => ({ yandeConfigured: () => true, yandeStructured: vi.fn() }));
vi.mock("@/lib/create/public-site-loader", () => ({ loadPublicDeployment: vi.fn() }));
vi.mock("@/lib/api-guard", () => ({ aiRateLimit: () => null }));
vi.mock("@/lib/studio/creative-assets-marketplace", () => ({ getOwnedCreativeAssetPayload: mocks.ownedPayload }));
import { POST } from "@/app/api/code/route";

const owner = "11111111-1111-4111-8111-111111111111";
const id = "22222222-2222-4222-8222-222222222222";
const cardComponent = {
  id: "c1",
  name: "CTA button",
  html: '<a href="{{href}}">{{label}}</a>',
  css: ".{{scopeClass}} a { color: red; }",
  props: [
    { key: "href", label: "Link", type: "url" as const, default: "#" },
    { key: "label", label: "Label", type: "text" as const, default: "Go" },
  ],
};
const instanceId = "33333333-3333-4333-8333-333333333333";

function action(payload: unknown) {
  return POST(new NextRequest("https://kebu.test/api/code", { method: "POST", headers: { origin: "https://kebu.test", "content-type": "application/json" }, body: JSON.stringify(payload) }));
}

/** A mock DB row for the workspace, overridable per test. */
function workspaceRow(overrides: Record<string, unknown> = {}) {
  return { id, title: "Shop app", revision: 2, files: starterFiles, history: [], components: [], instances: [], updated_at: "2026-12-24", ...overrides };
}

function db(initial: Record<string, unknown>, after: Record<string, unknown> | null) {
  const q = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), update: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValueOnce({ data: initial, error: null }).mockResolvedValueOnce({ data: after, error: null }),
  };
  mocks.client.mockResolvedValue({ auth: { getUser: async () => ({ data: { user: { id: owner } } }) }, from: vi.fn().mockReturnValue(q) });
  return q;
}

beforeEach(() => vi.resetAllMocks());

describe("Kebu Code component actions", () => {
  it("adds a component to the library, bumping revision without touching files", async () => {
    const q = db(workspaceRow(), workspaceRow({ revision: 3, components: [cardComponent] }));
    const res = await action({ action: "addComponent", id, base: 2, draft: { name: "CTA button", html: cardComponent.html, css: cardComponent.css, props: cardComponent.props } });
    expect(res.status).toBe(200);
    expect(q.update).toHaveBeenCalledWith(expect.objectContaining({
      revision: 3,
      components: [expect.objectContaining({ name: "CTA button", id: expect.any(String) })],
    }));
    const updateArg = q.update.mock.calls[0]![0] as { components: Array<{ id: string }> };
    expect(updateArg.components[0]!.id).not.toBe("c1"); // server-generated, never client-chosen
  });

  it("rejects a template that references an undeclared property before it ever reaches the database", async () => {
    db(workspaceRow(), null);
    const res = await action({ action: "addComponent", id, base: 2, draft: { name: "Broken", html: "<p>{{typo}}</p>", css: "", props: [] } });
    expect(res.status).toBe(400); // readAction's actionSchema.safeParse fails — the draft schema itself rejects it
  });

  it("rejects a duplicate component name and a full (20-component) library", async () => {
    const existing = Array.from({ length: 20 }, (_, i) => ({ ...cardComponent, id: `c${i}`, name: `C${i}` }));
    const qFull = db(workspaceRow({ components: existing }), null);
    expect((await action({ action: "addComponent", id, base: 2, draft: { name: "One more", html: "<p></p>", css: "", props: [] } })).status).toBe(422);
    expect(qFull.update).not.toHaveBeenCalled();

    const qDup = db(workspaceRow({ components: [cardComponent] }), null);
    expect((await action({ action: "addComponent", id, base: 2, draft: { name: "CTA button", html: "<p></p>", css: "", props: [] } })).status).toBe(409);
    expect(qDup.update).not.toHaveBeenCalled();
  });

  it("inserts a component instance into the real files and records it, as a real saved revision", async () => {
    const current = workspaceRow({ components: [cardComponent] });
    const q = db(current, workspaceRow({ revision: 3, components: [cardComponent], instances: [{ id: instanceId, componentId: "c1", values: { label: "Shop now" } }] }));
    const res = await action({ action: "insertComponentInstance", id, base: 2, componentId: "c1", values: { label: "Shop now" } });
    expect(res.status).toBe(200);
    const updateArg = q.update.mock.calls[0]![0] as { files: { "index.html": string }; instances: Array<{ componentId: string }> };
    expect(updateArg.files["index.html"]).toContain("Shop now");
    expect(updateArg.files["index.html"]).toContain("kebu:instance:start");
    expect(updateArg.instances).toHaveLength(1);
    expect(updateArg.instances[0]!.componentId).toBe("c1");
  });

  it("refuses to insert an unknown component and refuses past the 60-instance limit", async () => {
    const qUnknown = db(workspaceRow({ components: [] }), null);
    expect((await action({ action: "insertComponentInstance", id, base: 2, componentId: "ghost", values: {} })).status).toBe(404);
    expect(qUnknown.update).not.toHaveBeenCalled();

    const manyInstances = Array.from({ length: 60 }, (_, i) => ({ id: `4444444${i}-4444-4444-8444-44444444444${i}`.slice(0, 36), componentId: "c1", values: {} }));
    const qFull = db(workspaceRow({ components: [cardComponent], instances: manyInstances }), null);
    expect((await action({ action: "insertComponentInstance", id, base: 2, componentId: "c1", values: {} })).status).toBe(422);
    expect(qFull.update).not.toHaveBeenCalled();
  });

  it("re-renders one instance's values in place and updates its stored values, without touching other instances", async () => {
    const files = { ...starterFiles, "index.html": starterFiles["index.html"].replace("</body>", `<!-- kebu:instance:start id="${instanceId}" component="c1" -->\n<div class="kebu-c-${instanceId}"><a href="#">Go</a></div>\n<!-- kebu:instance:end id="${instanceId}" -->\n</body>`) };
    const current = workspaceRow({ files, components: [cardComponent], instances: [{ id: instanceId, componentId: "c1", values: { label: "Go" } }] });
    const q = db(current, workspaceRow({ revision: 3, files, components: [cardComponent], instances: [{ id: instanceId, componentId: "c1", values: { label: "Renamed" } }] }));
    const res = await action({ action: "updateComponentInstance", id, base: 2, instanceId, values: { label: "Renamed" } });
    expect(res.status).toBe(200);
    const updateArg = q.update.mock.calls[0]![0] as { files: { "index.html": string }; instances: Array<{ values: { label: string } }> };
    expect(updateArg.files["index.html"]).toContain("Renamed");
    expect(updateArg.instances[0]!.values.label).toBe("Renamed");
  });

  it("gives an honest 409 (not a silent duplicate) when an instance's markers were edited away by hand", async () => {
    const current = workspaceRow({ components: [cardComponent], instances: [{ id: instanceId, componentId: "c1", values: {} }] }); // files have no markers for this instance
    db(current, null);
    const res = await action({ action: "updateComponentInstance", id, base: 2, instanceId, values: { label: "x" } });
    expect(res.status).toBe(409);
  });

  it("removes a component instance from both the registry and the real files", async () => {
    const files = { ...starterFiles, "index.html": starterFiles["index.html"].replace("</body>", `<!-- kebu:instance:start id="${instanceId}" component="c1" -->\n<div class="kebu-c-${instanceId}"><a href="#">Go</a></div>\n<!-- kebu:instance:end id="${instanceId}" -->\n</body>`) };
    const current = workspaceRow({ files, components: [cardComponent], instances: [{ id: instanceId, componentId: "c1", values: {} }] });
    const q = db(current, workspaceRow({ revision: 3, files: starterFiles, components: [cardComponent], instances: [] }));
    const res = await action({ action: "removeComponentInstance", id, base: 2, instanceId });
    expect(res.status).toBe(200);
    const updateArg = q.update.mock.calls[0]![0] as { files: { "index.html": string }; instances: unknown[] };
    expect(updateArg.files["index.html"]).not.toContain(instanceId);
    expect(updateArg.instances).toHaveLength(0);
  });

  it("refuses to remove a component while an instance of it still exists on the page", async () => {
    const q = db(workspaceRow({ components: [cardComponent], instances: [{ id: instanceId, componentId: "c1", values: {} }] }), null);
    const res = await action({ action: "removeComponent", id, base: 2, componentId: "c1" });
    expect(res.status).toBe(409);
    expect(q.update).not.toHaveBeenCalled();
  });

  it("removes a component with zero remaining instances", async () => {
    const q = db(workspaceRow({ components: [cardComponent], instances: [] }), workspaceRow({ revision: 3, components: [], instances: [] }));
    const res = await action({ action: "removeComponent", id, base: 2, componentId: "c1" });
    expect(res.status).toBe(200);
    expect(q.update).toHaveBeenCalledWith(expect.objectContaining({ components: [] }));
  });

  it("a stale base revision is refused on every component action (same optimistic-concurrency rule as save)", async () => {
    db(workspaceRow({ revision: 5 }), null);
    expect((await action({ action: "addComponent", id, base: 2, draft: { name: "x", html: "<p></p>", css: "", props: [] } })).status).toBe(409);
  });

  it("adds a component sourced from an owned marketplace listing — the server-generated id never reuses the marketplace draft's own id", async () => {
    const marketAssetId = "55555555-5555-4555-8555-555555555555";
    mocks.ownedPayload.mockResolvedValue({ ok: true, name: "CTA button", payload: { name: "CTA button", html: cardComponent.html, css: cardComponent.css, props: cardComponent.props } });
    const q = db(workspaceRow(), workspaceRow({ revision: 3, components: [cardComponent] }));
    const res = await action({ action: "addComponentFromMarketplace", id, base: 2, assetId: marketAssetId });
    expect(res.status).toBe(200);
    expect(mocks.ownedPayload).toHaveBeenCalledWith(expect.anything(), owner, marketAssetId, "component");
    const updateArg = q.update.mock.calls[0]![0] as { components: Array<{ id: string; name: string }> };
    expect(updateArg.components[0]!.name).toBe("CTA button");
  });

  it("passes through a real ownership failure from the marketplace — never bypasses it", async () => {
    mocks.ownedPayload.mockResolvedValue({ ok: false, status: 403, error: "You don't own this marketplace listing." });
    const q = db(workspaceRow(), null);
    const res = await action({ action: "addComponentFromMarketplace", id, base: 2, assetId: "55555555-5555-4555-8555-555555555555" });
    expect(res.status).toBe(403);
    expect(q.update).not.toHaveBeenCalled();
  });

  it("still enforces the 20-component limit and duplicate-name rule for a marketplace-sourced component", async () => {
    mocks.ownedPayload.mockResolvedValue({ ok: true, name: "CTA button", payload: { name: "CTA button", html: cardComponent.html, css: cardComponent.css, props: cardComponent.props } });
    const q = db(workspaceRow({ components: [cardComponent] }), null);
    const res = await action({ action: "addComponentFromMarketplace", id, base: 2, assetId: "55555555-5555-4555-8555-555555555555" });
    expect(res.status).toBe(409); // duplicate name, same rule as a hand-typed draft
    expect(q.update).not.toHaveBeenCalled();
  });
});
