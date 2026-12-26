"use client";
import { productionFields, updateStoryboardScene, type StudioComposition, type StoryboardScene } from "@/lib/studio/composition";
import { fields, inheritSetup, moveScene, productionSheet } from "@/lib/studio/production-plan";

export function downloadProductionPlan(comp: StudioComposition) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([productionSheet(comp)],{type:"text/plain;charset=utf-8"}));
  link.download = "studio-shot-list.txt";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href),1000);
}

export function ScenePlan({scene, comp, apply}: {
  scene: StoryboardScene;
  comp: StudioComposition;
  apply: (c:StudioComposition) => void;
}) {
  const ordered = [...comp.storyboard].sort((a,b) => a.order-b.order);
  const i = ordered.findIndex(s => s.id === scene.id);
  const previous = ordered[i-1];
  const update = (production: StoryboardScene["production"]) =>
    apply(updateStoryboardScene(comp,scene.id,{production}));
  return <details className="text-xs">
    <summary className="cursor-pointer py-2 text-orange-300">Shot plan · {scene.name}</summary>
    <div className="flex justify-between [&>button]:p-2 [&>button:disabled]:opacity-30">
      <button type="button" disabled={!previous} onClick={() => apply(moveScene(comp,scene.id,-1))}>Earlier</button>
      <button type="button" disabled={!ordered[i+1]} onClick={() => apply(moveScene(comp,scene.id,1))}>Later</button>
    </div>
    <p>Reordering the plan leaves placed footage in place.</p>
    {previous && <button type="button" className="my-2 rounded bg-white/10 p-2" onClick={() => update(inheritSetup(previous,scene))}>
      Fill blank setup fields from previous scene
    </button>}
    {fields.map(key => <label className="mt-2 block text-white/80" key={key}>
      {productionFields[key]}
      <textarea rows={2} maxLength={500} className="mt-1 w-full rounded bg-black/40 p-2 text-white"
        value={scene.production?.[key] ?? ""}
        onChange={e => update({...scene.production,[key]:e.currentTarget.value})} />
    </label>)}
  </details>;
}
