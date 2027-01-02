/**
 * Characters and spoken lines for a KEBU immersive space (ledger D34).
 * Plain data plus pure functions: the visitor overlay, the list fallback,
 * Builder authoring and tests all advance the same dialogue state.
 */

export type DialogueLine = { id: string; text: string };

export type SpaceCharacter = {
  id: string;
  name: string;
  position: [number, number, number];
  rotationY: number;
  color: string;
  lines: DialogueLine[];
};

export type DialogueState = { characterId: string; lineIndex: number };

export function startDialogue(characterId: string): DialogueState {
  return { characterId, lineIndex: 0 };
}

/** Next line, or null when the conversation is finished. */
export function advanceDialogue(state: DialogueState, lineCount: number): DialogueState | null {
  if (lineCount < 1) return null;
  if (state.lineIndex + 1 >= lineCount) return null;
  return { characterId: state.characterId, lineIndex: state.lineIndex + 1 };
}

export function currentDialogueLine(character: SpaceCharacter | undefined, state: DialogueState | null): DialogueLine | null {
  if (!character || !state || state.characterId !== character.id) return null;
  return character.lines[state.lineIndex] ?? null;
}
