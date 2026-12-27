import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildStructuredSiteFromBrief, generateWebsiteWithAi } from "@/lib/create/ai-generate";
import { createWebsiteBriefSchema } from "@/lib/create/website-schema";
import { generateStudioCampaignWithAi, studioGenerateBriefSchema } from "@/lib/studio/ai-generate";
import { generateStudioPresentationWithAi, studioPresentationBriefSchema } from "@/lib/studio/ai-presentation";
import { generateStudioVideoWithAi, studioVideoBriefSchema } from "@/lib/studio/ai-video";
import { generateStudioMoodboardWithAi, studioMoodboardBriefSchema } from "@/lib/studio/ai-moodboard";
import { generateStudioMagazineWithAi, studioMagazineBriefSchema } from "@/lib/studio/ai-magazine";
import { canvasDocumentSchema } from "@/lib/studio/canvas-document";
import { studioCompositionSchema } from "@/lib/studio/composition";
import { STUDIO_FONTS_CATALOG } from "@/lib/studio/fonts-catalog";
import { yandeChat } from "@/lib/yande/gateway";

vi.mock("server-only", () => ({}));
const { insert } = vi.hoisted(() => ({ insert: vi.fn() }));
vi.mock("@/lib/opportunity/admin", () => ({
  createServiceClient: () => ({ from: (table: string) => {
    if (table !== "yande_interactions") throw new Error("Unexpected privileged table");
    return { insert };
  } }),
}));
// Build It For Me's style-reference fetch is its own narrowly-scoped,
// mechanism-level mock here: this suite proves the real HTTP request body
// Yande's shared gateway actually sends when images are attached, not
// whether a real network fetch of a customer's uploaded screenshot
// succeeds (lib/generation/reference-images.test.ts already covers that
// fetch/trust/warning logic directly against a real trust boundary).
const { fetchReferenceImages } = vi.hoisted(() => ({ fetchReferenceImages: vi.fn() }));
vi.mock("@/lib/generation/reference-images", () => ({ fetchReferenceImages }));

