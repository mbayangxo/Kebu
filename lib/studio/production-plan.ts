import { productionFields, type StudioComposition, type StoryboardScene } from "./composition";

export const fields = Object.keys(productionFields) as (keyof typeof productionFields)[];

export function productionSheet(comp: StudioComposition) {
  const scenes = [...comp.storyboard].sort((a,b) => a.order-b.order);
  const seconds = (ms:number) => (ms/1000).toFixed(2)+"s";
  return scenes.map((scene,i) => {
    const clips = comp.clips.filter(c => c.sceneId === scene.id).sort((a,b) => a.startMs-b.startMs);
    const times = clips.map(c => seconds(c.startMs)+" – "+seconds(c.startMs+c.durationMs));
    return [
      (i+1)+". "+scene.name+" · "+seconds(scene.durationMs),
      "Timeline · "+(times.join(", ") || "Unplaced"),
      scene.intent,
      ...fields.map(key => {
        const text = scene.production?.[key]?.trim();
        return text && productionFields[key]+" · "+text;
      }),
    ].filter(Boolean).join("\n");
  }).join("\n\n");
}

export function inheritSetup(previous: StoryboardScene, current: StoryboardScene) {
  const result = {...current.production};
  for (const key of ["camera","lighting","props","set","cast","wardrobe","beauty"] as const) {
    if (!result[key]?.trim() && previous.production?.[key]) result[key] = previous.production[key];
  }
  return result;
}

export function moveScene(comp: StudioComposition, id: string, offset: 1 | -1) {
  const scenes = [...comp.storyboard].sort((a,b) => a.order-b.order);
  const i = scenes.findIndex(s => s.id === id);
  if (i < 0 || !scenes[i+offset]) return comp;
  [scenes[i],scenes[i+offset]] = [scenes[i+offset],scenes[i]];
  return {...comp, storyboard: scenes.map((s,order) => ({...s,order}))};
}
