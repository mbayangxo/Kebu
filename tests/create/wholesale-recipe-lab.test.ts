import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";
import { calculateRecipe, scaleRecipeLines, type RecipeFormula, type RecipeIngredient } from "@/lib/business/recipe-lab";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const migration = (name: string) => readFileSync(resolve("supabase/migrations", name), "utf8");
const pgRoot = process.env.KEBU_LOCAL_PGLITE_ROOT;

it("costs a 10 kg formulation at 95% yield and recalculates after a supplier price changes", () => {
  const ingredients: RecipeIngredient[] = [200, 600, 300, 800, 10000, 100].map((cost, i) => ({
    id: id(i), name: `Ingredient ${i}`, currency: "USD", cost_minor_per_kg: cost,
  }));
  const formula: RecipeFormula = {
    name: "Vanilla trial", currency: "USD", yieldBasisPoints: 9500, servingGrams: 85, packageMinor: 15, priceMinor: 300,
    lines: [4900, 3000, 1500, 550, 40, 10].map((grams, i) => ({ grams, ingredientId: id(i) })),
  };
  const first = calculateRecipe(formula, ingredients);
  expect(first).toMatchObject({ batchGrams: 10000, usableGrams: 9500, servings: 111, batchMinor: 4071 });
  expect(first?.portionMinor).toBeCloseTo(4071 / 111 + 15);
  ingredients[0]!.cost_minor_per_kg += 100;
  expect(calculateRecipe(formula, ingredients)?.batchMinor).toBe(4561);
  expect(calculateRecipe({ ...formula, currency: "XOF" }, ingredients)).toBeNull();
  const scaled = scaleRecipeLines(formula.lines, 15_000);
  expect(scaled?.map(line => line.grams)).toEqual([7350,4500,2250,825,60,15]);
  expect(calculateRecipe({ ...formula, lines: scaled! }, ingredients)?.servings).toBe(167);
  const uneven = scaleRecipeLines([{ ingredientId: id(0), grams: 100 }, { ingredientId: id(1), grams: 100 }, { ingredientId: id(2), grams: 100 }], 1000);
  expect(uneven?.map(line => line.grams)).toEqual([334,333,333]);
});

it.skipIf(!pgRoot)("isolates wholesale pricing and formulas using real PostgreSQL policies", async () => {
  const { PGlite } = await import(pathToFileURL(resolve(pgRoot!, "dist/index.js")).href);
  const db = new PGlite();
  const owner = id(101), buyer = id(102), staff = id(103), other = id(104), project = id(201), business = id(301), otherBusiness = id(302);
  const hash = "a".repeat(64);
  async function as(user: string) {
    await db.exec("reset role; set role authenticated;");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
  }
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create table auth.users (id uuid primary key,email text,email_confirmed_at timestamptz);
      grant usage on schema auth to authenticated;
      create table public.projects(id uuid primary key,owner_id uuid,subdomain text,status text,site_password_enabled boolean,site_password_hash text);
      create table public.deployments(project_id uuid,subdomain text,status text);
      create table public.businesses(id uuid primary key);
      create table public.business_members(business_id uuid,user_id uuid,status text,role text);
      grant select on projects,business_members to authenticated;
      insert into auth.users values ('${owner}','owner@example.test',now()),('${buyer}','buyer@example.test',now()),('${staff}','staff@example.test',now()),('${other}','other@example.test',now());
      insert into projects values ('${project}','${owner}','pilot','published',false,null);
      insert into businesses values ('${business}'),('${otherBusiness}');
      insert into business_members values ('${business}','${owner}','active','founder'),('${business}','${staff}','active','staff'),('${otherBusiness}','${other}','active','founder');
    `);
    for (const file of ["20261125070000_builder_site_visibility.sql", "20261125080000_shop_wholesale_access.sql", "20261125080001_business_recipe_lab.sql"]) await db.exec(migration(file));
    await as(owner);
    await db.query("insert into shop_wholesale_catalogs(project_id,price_list) values ($1,'Private catalog')", [project]);
    await db.query("insert into shop_wholesale_invites(code_hash,project_id,email) values ($1,$2,'buyer@example.test')", [hash, project]);
    await db.query("insert into business_recipe_formulas(business_id,name,configuration) values ($1,'Private formula','{}')", [business]);
    const read = () => db.query("select shop_wholesale_read($1) as result", [project]);
    const redeem = () => db.query("select shop_wholesale_redeem($1,$2) as result", [project, hash]);
    await as(other);
    expect((await redeem()).rows).toEqual([{ result: false }]);
    expect((await db.query("select name from business_recipe_formulas")).rows).toEqual([]);
    await as(staff);
    expect((await db.query("select name from business_recipe_formulas")).rows).toEqual([]);
    await as(buyer);
    expect((await read()).rows).toEqual([{ result: null }]);
    expect((await redeem()).rows).toEqual([{ result: true }]);
    expect((await read()).rows).toEqual([{ result: "Private catalog" }]);
    expect((await db.query("select price_list from shop_wholesale_catalogs")).rows).toEqual([]);
    expect((await redeem()).rows).toEqual([{ result: false }]);
    await db.exec("reset role");
    await db.query("update projects set site_visibility='paused' where id=$1", [project]);
    await as(buyer);
    expect((await read()).rows).toEqual([{ result: null }]);
    await db.exec("reset role");
    await db.query("update projects set site_visibility='public' where id=$1", [project]);
    await as(owner);
    await db.query("delete from shop_wholesale_members where project_id=$1 and user_id=$2", [project,buyer]);
    await as(buyer);
    expect((await read()).rows).toEqual([{ result: null }]);
    expect((await redeem()).rows).toEqual([{ result: false }]);
    await as(owner);
    expect((await db.query("select name from business_recipe_formulas")).rows).toEqual([{ name: "Private formula" }]);
  } finally { await db.close(); }
});
