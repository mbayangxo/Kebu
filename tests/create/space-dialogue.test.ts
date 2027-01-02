import { describe, expect, it } from "vitest";
import { parseImmersiveSpace, restaurantRoom } from "@/lib/create/immersive-space";
import { advanceDialogue, currentDialogueLine, startDialogue } from "@/lib/create/space-dialogue";

function withAmina() {
  return {
    ...restaurantRoom(),
    characters: [
      {
        id: "amina",
        name: "Amina",
        position: [0, 0, 2.4] as [number, number, number],
        rotationY: 180,
        color: "#c4a574",
        lines: [
          { id: "line-1", text: "Welcome in." },
          { id: "line-2", text: "A table by the window is free." },
        ],
      },
    ],
  };
}

describe("space characters and dialogue", () => {
  it("the empty dialogue QA room parses after its table hotspots are removed", () => {
    const parsed = parseImmersiveSpace({
      ...restaurantRoom(),
      layout: { kind: "room", tableRows: 0, tableCols: 0, chairsPerTable: 0, pendants: false, windowsOnBackWall: 0, counter: false },
      objects: [],
      stops: [{ id: "room", title: "Room", heading: "Welcome", body: "Click Amina to talk.", camera: { position: [0, 1.55, 4.4], target: [0, 1.15, 2.4], fov: 50 } }],
      characters: withAmina().characters,
    });
    expect(parsed.ok, parsed.ok ? "" : parsed.error).toBe(true);
  });

  it("older spaces without characters still parse", () => {
    const parsed = parseImmersiveSpace(restaurantRoom());
    expect(parsed.ok, parsed.ok ? "" : parsed.error).toBe(true);
    if (parsed.ok) expect(parsed.space.characters ?? []).toEqual([]);
  });

  it("accepts a named person with spoken lines and round-trips JSON", () => {
    const first = parseImmersiveSpace(withAmina());
    expect(first.ok, first.ok ? "" : first.error).toBe(true);
    const again = parseImmersiveSpace(JSON.parse(JSON.stringify(first.ok ? first.space : null)));
    expect(again).toEqual(first);
    if (first.ok) {
      expect(first.space.characters?.[0]?.name).toBe("Amina");
      expect(first.space.characters?.[0]?.lines).toHaveLength(2);
    }
  });

  it("rejects a character id that collides with a generated object", () => {
    const space = withAmina();
    space.characters[0]!.id = "table-1-1";
    const parsed = parseImmersiveSpace(space);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error).toMatch(/already used by an object/);
  });

  it("rejects unbounded dialogue and CSS-like colour strings", () => {
    const tooLong = withAmina();
    tooLong.characters[0]!.lines[0]!.text = "x".repeat(281);
    expect(parseImmersiveSpace(tooLong).ok).toBe(false);
    const badColor = withAmina();
    badColor.characters[0]!.color = "red; background:url(javascript:alert(1))";
    expect(parseImmersiveSpace(badColor).ok).toBe(false);
  });

  it("advances dialogue one line at a time and then ends", () => {
    const character = withAmina().characters[0]!;
    const start = startDialogue("amina");
    expect(currentDialogueLine(character, start)?.text).toBe("Welcome in.");
    const next = advanceDialogue(start, character.lines.length);
    expect(currentDialogueLine(character, next)?.text).toBe("A table by the window is free.");
    expect(advanceDialogue(next!, character.lines.length)).toBeNull();
  });
});
