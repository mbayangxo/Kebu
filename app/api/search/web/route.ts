import { publicSiteRateLimit } from "@/lib/api-guard";

export async function GET(request: Request) {
  const limited = publicSiteRateLimit(request);
  if (limited) return limited;
  const query = new URL(request.url).searchParams.get("q")?.trim();
  if (!query || query.length > 200) return Response.json({ error: "Enter 1 to 200 characters." }, { status: 400 });
  const endpoint = process.env.KEBU_WEB_SEARCH_ENDPOINT;
  if (!endpoint) return Response.json({ error: "The web index is not connected yet." }, { status: 503 });
  try {
    const url = new URL(endpoint);
    if (url.protocol !== "https:" || url.username || url.password) throw new Error("Invalid endpoint");
    url.searchParams.set("q", query);
    url.searchParams.set("format", "json");
    url.searchParams.set("categories", "general");
    const response = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(7000) });
    if (!response.ok) throw new Error("Search failed");
    const payload = await response.json();
    if (!Array.isArray(payload.results)) throw new Error("Malformed search response");
    const seen = new Set<string>();
    const results = [];
    for (const hit of payload.results) {
      if (typeof hit?.title !== "string" || !hit.title.trim() || typeof hit.url !== "string" || !URL.canParse(hit.url)) continue;
      const target = new URL(hit.url);
      if (!["http:", "https:"].includes(target.protocol) || target.username || target.password || seen.has(target.href)) continue;
      seen.add(target.href);
      results.push({ url: target.href, title: hit.title, summary: typeof hit.content === "string" ? hit.content : "" });
      if (results.length === 20) break;
    }
    if (!results.length && Array.isArray(payload.unresponsive_engines) && payload.unresponsive_engines.length) throw new Error("Incomplete search");
    return Response.json({ results }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Web search is temporarily unavailable. Try again." }, { status: 502 });
  }
}
