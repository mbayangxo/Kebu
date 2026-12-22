import { readFileSync } from "node:fs";
import { setupPosDatabase, business, founder, employeeNoAccess, employeeWithAccess, project } from "../pos/pos-database-fixture";

const sql = (path: string) => readFileSync(path, "utf8");

export { business, founder, employeeNoAccess, employeeWithAccess, project };

// A second, unrelated business + staff member — used only to prove tenant
// isolation (a device/credential enrolled for one business can never reach
// another business's checkouts or settlements).
export const otherBusiness = "00000000-0000-4000-9100-000000000001";
export const otherFounder = "00000000-0000-4000-9100-000000000002";

/**
 * Builds on the real Kebu POS fixture (businesses/business_members/auth
 * already set up there) and layers the actual YANMAY retail/kitchen
 * migrations verbatim, in their real order, plus this change's new cash-
 * settlement migration.
 */
export async function setupRetailDatabase(db: { exec: (sql: string) => Promise<unknown> }) {
  await setupPosDatabase(db);
  await db.exec(`
    insert into public.businesses(id) values ('${otherBusiness}');
    insert into auth.users(id, email) values ('${otherFounder}', 'other-founder@example.test');
    insert into public.business_members(business_id, user_id, role) values ('${otherBusiness}', '${otherFounder}', 'founder');
  `);
  await db.exec(sql("supabase/migrations/20261125000100_yanmay_retail_locations.sql"));
  await db.exec(sql("supabase/migrations/20261126000100_yanmay_retail_staff.sql"));
  await db.exec(sql("supabase/migrations/20261126000200_yanmay_retail_devices.sql"));
  await db.exec(sql("supabase/migrations/20261126000300_yanmay_recipe_versions.sql"));
  await db.exec(sql("supabase/migrations/20261126000400_yanmay_recipe_catalog_reads.sql"));
  await db.exec(sql("supabase/migrations/20261126000500_yanmay_retail_checkout.sql"));
  await db.exec(sql("supabase/migrations/20261126000600_yanmay_kitchen_queue.sql"));
  await db.exec(sql("supabase/migrations/20261202020000_yanmay_retail_cash_settlement.sql"));
}
