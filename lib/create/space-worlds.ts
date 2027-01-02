/**
 * Connected saved spaces on one immersive-space document (ledger D34).
 * A visitor can enter another world saved on the same space, and return
 * through the reserved id `home`. Worlds do not nest further worlds.
 */
import type { ImmersiveSpace } from "@/lib/create/immersive-space";

export const HOME_WORLD_ID = "home";
export const MAX_CONNECTED_WORLDS = 6;

export type ConnectedWorldTarget = { id: string; name: string };

/** The space a visitor is standing in. Home keeps the root document's worlds map. */
export function resolveConnectedWorld(root: ImmersiveSpace, worldId: string | null): ImmersiveSpace {
  if (!worldId || worldId === HOME_WORLD_ID) return root;
  return root.worlds?.[worldId] ?? root;
}

/** Resolve a portal target saved on this document. Unknown ids stay unresolved. */
export function enterConnectedWorld(
  root: ImmersiveSpace,
  spaceId: string,
  stopId?: string,
): { worldId: string | null; stop: number } | null {
  if (spaceId === HOME_WORLD_ID) {
    const stop = stopId ? root.stops.findIndex((s) => s.id === stopId) : 0;
    return { worldId: null, stop: stop >= 0 ? stop : 0 };
  }
  const world = root.worlds?.[spaceId];
  if (!world) return null;
  const stop = stopId ? world.stops.findIndex((s) => s.id === stopId) : 0;
  return { worldId: spaceId, stop: stop >= 0 ? stop : 0 };
}

/** Portal targets the current space can actually open, plus every saved world as a named destination. */
export function connectedDestinations(root: ImmersiveSpace, activeWorldId: string | null): ConnectedWorldTarget[] {
  const active = resolveConnectedWorld(root, activeWorldId);
  const seen = new Set<string>();
  const out: ConnectedWorldTarget[] = [];
  const add = (id: string, name: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ id, name });
  };
  for (const rule of active.interactions ?? []) {
    for (const action of rule.actions) {
      if (action.type !== "enter-portal") continue;
      if (action.spaceId === HOME_WORLD_ID) add(HOME_WORLD_ID, root.name);
      else if (root.worlds?.[action.spaceId]) add(action.spaceId, root.worlds[action.spaceId]!.name);
    }
  }
  if (!activeWorldId) {
    for (const [id, world] of Object.entries(root.worlds ?? {})) add(id, world.name);
  } else {
    add(HOME_WORLD_ID, root.name);
  }
  return out;
}
