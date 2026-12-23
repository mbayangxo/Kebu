import { notFound } from "next/navigation";
import { SceneStudio } from "@/app/components/create/scene-studio";

/**
 * Dev-only fixture: a direct-mode Scene Studio shot with trigger conditions —
 * "Secret" is locked until "Intro" is opened; "Branch" jumps to a different
 * place depending on whether "Intro" is open (a real if/else); "Jump" exercises
 * the second action a trigger can take alongside its scene jump — `open`,
 * a real navigation once activated. Each control keeps to its own clear
 * region of the stage across its whole 0-100% range, so the four never
 * visually overlap each other in a real browser.
 */
export default function SceneConditionFixturePage() {
  if (process.env.NODE_ENV === "production") notFound();
  const frames = (x0: number, x1: number, y0: number, y1: number) => [
    { at: 0, x: x0, y: y0, rotation: 0, scale: 1, opacity: 100, ease: "linear" as const },
    { at: 100, x: x1, y: y1, rotation: 0, scale: 1, opacity: 100, ease: "linear" as const },
  ];
  return (
    <main data-fixture="scene-condition">
      <SceneStudio
        mode="direct"
        heading="Condition fixture"
        siteBase="/create/demo/scene-condition-fixture"
        items={[{
          src: "/templates/maylecor/city-skyline.png",
          alt: "City",
          tracks: [
            { id: "intro", kind: "text", label: "Intro", url: "", frames: frames(10, 30, 10, 20), trigger: { on: "click", goto: 30 } },
            { id: "gated", kind: "text", label: "Secret", url: "", frames: frames(70, 90, 10, 20), trigger: { on: "click", goto: 50, requires: { track: "intro", state: "active" } } },
            { id: "branch", kind: "text", label: "Branch", url: "", frames: frames(40, 60, 40, 50), trigger: { on: "click", goto: 90, requires: { track: "intro", state: "active", otherwise: 10 } } },
            // y 28-38 keeps clear of the fixed bottom info panel (<h2>City</h2> etc.),
            // which intercepts pointer events lower on the stage.
            { id: "jumper", kind: "text", label: "Jump", url: "", frames: frames(75, 85, 28, 38), trigger: { on: "click", goto: 50, open: "#opened" } },
          ],
        }]}
      />
    </main>
  );
}
