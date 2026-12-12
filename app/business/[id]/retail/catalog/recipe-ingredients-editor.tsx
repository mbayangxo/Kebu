"use client";
import { useState } from "react";
import { ALLERGENS, ALLERGEN_LABELS } from "@/lib/business/recipe-ingredients";

type Row = { name: string; productId: string; quantity: string; unit: string; costCents: string; allergens: string[] };
type Option = { id: string; name: string };

const field = "mt-1 block w-full rounded-md border p-2 text-sm";

function emptyRow(): Row {
  return { name: "", productId: "", quantity: "", unit: "kg", costCents: "", allergens: [] };
}

/**
 * Real-time cost roll-up + allergen list while composing a recipe version's
 * structured ingredients (Recipe Lab, Food & Manufacturing Capabilities
 * Plan Slice 2). The actual authoritative roll-up is derived server-side by
 * public.retail_recipe_catalog once published (never stored) — this is the
 * same arithmetic, computed client-side before publish so the founder sees
 * it while still editing. A hidden field carries the JSON payload the
 * enclosing form's server action passes to retail_publish_recipe's
 * p_ingredients parameter.
 */
export function RecipeIngredientsEditor({ enabled, products }: { enabled: boolean; products: Option[] }) {
  const [rows, setRows] = useState<Row[]>([]);

  if (!enabled) {
    return (
      <p className="text-sm text-[#5b5564]">
        Recipe Lab is not available for this business yet, so this recipe will be published as free-text instructions only (no itemized ingredients, cost
        or allergens). Ask an administrator to request Recipe Lab — Kebu reviews and grants it.
      </p>
    );
  }

  const valid = rows.filter((r) => r.name.trim() && r.quantity && r.unit.trim());
  const totalCents = valid.reduce((sum, r) => sum + (Number(r.quantity) || 0) * Math.round(Number(r.costCents) || 0), 0);
  const allergenSet = [...new Set(valid.flatMap((r) => r.allergens))].sort();
  // camelCase, matching lib/business/recipe-ingredients.ts's
  // recipeIngredientInputSchema — the server action parses this shape and
  // converts it to the RPC's snake_case jsonb via ingredientsToRpcPayload.
  const payload = JSON.stringify(
    valid.map((r) => ({
      ingredientName: r.name.trim(),
      ingredientProductId: r.productId || undefined,
      quantity: Number(r.quantity),
      unitOfMeasure: r.unit.trim(),
      unitCostCents: Math.round(Number(r.costCents) || 0),
      allergens: r.allergens,
    })),
  );

  return (
    <div className="space-y-3 rounded-lg border border-dashed p-3">
      <p className="text-sm font-medium">Ingredients (optional)</p>
      {rows.map((row, index) => (
        <div className="grid gap-2 sm:grid-cols-6" key={index}>
          <input
            className={`${field} sm:col-span-2`}
            placeholder="Ingredient name"
            maxLength={160}
            value={row.name}
            onChange={(e) => setRows(rows.map((r, i) => (i === index ? { ...r, name: e.target.value } : r)))}
          />
          <select
            className={field}
            value={row.productId}
            onChange={(e) => setRows(rows.map((r, i) => (i === index ? { ...r, productId: e.target.value } : r)))}
          >
            <option value="">No linked product</option>
            {products.map((p) => (
              <option value={p.id} key={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <input
            className={field}
            type="number"
            min="0.001"
            step="0.001"
            placeholder="Quantity"
            value={row.quantity}
            onChange={(e) => setRows(rows.map((r, i) => (i === index ? { ...r, quantity: e.target.value } : r)))}
          />
          <input
            className={field}
            placeholder="Unit (kg, g, L, units)"
            maxLength={20}
            value={row.unit}
            onChange={(e) => setRows(rows.map((r, i) => (i === index ? { ...r, unit: e.target.value } : r)))}
          />
          <input
            className={field}
            type="number"
            min="0"
            step="0.01"
            placeholder="Cost per unit (cents)"
            value={row.costCents}
            onChange={(e) => setRows(rows.map((r, i) => (i === index ? { ...r, costCents: e.target.value } : r)))}
          />
          <div className="flex flex-wrap gap-2 text-xs sm:col-span-6">
            {ALLERGENS.map((a) => (
              <label key={a} className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={row.allergens.includes(a)}
                  onChange={(e) =>
                    setRows(
                      rows.map((r, i) =>
                        i === index ? { ...r, allergens: e.target.checked ? [...r.allergens, a] : r.allergens.filter((x) => x !== a) } : r,
                      ),
                    )
                  }
                />
                {ALLERGEN_LABELS[a]}
              </label>
            ))}
            <button type="button" className="ml-auto text-xs underline" onClick={() => setRows(rows.filter((_, i) => i !== index))}>
              Remove ingredient
            </button>
          </div>
        </div>
      ))}
      <button type="button" className="rounded border px-3 py-2 text-sm" disabled={rows.length >= 50} onClick={() => setRows([...rows, emptyRow()])}>
        + Add ingredient
      </button>
      {valid.length > 0 && (
        <dl className="grid gap-2 rounded-lg bg-[#faf8f5] p-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs">Ingredient cost roll-up</dt>
            <dd className="font-semibold">${(totalCents / 100).toFixed(2)}</dd>
          </div>
          <div>
            <dt className="text-xs">Allergens</dt>
            <dd className="font-semibold">{allergenSet.length ? allergenSet.map((a) => ALLERGEN_LABELS[a as keyof typeof ALLERGEN_LABELS]).join(", ") : "None declared"}</dd>
          </div>
        </dl>
      )}
      <input type="hidden" name="ingredients" value={valid.length ? payload : ""} />
    </div>
  );
}
