import { describe, expect, it } from "vitest";
import {
  DEFAULT_KEBU_SETUP,
  KEBU_INTENTS,
  KEBU_TOOLS,
  kebuSetupSchema,
  parseKebuSetup,
  recommendedToolsForIntents,
  toolById,
} from "@/lib/account/kebu-setup";

describe("Kebu ecosystem setup", () => {
  it("falls back safely when persisted setup is malformed", () => {
    expect(parseKebuSetup({ nope: true })).toEqual(DEFAULT_KEBU_SETUP);
  });

  it("recommends a connected work suite for organizing", () => {
    const tools = recommendedToolsForIntents(["organize"]);
    expect(tools).toEqual(expect.arrayContaining(["spaces", "library", "docs", "tasks", "calendar", "chat"]));
  });

  it("keeps every registered tool addressable by setup", () => {
    const ids = new Set(KEBU_TOOLS.map((tool) => tool.id));
    expect(ids.has("chat")).toBe(true);
    expect(ids.has("people")).toBe(true);
    expect(ids.has("calendar")).toBe(true);
    expect(ids.has("sites")).toBe(true);
  });

  it("routes a first-login 'find work or hire' answer to the real Liguey job marketplace", () => {
    const intent = KEBU_INTENTS.find((item) => item.id === "find_work");
    expect(intent, "the first-login intent picker must offer job seeking/hiring").toBeTruthy();

    const tools = recommendedToolsForIntents(["find_work"]);
    expect(tools).toEqual(expect.arrayContaining(["liguey"]));

    const liguey = toolById("liguey");
    expect(liguey?.href).toBe("/liguey");

    // The real destination, not a placeholder: the setup schema must accept
    // it, and it must round-trip through persistence unchanged.
    const parsed = kebuSetupSchema.safeParse({
      intents: ["find_work"],
      tools: ["liguey"],
      persona: "personal",
      workspaceName: "",
      onboardingComplete: true,
      version: "v2",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.tools).toContain("liguey");
      expect(parsed.data.onboardingComplete).toBe(true);
    }
  });
});
