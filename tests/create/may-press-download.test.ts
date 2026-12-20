import { readFile } from "node:fs/promises";
import JSZip from "jszip";
import { describe, expect, it, vi } from "vitest";

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient }));

import { GET } from "@/app/api/may-press/route";

const email = "reviewer@example.test";

function session(approval?: string, owner = false, confirmed = true) {
  const single = vi.fn().mockResolvedValue({ data: { owner_id: owner ? "requester" : "owner" } });
  const from = vi.fn(() => ({ select: () => ({ eq: () => ({ single }) }) }));
  createClient.mockResolvedValue({
    auth: { getUser: async () => ({
      data: { user: { id: "requester", email, email_confirmed_at: confirmed ? "2026-12-01" : null, app_metadata: { may_press_email: approval } } },
    }) },
    from,
  });
  return from;
}

describe("May Lècor press archive", () => {
  it("requires a confirmed email and keeps the response private", async () => {
    const from = session(email, false, false);
    const response = await GET();
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(from).not.toHaveBeenCalled();
  });

  it("denies missing and stale approvals for non-owners", async () => {
    session();
    expect((await GET()).status).toBe(403);
    session("old@example.test");
    expect((await GET()).status).toBe(403);
  });

  it.each([["an approved reviewer", email, false], ["the site owner", undefined, true]])(
    "streams the packaged archive for %s",
    async (_, approval, owner) => {
      session(approval, owner);
      const response = await GET();
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(response.headers.get("content-disposition")).toContain("May-Lecor-Press.zip");
      const zip = await JSZip.loadAsync(await response.arrayBuffer());
      expect(Object.keys(zip.files).sort()).toEqual(["May-Lecor.txt", "press-photoshoot.png", "yaw-laa-taan-cover.png"]);
      expect(await zip.file("May-Lecor.txt")!.async("string")).toContain("May");
      for (const name of ["press-photoshoot.png", "yaw-laa-taan-cover.png"]) {
        const archived = await zip.file(name)!.async("nodebuffer");
        expect(archived.equals(await readFile("public/templates/maylecor/" + name))).toBe(true);
      }
    },
  );
});