// Real installed SDK and HTTP transport, with explicitly local provider replies.
// Usage storage is a recording fixture; this is not merchant/provider or hosted DB acceptance.
type ProviderReply = { text: string; stop?: string | null; status?: number };
type ProviderImageBlock = { type: "image"; source: { type: "base64"; media_type: string; data: string } };
type ProviderTextBlock = { type: "text"; text: string };
type ProviderRequest = { model: string; system: string; thinking?: unknown; messages: { role: string; content: string | (ProviderImageBlock | ProviderTextBlock)[] }[] };
const requests: ProviderRequest[] = [];
const replies: ProviderReply[] = [];
let origin: string;
const server = createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  requests.push(JSON.parse(Buffer.concat(chunks).toString()) as ProviderRequest);
  const reply = replies.shift();
  if (!reply || req.url !== "/v1/messages") {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ type: "error", error: { type: "api_error", message: "Missing isolated provider reply" } }));
    return;
  }
  res.writeHead(reply.status ?? 200, { "Content-Type": "application/json", "request-id": "local-generation-fixture" });
  res.end(JSON.stringify(reply.status ? { type: "error", error: { type: "api_error", message: "isolated provider diagnostic" } } : {
    id: "msg_local_fixture", type: "message", role: "assistant", model: requests.at(-1)!.model,
    content: [{ type: "text", text: reply.text }], stop_reason: reply.stop === undefined ? "end_turn" : reply.stop,
    stop_sequence: null, usage: { input_tokens: 17, output_tokens: 29 },
  }));
});
beforeAll(async () => {
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
});
beforeEach(() => {
  requests.length = 0; replies.length = 0;
  insert.mockReset().mockResolvedValue({ error: null });
  fetchReferenceImages.mockReset().mockResolvedValue({ images: [], warnings: [] });
  vi.stubEnv("ANTHROPIC_API_KEY", "isolated-not-a-real-key");
  vi.stubEnv("ANTHROPIC_BASE_URL", origin);
  vi.stubEnv("KEBU_WEBSITE_AI_MODEL", "test-authorized-builder-model");
});
afterEach(() => vi.unstubAllEnvs());
const brief = () => createWebsiteBriefSchema.parse({ mode: "ai", businessName: "Test artist", category: "music", countryCode: "SN", locale: "en", description: "Artist portfolio using only supplied facts and approved photographs.", desiredPages: ["home", "music", "videos"] });
const studioBrief = () => studioGenerateBriefSchema.parse({ prompt: "Create a campaign for my Dakar skincare launch", businessName: "Test brand" });
const packText = JSON.stringify({ designs: [{ title: "Launch", designType: "instagram_post", headline: "Our launch", businessName: "Test brand" }] });
const presentationBrief = () => studioPresentationBriefSchema.parse({ prompt: "Pitch my Dakar skincare brand to a distributor", businessName: "Test brand", slideCount: 4 });
const deckText = JSON.stringify({
  title: "Test brand",
  slides: [
    { heading: "Test brand", body: ["Skincare made in Dakar"], layout: "title" },
    { heading: "The problem", body: ["Imported skincare is expensive", "Local ingredients are underused"], layout: "content" },
    { heading: "The product", body: ["Natural oils, locally sourced", "Editorial packaging"], layout: "content" },
    { heading: "Thank you", body: ["Contact: hello@testbrand.example"], layout: "closing" },
  ],
});
const videoBrief = () => studioVideoBriefSchema.parse({ prompt: "A short promo for my Dakar skincare brand's new oil", businessName: "Test brand", sceneCount: 4 });
const videoText = JSON.stringify({
  title: "Test brand",
  scenes: [
    { name: "Opening", caption: "Test brand", durationMs: 2000 },
    { name: "The product", caption: "Natural oils, locally sourced", durationMs: 3000 },
    { name: "Why it matters", caption: "Made for everyday Dakar life", durationMs: 3000 },
    { name: "Call to action", caption: "Shop on WhatsApp today", durationMs: 2000 },
  ],
});
const moodboardBrief = () => studioMoodboardBriefSchema.parse({ prompt: "A warm, editorial skincare brand from Dakar", businessName: "Test brand" });
const realHeadlineFont = STUDIO_FONTS_CATALOG.find(f => f.role === "display")!.family;
const realBodyFont = STUDIO_FONTS_CATALOG.find(f => f.role === "body")!.family;
const moodboardText = JSON.stringify({
  title: "Test brand",
  moodWords: ["Warm", "Editorial", "Confident"],
  palette: [
    { hex: "#1C1A45", name: "Midnight" },
    { hex: "#E05A2B", name: "Clay" },
    { hex: "#FAFAF8", name: "Sand" },
    { hex: "#111111", name: "Ink" },
  ],
  typography: { headlineFont: realHeadlineFont, bodyFont: realBodyFont, rationale: "A confident editorial pairing." },
  directionNote: "Warm, locally-sourced skincare with an editorial, confident visual tone.",
});
const magazineBrief = () => studioMagazineBriefSchema.parse({ prompt: "An editorial feature on my Dakar skincare brand", businessName: "Test brand", pageCount: 4 });
const magazineText = JSON.stringify({
  title: "Test brand",
  coverHeadline: "Natural, made for Dakar",
  coverSubhead: "A new chapter in local skincare",
  spreads: [
    { heading: "The idea", body: "Skincare made from locally sourced oils." },
    { heading: "Why it matters", body: "Built for everyday life in Dakar's climate." },
    { heading: "What's next", body: "Available now on WhatsApp." },
  ],
});
const catalogBrief = () => studioMagazineBriefSchema.parse({
  kind: "catalog",
  prompt: "Our skincare product catalog",
  businessName: "Test brand",
  products: [
    { name: "Argan oil 100ml", priceLabel: "5,000 CFA" },
    { name: "Shea butter", priceLabel: "3,500 CFA", imageUrl: "https://my-project.supabase.co/shea.jpg" },
  ],
});
const catalogText = JSON.stringify({
  title: "Test brand",
  coverHeadline: "Our collection",
  sectionIntro: "A small collection of natural skincare essentials.",
});

