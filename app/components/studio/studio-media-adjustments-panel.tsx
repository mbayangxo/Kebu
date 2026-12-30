"use client";

import { photoLooks } from "@/lib/studio/media-adjustments";
import type { CanvasLayer } from "@/lib/studio/canvas-document";

const CONTROLS = [
  { key: "brightness", label: "Brightness", min: 0, max: 200, divisor: 100, neutral: 1 },
  { key: "contrast", label: "Contrast", min: 0, max: 200, divisor: 100, neutral: 1 },
  { key: "saturation", label: "Saturation", min: 0, max: 300, divisor: 100, neutral: 1 },
  { key: "grayscale", label: "Grayscale", min: 0, max: 100, divisor: 100, neutral: 0 },
  { key: "blur", label: "Blur", min: 0, max: 40, divisor: 1, neutral: 0 },
] as const;

type AdjustmentKey = (typeof CONTROLS)[number]["key"];

export function StudioMediaAdjustmentsPanel({
  layer,
  onChange,
}: {
  layer: CanvasLayer;
  onChange: (patch: Partial<CanvasLayer>) => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between pt-1"><p className="text-[10px] font-bold text-black/55">Adjust</p><button type="button" className="rounded-md px-1.5 py-1 text-[9px] text-black/40 hover:bg-black/[.04] hover:text-black" onClick={()=>onChange({brightness:1,contrast:1,saturation:1,grayscale:0,blur:0})}>Reset</button></div>
      {CONTROLS.map((control) => {
        const raw = layer[control.key] as number | undefined;
        const value = raw ?? control.neutral;
        const sliderValue = control.key === "blur" ? value : Math.round(value * control.divisor);
        return (
          <label key={control.key} className="block font-semibold">
            <span className="flex items-center justify-between gap-2">
              <span>{control.label}</span>
              {/* aria-hidden: the slider's own value is already announced via its
                  native value/aria-valuenow, read separately from its name. Without
                  this, the wrapping <label>'s computed accessible name includes this
                  text too, so it would read as the unstable "Brightness 100%" instead
                  of the stable "Brightness" a screen reader user can actually rely on
                  (confirmed by a real rendered-DOM test, not assumed from the markup). */}
              <span aria-hidden="true" className="text-[10px] font-normal opacity-45">
                {control.key === "blur" ? Math.round(value) + "px" : Math.round(value * 100) + "%"}
              </span>
            </span>
            <input
              type="range"
              // Explicit, stable accessible name decoupled from the visible value
              // readout beside it -- assistive tech already announces the slider's
              // own value separately (native value/aria-valuenow), so the name
              // itself should stay just "Brightness", not "Brightness 100%".
              aria-label={control.label}
              min={control.min}
              max={control.max}
              step={1}
              value={sliderValue}
              onChange={(event) =>
                onChange({
                  [control.key]: control.key === "blur"
                    ? Number(event.target.value)
                    : Number(event.target.value) / control.divisor,
                } as Partial<Record<AdjustmentKey, number>>)
              }
              className="mt-1 w-full"
            />
          </label>
        );
      })}

      {layer.type === "image" && <div className="flex flex-wrap gap-1">
        {Object.entries(photoLooks).map(([name,adjustments]) =>
          <button type="button" key={name} disabled={layer.locked} onClick={() => onChange(adjustments)}
            className="rounded border border-current/20 p-2 text-xs" aria-label={"Apply "+name+" photo settings"}>{name}</button>)}
      </div>}
    </div>
  );
}
