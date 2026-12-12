import { z } from "zod";

/**
 * Structured-ingredients half of Recipe Lab (Food & Manufacturing
 * Capabilities Plan, Slice 2). Extends the existing retail_recipe_versions
 * system (supabase/migrations/20261126000300_yanmay_recipe_versions.sql)
 * with a `recipe_ingredients` table — see
 * supabase/migrations/20261204020000_recipe_lab_and_product_gate.sql for
 * the real gate and the "this is NOT the same feature as
 * app/business/[id]/recipe-lab" scope note.
 */
export function canManageRecipeLab(role: string | null | undefined) {
  return role === "founder" || role === "administrator";
}

export const ALLERGENS = [
  "milk",
  "eggs",
  "fish",
  "shellfish",
  "tree_nuts",
  "peanuts",
  "wheat",
  "gluten",
  "soybeans",
  "sesame",
  "mustard",
  "celery",
  "lupin",
  "sulphites",
] as const;
export type Allergen = (typeof ALLERGENS)[number];

export const ALLERGEN_LABELS: Record<Allergen, string> = {
  milk: "Milk",
  eggs: "Eggs",
  fish: "Fish",
  shellfish: "Shellfish",
  tree_nuts: "Tree nuts",
  peanuts: "Peanuts",
  wheat: "Wheat",
  gluten: "Gluten",
  soybeans: "Soybeans",
  sesame: "Sesame",
  mustard: "Mustard",
  celery: "Celery",
  lupin: "Lupin",
  sulphites: "Sulphites",
};

export const recipeIngredientInputSchema = z.object({
  ingredientName: z.string().trim().min(1).max(160),
  ingredientProductId: z.uuid().optional(),
  quantity: z.number().positive().max(1_000_000),
  unitOfMeasure: z.string().trim().min(1).max(20),
  unitCostCents: z.number().int().min(0).max(100_000_000),
  allergens: z.array(z.enum(ALLERGENS)).max(ALLERGENS.length),
});
export type RecipeIngredientInput = z.infer<typeof recipeIngredientInputSchema>;

export const publishRecipeSchema = z.object({
  productId: z.uuid(),
  instructions: z.string().trim().min(1).max(12000),
  ingredients: z.array(recipeIngredientInputSchema).max(50).optional(),
});
export type PublishRecipeInput = z.infer<typeof publishRecipeSchema>;

export type RecipeCatalogRow = {
  product_id: string;
  name: string;
  version: number | null;
  instructions: string | null;
  recipe_id: string | null;
  total_cost_cents: number;
  allergens: Allergen[];
};

export type RecipeIngredientDetailRow = {
  id: string;
  ingredient_name: string;
  ingredient_product_id: string | null;
  product_name: string | null;
  quantity: number;
  unit_of_measure: string;
  unit_cost_cents: number;
  allergens: Allergen[];
  sort_order: number;
};

/** Converts the UI's camelCase ingredient rows into the jsonb shape retail_publish_recipe's p_ingredients expects. */
export function ingredientsToRpcPayload(ingredients: RecipeIngredientInput[]) {
  return ingredients.map((i) => ({
    ingredient_name: i.ingredientName,
    ingredient_product_id: i.ingredientProductId ?? null,
    quantity: i.quantity,
    unit_of_measure: i.unitOfMeasure,
    unit_cost_cents: i.unitCostCents,
    allergens: i.allergens,
  }));
}
