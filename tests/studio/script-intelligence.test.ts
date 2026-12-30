import { describe, expect, it } from "vitest";
import { planAcceptedEntities, scriptBreakdownProposalSchema, buildScriptIntelligenceSystemPrompt } from "@/lib/studio/script-intelligence";

describe("Script Intelligence — proposal shape and the accept plan", () => {
  it("the system prompt tells Yandé to ground every item in the real script and never invent one", () => {
    const prompt = buildScriptIntelligenceSystemPrompt();
    expect(prompt).toMatch(/ONLY in what the script actually says/);
    expect(prompt).toMatch(/[Nn]ever invent/);
    expect(prompt).toMatch(/human department head will review/);
  });

  it("a real proposal validates and planAcceptedEntities derives real character/location drafts from it", () => {
    const proposal = scriptBreakdownProposalSchema.parse({
      characters: [{ name: "Amara", description: "A dockworker turned captain, guarded but fair." }],
      scenes: [{ heading: "EXT. HARBOUR - DUSK", summary: "Amara watches the last ship leave.", locationName: "The harbour" }],
      locations: [{ name: "The harbour", description: "A working harbour, cranes silhouetted at dusk." }],
      shotList: [{ sceneHeading: "EXT. HARBOUR - DUSK", description: "Wide shot, Amara small against the cranes.", shotType: "wide" }],
      lightingRequirements: [{ sceneHeading: "EXT. HARBOUR - DUSK", note: "Golden hour, practical dock lights coming on." }],
      wardrobeSchedule: [{ characterName: "Amara", sceneHeading: "EXT. HARBOUR - DUSK", note: "Worn captain's coat, salt-stained." }],
      props: [{ name: "Captain's logbook", sceneHeading: "EXT. HARBOUR - DUSK" }],
      vfxRequirements: [],
    });
    const plan = planAcceptedEntities(proposal);
    expect(plan.characters).toEqual([{ name: "Amara", profile: { appearance: "A dockworker turned captain, guarded but fair." } }]);
    expect(plan.locations).toEqual([{ name: "The harbour", profile: { description: "A working harbour, cranes silhouetted at dusk." } }]);
  });

  it("an empty proposal (nothing found in a trivial script) plans no entities — never fabricates a character", () => {
    const proposal = scriptBreakdownProposalSchema.parse({ characters: [], scenes: [], locations: [], shotList: [], lightingRequirements: [], wardrobeSchedule: [], props: [], vfxRequirements: [] });
    expect(planAcceptedEntities(proposal)).toEqual({ characters: [], locations: [] });
  });
});
