import { z } from "zod";

/**
 * Script Intelligence (roadmap §1): Yandé analyzes a script into character,
 * scene, location, shot-list, lighting, wardrobe, props and VFX breakdowns —
 * a proposal a human reviews and accepts, same reviewable-proposal
 * discipline as every other Yandé-assisted edit in this codebase (never
 * auto-applied to the real production hierarchy).
 */

export const scriptBreakdownProposalSchema = z.object({
  characters: z.array(z.object({ name: z.string().trim().min(1).max(160), description: z.string().trim().max(1000) })).max(60),
  scenes: z.array(z.object({ heading: z.string().trim().min(1).max(200), summary: z.string().trim().max(1000), locationName: z.string().trim().max(160) })).max(200),
  locations: z.array(z.object({ name: z.string().trim().min(1).max(160), description: z.string().trim().max(1000) })).max(80),
  shotList: z.array(z.object({ sceneHeading: z.string().trim().min(1).max(200), description: z.string().trim().max(500), shotType: z.string().trim().max(80) })).max(400),
  lightingRequirements: z.array(z.object({ sceneHeading: z.string().trim().min(1).max(200), note: z.string().trim().max(500) })).max(200),
  wardrobeSchedule: z.array(z.object({ characterName: z.string().trim().min(1).max(160), sceneHeading: z.string().trim().min(1).max(200), note: z.string().trim().max(500) })).max(200),
  props: z.array(z.object({ name: z.string().trim().min(1).max(160), sceneHeading: z.string().trim().max(200) })).max(200),
  vfxRequirements: z.array(z.object({ sceneHeading: z.string().trim().min(1).max(200), note: z.string().trim().max(500) })).max(200),
});
export type ScriptBreakdownProposal = z.infer<typeof scriptBreakdownProposalSchema>;

export function buildScriptIntelligenceSystemPrompt(): string {
  return [
    "You are Script Intelligence for a professional film production. A full script follows in DATA.",
    "Break it down into: characters (every named speaking or significant role), scenes (slugline/heading + a one-line summary + the location it happens in), locations (every distinct real place the scenes occur), a shot list (one practical shot suggestion per notable beat), lighting requirements per scene, a wardrobe schedule (which character needs which look in which scene), props needed per scene, and VFX requirements per scene.",
    "Ground every item ONLY in what the script actually says. Never invent a character, scene, location, or requirement that is not genuinely implied by the text — if the script doesn't specify something (e.g. a lighting direction), leave that array entry out rather than guessing a plausible-sounding default.",
    "This is a proposal a human department head will review and accept or reject piece by piece — do not soften this into prose, return the structured breakdown only.",
  ].join("\n");
}

/**
 * What accepting a proposal's characters/locations into the real hierarchy would create — pure,
 * so a UI can preview it before the real accept action runs, and so the accept route's own logic
 * is exercised by a plain unit test without a database. Scenes/shots/shot-list/lighting/wardrobe/
 * props/VFX remain proposal-only text for a human to action manually for now — only characters and
 * locations have a direct, unambiguous real-table target to create.
 */
export function planAcceptedEntities(proposal: ScriptBreakdownProposal): {
  characters: { name: string; profile: { appearance: string } }[];
  locations: { name: string; profile: { description: string } }[];
} {
  return {
    characters: proposal.characters.map((c) => ({ name: c.name, profile: { appearance: c.description } })),
    locations: proposal.locations.map((l) => ({ name: l.name, profile: { description: l.description } })),
  };
}