describe("Builder and Studio through the shared Yande transport", () => {
  it("sends the actual Builder request and records its authenticated owner", async () => {
    replies.push({ text: JSON.stringify(buildStructuredSiteFromBrief(brief())) });
    const result = await generateWebsiteWithAi(brief(), "authenticated-owner");
    expect(result).toMatchObject({ ok: true, usedAi: true, repaired: false });
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ model: "test-authorized-builder-model", thinking: { type: "adaptive" } });
    expect(requests[0].system).toContain("one Kebu AI system");
    expect(requests[0].system).toContain("never as visitor-facing copy");
    expect(requests[0].messages[0].content).toContain("home, music, videos");
    expect(insert).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ user_id: "authenticated-owner", feature: "builder_website_generate", model: "test-authorized-builder-model", outcome: "ok", input_tokens: 17, output_tokens: 29 }));
  });

  it("preserves page validation and records both real requests in a repair attempt", async () => {
    const partial = buildStructuredSiteFromBrief(brief());
    partial.pages = partial.pages.filter(page => page.slug !== "videos");
    replies.push({ text: JSON.stringify(partial) }, { text: JSON.stringify(partial) });
    expect(await generateWebsiteWithAi(brief(), "owner")).toMatchObject({ ok: false, code: "AI_GENERATION_FAILED", status: 502 });
    expect(requests).toHaveLength(2);
    expect(requests[1].messages[0].content).toContain("Missing requested pages: videos");
    expect(insert).toHaveBeenCalledTimes(2);
    for (const [entry] of insert.mock.calls) expect(entry.user_id).toBe("owner");
  });

  it.each(["max_tokens", "model_context_window_exceeded", "refusal", "pause_turn", "tool_use", null])("rejects unfinished Builder assets even with valid JSON: %s", async stop => {
    replies.push({ text: JSON.stringify(buildStructuredSiteFromBrief(brief())), stop });
    const result = await generateWebsiteWithAi(brief(), "owner");
    expect(result).toMatchObject({ ok: false, status: 502 });
    expect(result).not.toHaveProperty("definition");
    expect(requests).toHaveLength(1);
    expect(insert).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ user_id: "owner", outcome: "error", input_tokens: 17, output_tokens: 29 }));
  });

  it("does not retry provider failure or expose its diagnostics to the buyer", async () => {
    replies.push({ status: 500, text: "" });
    const result = await generateWebsiteWithAi(brief(), "owner");
    expect(result).toMatchObject({ ok: false, status: 502 });
    expect(JSON.stringify(result)).not.toContain("isolated provider diagnostic");
    expect(requests).toHaveLength(1);
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ outcome: "error", user_id: "owner" }));
  });

  it("keeps missing credentials honest without making an HTTP request", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "   ");
    expect(await generateWebsiteWithAi(brief(), "owner")).toMatchObject({ ok: false, status: 503, code: "AI_UNAVAILABLE" });
    expect(requests).toHaveLength(0); expect(insert).not.toHaveBeenCalled();
  });

  it("generates schema-valid editable Studio canvases and records the same owner", async () => {
    replies.push({ text: packText });
    const result = await generateStudioCampaignWithAi(studioBrief(), "studio-owner");
    expect(result).toMatchObject({ ok: true, usedAi: true });
    if (!result.ok) throw new Error(result.error);
    for (const design of result.designs) expect(canvasDocumentSchema.safeParse(design.canvas).success).toBe(true);
    expect(requests).toHaveLength(1);
    expect(requests[0].model).toBe("claude-sonnet-5-5");
    expect(requests[0].system).toContain("one Kebu AI system");
    expect(requests[0].messages).toHaveLength(1);
    expect(insert).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ user_id: "studio-owner", feature: "studio_campaign_generate", outcome: "ok" }));
  });

  it("never calls a truncated Studio pack an AI success", async () => {
    replies.push({ text: packText, stop: "max_tokens" });
    expect(await generateStudioCampaignWithAi(studioBrief(), "studio-owner")).toMatchObject({ ok: true, usedAi: false, fallback: true });
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ user_id: "studio-owner", outcome: "error", output_tokens: 29 }));
  });

  it("keeps the explicitly labelled local Studio engine available without credentials", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", " ");
    expect(await generateStudioCampaignWithAi(studioBrief(), "studio-owner")).toMatchObject({ ok: true, usedAi: false, fallback: true });
    expect(requests).toHaveLength(0); expect(insert).not.toHaveBeenCalled();
  });

  it("keeps the generated asset usable when usage logging is unavailable", async () => {
    insert.mockRejectedValueOnce(new Error("isolated database unavailable"));
    replies.push({ text: JSON.stringify(buildStructuredSiteFromBrief(brief())) });
    expect(await generateWebsiteWithAi(brief(), "owner")).toMatchObject({ ok: true, usedAi: true });
    expect(requests).toHaveLength(1);
  });

  it("sends a real attached style reference as an actual image content block, ahead of the text, with an explicit style-only/never-copy instruction", async () => {
    fetchReferenceImages.mockResolvedValue({ images: [{ data: "ZmFrZS1yZWZlcmVuY2U=", mediaType: "image/png" }], warnings: [] });
    replies.push({ text: JSON.stringify(buildStructuredSiteFromBrief(brief())) });
    const withReference = createWebsiteBriefSchema.parse({ ...brief(), styleReferenceUrls: ["https://example-storage.supabase.co/style.png"] });
    const result = await generateWebsiteWithAi(withReference, "owner");
    expect(result).toMatchObject({ ok: true, usedAi: true });
    expect(fetchReferenceImages).toHaveBeenCalledWith(["https://example-storage.supabase.co/style.png"]);
    expect(requests).toHaveLength(1);
    expect(requests[0].system).toContain("STYLE REFERENCE");
    expect(requests[0].system).toContain("Never copy their literal text");
    const content = requests[0].messages[0].content;
    if (typeof content === "string") throw new Error("expected a multimodal content-block array");
    expect(content[0]).toMatchObject({ type: "image", source: { type: "base64", media_type: "image/png", data: "ZmFrZS1yZWZlcmVuY2U=" } });
    expect(content.at(-1)).toMatchObject({ type: "text" });
  });

  it("proceeds text-only and surfaces a real warning when every style reference fails to fetch", async () => {
    fetchReferenceImages.mockResolvedValue({ images: [], warnings: ["https://example-storage.supabase.co/bad.png: could not be downloaded."] });
    replies.push({ text: JSON.stringify(buildStructuredSiteFromBrief(brief())) });
    const withReference = createWebsiteBriefSchema.parse({ ...brief(), styleReferenceUrls: ["https://example-storage.supabase.co/bad.png"] });
    const result = await generateWebsiteWithAi(withReference, "owner");
    expect(result).toMatchObject({ ok: true, usedAi: true, referenceWarnings: ["https://example-storage.supabase.co/bad.png: could not be downloaded."] });
    expect(requests[0].system).not.toContain("STYLE REFERENCE");
    expect(typeof requests[0].messages[0].content).toBe("string");
  });

  it("never attaches a style reference image when none was supplied — zero behavior change for every existing Build It For Me brief", async () => {
    replies.push({ text: JSON.stringify(buildStructuredSiteFromBrief(brief())) });
    const result = await generateWebsiteWithAi(brief(), "owner");
    expect(result).toMatchObject({ ok: true, usedAi: true, referenceWarnings: undefined });
    expect(fetchReferenceImages).not.toHaveBeenCalled();
    expect(requests[0].system).not.toContain("STYLE REFERENCE");
  });

  it("attaches owner style-reference images as real multimodal input to the Builder generation request", async () => {
    fetchReferenceImages.mockResolvedValue({ images: [{ data: "ZmFrZS1pbWFnZS1ieXRlcw==", mediaType: "image/jpeg" }], warnings: [] });
    const withRefs = createWebsiteBriefSchema.parse({ ...brief(), styleReferenceUrls: ["https://my-project.supabase.co/storage/v1/object/public/site-assets/ref.jpg"] });
    replies.push({ text: JSON.stringify(buildStructuredSiteFromBrief(withRefs)) });
    const result = await generateWebsiteWithAi(withRefs, "owner");
    expect(result).toMatchObject({ ok: true, usedAi: true });
    expect(fetchReferenceImages).toHaveBeenCalledExactlyOnceWith(["https://my-project.supabase.co/storage/v1/object/public/site-assets/ref.jpg"]);
    expect(requests[0]!.messages[0]!.content).toEqual([
      { type: "image", source: { type: "base64", media_type: "image/jpeg", data: "ZmFrZS1pbWFnZS1ieXRlcw==" } },
      { type: "text", text: expect.any(String) },
    ]);
    expect(requests[0]!.system).toContain("STYLE REFERENCE IMAGES ARE ATTACHED");
  });

  it("surfaces unusable style references as an honest warning, generation still succeeds", async () => {
    fetchReferenceImages.mockResolvedValue({ images: [], warnings: ["A design reference was skipped — it is not a trusted Kebu upload."] });
    const withRefs = createWebsiteBriefSchema.parse({ ...brief(), styleReferenceUrls: ["https://evil.example.com/x.jpg"] });
    replies.push({ text: JSON.stringify(buildStructuredSiteFromBrief(withRefs)) });
    const result = await generateWebsiteWithAi(withRefs, "owner");
    expect(result).toMatchObject({ ok: true, usedAi: true, styleReferenceWarnings: ["A design reference was skipped — it is not a trusted Kebu upload."] });
    // No images attached: the plain-string message shape every existing caller already sends.
    expect(typeof requests[0]!.messages[0]!.content).toBe("string");
    expect(requests[0]!.system).not.toContain("STYLE REFERENCE IMAGES ARE ATTACHED");
  });

  it("never fetches style references when the brief supplies none", async () => {
    replies.push({ text: JSON.stringify(buildStructuredSiteFromBrief(brief())) });
    await generateWebsiteWithAi(brief(), "owner");
    expect(fetchReferenceImages).not.toHaveBeenCalled();
  });

  it("generates a schema-valid, editable moodboard using a real Studio font pairing and records the same owner", async () => {
    replies.push({ text: moodboardText });
    const result = await generateStudioMoodboardWithAi(moodboardBrief(), "mood-owner");
    expect(result).toMatchObject({ ok: true, usedAi: true, title: "Test brand" });
    if (!result.ok) throw new Error(result.error);
    expect(canvasDocumentSchema.safeParse(result.canvas).success).toBe(true);
    expect(result.canvas.pages).toHaveLength(1);
    const headline = result.canvas.layers.find(l => l.name === "Headline specimen");
    expect(headline?.fontFamily).toBe(realHeadlineFont);
    expect(result.canvas.layers.some(l => l.type === "image")).toBe(false);
    expect(requests).toHaveLength(1);
    expect(requests[0].model).toBe("claude-sonnet-5-5");
    expect(insert).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ user_id: "mood-owner", feature: "studio_moodboard_generate", outcome: "ok" }));
  });

  it("falls back to a real, loadable font when the model proposes one outside Kebu's catalog", async () => {
    replies.push({ text: JSON.stringify({ ...JSON.parse(moodboardText), typography: { headlineFont: "Not A Real Font", bodyFont: "Also Fake", rationale: "x" } }) });
    const result = await generateStudioMoodboardWithAi(moodboardBrief(), "mood-owner");
    expect(result).toMatchObject({ ok: true, usedAi: true });
    if (!result.ok) throw new Error(result.error);
    const headline = result.canvas.layers.find(l => l.name === "Headline specimen");
    expect(STUDIO_FONTS_CATALOG.some(f => f.family === headline?.fontFamily)).toBe(true);
  });

  it("never calls a truncated moodboard an AI success", async () => {
    replies.push({ text: moodboardText, stop: "max_tokens" });
    const result = await generateStudioMoodboardWithAi(moodboardBrief(), "mood-owner");
    expect(result).toMatchObject({ ok: true, usedAi: false, fallback: true });
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ user_id: "mood-owner", outcome: "error" }));
  });

  it("keeps the explicitly labelled local moodboard engine available without credentials", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", " ");
    const result = await generateStudioMoodboardWithAi(moodboardBrief(), "mood-owner");
    expect(result).toMatchObject({ ok: true, usedAi: false, fallback: true });
    expect(requests).toHaveLength(0);
    expect(insert).not.toHaveBeenCalled();
  });

  it("generates a schema-valid, editable multi-page magazine and records the same owner", async () => {
    replies.push({ text: magazineText });
    const result = await generateStudioMagazineWithAi(magazineBrief(), "mag-owner");
    expect(result).toMatchObject({ ok: true, usedAi: true, title: "Test brand" });
    if (!result.ok) throw new Error(result.error);
    expect(canvasDocumentSchema.safeParse(result.canvas).success).toBe(true);
    expect(result.canvas.pages).toHaveLength(4);
    expect(result.canvas.pages[0]!.name).toBe("Cover");
    expect(requests).toHaveLength(1);
    expect(insert).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ user_id: "mag-owner", feature: "studio_magazine_generate", outcome: "ok" }));
  });

  it("never calls a truncated magazine an AI success", async () => {
    replies.push({ text: magazineText, stop: "max_tokens" });
    const result = await generateStudioMagazineWithAi(magazineBrief(), "mag-owner");
    expect(result).toMatchObject({ ok: true, usedAi: false, fallback: true });
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ user_id: "mag-owner", outcome: "error" }));
  });

  it("generates a real catalog from the owner's own products — the model never invents one", async () => {
    replies.push({ text: catalogText });
    const result = await generateStudioMagazineWithAi(catalogBrief(), "mag-owner");
    expect(result).toMatchObject({ ok: true, usedAi: true });
    if (!result.ok) throw new Error(result.error);
    expect(canvasDocumentSchema.safeParse(result.canvas).success).toBe(true);
    expect(result.canvas.pages).toHaveLength(2);
    const allText = result.canvas.pages.flatMap(p => p.layers.map(l => l.text ?? "")).join(" | ");
    expect(allText).toContain("Argan oil 100ml");
    expect(allText).toContain("Shea butter");
    // The real product list reaches the model's user turn...
    expect(requests[0].messages[0].content).toContain("Argan oil 100ml");
    // ...and the system prompt explicitly forbids inventing beyond it.
    expect(requests[0].system).toMatch(/never invent/i);
  });

  it("keeps the explicitly labelled local magazine/catalog engine available without credentials", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", " ");
    const result = await generateStudioMagazineWithAi(magazineBrief(), "mag-owner");
    expect(result).toMatchObject({ ok: true, usedAi: false, fallback: true });
    expect(requests).toHaveLength(0);
    expect(insert).not.toHaveBeenCalled();
  });

  it("generates a schema-valid, editable multi-slide Studio deck and records the same owner", async () => {
    replies.push({ text: deckText });
    const result = await generateStudioPresentationWithAi(presentationBrief(), "deck-owner");
    expect(result).toMatchObject({ ok: true, usedAi: true, title: "Test brand" });
    if (!result.ok) throw new Error(result.error);
    expect(canvasDocumentSchema.safeParse(result.canvas).success).toBe(true);
    expect(result.canvas.pages).toHaveLength(4);
    expect(result.canvas.pages[0]!.layers.some(l => l.text?.includes("Test brand"))).toBe(true);
    expect(result.canvas.pages[1]!.layers.some(l => l.text?.includes("Imported skincare"))).toBe(true);
    expect(requests).toHaveLength(1);
    expect(requests[0].model).toBe("claude-sonnet-5-5");
    expect(requests[0].system).toContain("one Kebu AI system");
    expect(insert).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ user_id: "deck-owner", feature: "studio_presentation_generate", outcome: "ok" }));
  });

  it("never calls a truncated deck an AI success", async () => {
    replies.push({ text: deckText, stop: "max_tokens" });
    const result = await generateStudioPresentationWithAi(presentationBrief(), "deck-owner");
    expect(result).toMatchObject({ ok: true, usedAi: false, fallback: true });
    if (!result.ok) throw new Error(result.error);
    expect(canvasDocumentSchema.safeParse(result.canvas).success).toBe(true);
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ user_id: "deck-owner", outcome: "error" }));
  });

  it("falls back honestly when the model's JSON does not match the deck schema", async () => {
    replies.push({ text: JSON.stringify({ not: "a deck" }) });
    const result = await generateStudioPresentationWithAi(presentationBrief(), "deck-owner");
    expect(result).toMatchObject({ ok: true, usedAi: false, fallback: true });
    if (!result.ok) throw new Error(result.error);
    expect(canvasDocumentSchema.safeParse(result.canvas).success).toBe(true);
    expect(result.canvas.pages.length).toBeGreaterThanOrEqual(3);
  });

  it("keeps the explicitly labelled local deck engine available without credentials", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", " ");
    const result = await generateStudioPresentationWithAi(presentationBrief(), "deck-owner");
    expect(result).toMatchObject({ ok: true, usedAi: false, fallback: true });
    expect(requests).toHaveLength(0);
    expect(insert).not.toHaveBeenCalled();
  });

  it("generates a schema-valid, editable multi-scene video storyboard and records the same owner", async () => {
    replies.push({ text: videoText });
    const result = await generateStudioVideoWithAi(videoBrief(), "video-owner");
    expect(result).toMatchObject({ ok: true, usedAi: true, title: "Test brand" });
    if (!result.ok) throw new Error(result.error);
    expect(studioCompositionSchema.safeParse(result.composition).success).toBe(true);
    expect(result.composition.storyboard).toHaveLength(4);
    expect(result.composition.clips).toHaveLength(8);
    expect(result.composition.clips.every(c => c.sourceUrl === "")).toBe(true);
    expect(result.composition.clips.some(c => c.captionText?.includes("Shop on WhatsApp"))).toBe(true);
    expect(requests).toHaveLength(1);
    expect(requests[0].model).toBe("claude-sonnet-5-5");
    expect(insert).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ user_id: "video-owner", feature: "studio_video_generate", outcome: "ok" }));
  });

  it("never calls a truncated storyboard an AI success", async () => {
    replies.push({ text: videoText, stop: "max_tokens" });
    const result = await generateStudioVideoWithAi(videoBrief(), "video-owner");
    expect(result).toMatchObject({ ok: true, usedAi: false, fallback: true });
    if (!result.ok) throw new Error(result.error);
    expect(studioCompositionSchema.safeParse(result.composition).success).toBe(true);
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ user_id: "video-owner", outcome: "error" }));
  });

  it("falls back honestly when the model's JSON does not match the storyboard schema", async () => {
    replies.push({ text: JSON.stringify({ not: "a storyboard" }) });
    const result = await generateStudioVideoWithAi(videoBrief(), "video-owner");
    expect(result).toMatchObject({ ok: true, usedAi: false, fallback: true });
    if (!result.ok) throw new Error(result.error);
    expect(result.composition.storyboard.length).toBeGreaterThanOrEqual(3);
  });

  it("keeps the explicitly labelled local storyboard engine available without credentials", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", " ");
    const result = await generateStudioVideoWithAi(videoBrief(), "video-owner");
    expect(result).toMatchObject({ ok: true, usedAi: false, fallback: true });
    expect(requests).toHaveLength(0);
    expect(insert).not.toHaveBeenCalled();
  });

  it("sends attached reference images as real multimodal content blocks, text-only callers unaffected", async () => {
    replies.push({ text: "plain reply" }, { text: "plain reply" });
    const tinyBase64 = Buffer.from("not a real image, just a transport fixture").toString("base64");
    await yandeChat({ feature: "test_images", userId: "img-owner", systemPrompt: "Test", userMessage: "Describe this reference", images: [{ data: tinyBase64, mediaType: "image/jpeg" }] });
    expect(requests[0]!.messages[0]!.content).toEqual([
      { type: "image", source: { type: "base64", media_type: "image/jpeg", data: tinyBase64 } },
      { type: "text", text: "Describe this reference" },
    ]);
    // A call with no images keeps sending the exact plain string every existing caller already sends.
    await yandeChat({ feature: "test_images", userId: "img-owner", systemPrompt: "Test", userMessage: "No images here" });
    expect(requests[1]!.messages[0]!.content).toBe("No images here");
  });

  it("rejects too many or oversized reference images before any request is sent", async () => {
    const tiny = { data: "aGk=", mediaType: "image/jpeg" as const };
    await expect(yandeChat({ feature: "test_images", userId: "img-owner", systemPrompt: "Test", userMessage: "x", images: [tiny, tiny, tiny, tiny] })).rejects.toThrow(/at most/);
    const oversized = { data: "A".repeat(2_200_000), mediaType: "image/jpeg" as const };
    await expect(yandeChat({ feature: "test_images", userId: "img-owner", systemPrompt: "Test", userMessage: "x", images: [oversized] })).rejects.toThrow(/too large/);
    expect(requests).toHaveLength(0);
  });
});
