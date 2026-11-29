import { describe, expect, it } from "vitest";
import { collectionPatchSchema, collectionSchema, moveCollectionProduct } from "@/lib/shop/product-collections";

describe("shop collection input", () => {
  it("preserves omitted fields on a partial update", () => {
    expect(collectionPatchSchema.parse({ name: "Fruit" })).toEqual({ name: "Fruit" });
    expect(collectionPatchSchema.parse({ isActive: false, productIds: [] })).toEqual({
      isActive: false,
      productIds: [],
    });
  });

  it("sets content and visibility defaults when creating a collection", () => {
    expect(collectionSchema.parse({ name: " Fruit " })).toEqual({
      name: "Fruit",
      description: "",
      imageUrl: "",
      isActive: true,
    });
  });
  it("accepts a bounded integer aisle priority and preserves zero", () => {
    expect(collectionPatchSchema.parse({ sortOrder: 0 })).toEqual({ sortOrder: 0 });
    expect(collectionPatchSchema.safeParse({ sortOrder: -1 }).success).toBe(false);
    expect(collectionPatchSchema.safeParse({ sortOrder: 1000 }).success).toBe(false);
    expect(collectionPatchSchema.safeParse({ sortOrder: 1.2 }).success).toBe(false);
  });

  it("moves selected products without mutating the previous selection", () => {
    const products = ["apple", "pear", "orange"];
    expect(moveCollectionProduct(products, "pear", -1)).toEqual(["pear", "apple", "orange"]);
    expect(moveCollectionProduct(products, "pear", 1)).toEqual(["apple", "orange", "pear"]);
    expect(moveCollectionProduct(products, "apple", -1)).toBe(products);
    expect(moveCollectionProduct(products, "missing", 1)).toBe(products);
    expect(products).toEqual(["apple", "pear", "orange"]);
  });
});
