import { afterEach, expect, it, vi } from "vitest";
import { GET } from "@/app/api/search/web/route";

const request = () => new Request("http://localhost/api/search/web?q=Dakar%20design");
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
it("reports an unconfigured index", async () => {
  vi.stubEnv("KEBU_WEB_SEARCH_ENDPOINT", "");
  expect((await GET(request())).status).toBe(503);
});
it("encodes the query and returns distinct safe source links", async () => {
  vi.stubEnv("KEBU_WEB_SEARCH_ENDPOINT", "https://index.example/search");
  const hit = { title: "Design", url: "https://example.org", content: "A result" };
  const send = vi.fn().mockResolvedValue(Response.json({ results: [hit, hit, { ...hit, url: "javascript:void(0)" }] }));
  vi.stubGlobal("fetch", send);
  const response = await GET(request());
  expect(send.mock.calls[0][0].searchParams.get("q")).toBe("Dakar design");
  expect((await response.json()).results).toEqual([{ title: "Design", url: "https://example.org/", summary: "A result" }]);
});
