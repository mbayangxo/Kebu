/**
 * D79: persistWebsiteDefinition's RLS-scoped pre-check cannot see another
 * customer's subdomain. The global unique index still rejects the insert
 * (Postgres 23505). That case must return the same friendly 409 as the
 * same-user pre-check, never the opaque 500 "Could not create project."
 */
import { describe, expect, it } from "vitest";
import { persistWebsiteDefinition } from "@/lib/create/persist-site";
import { themeSchema, type WebsiteDefinition } from "@/lib/create/website-schema";

const definition: WebsiteDefinition = {
  schemaVersion: "website-v1",
  title: "Collision Shop",
  theme: themeSchema.parse({}),
  pages: [
    {
      slug: "home",
      title: "Home",
      sections: [{ type: "text", props: { body: "Hello from the collision fixture." } }],
    },
  ],
};

function supabaseForInsertError(error: { code: string; message: string } | null) {
  return {
    from(table: string) {
      if (table !== "projects") {
        throw new Error(`unexpected table ${table}`);
      }
      return {
        select() {
          return {
            eq() {
              return {
                maybeSingle: async () => ({ data: null, error: null }),
              };
            },
          };
        },
        insert() {
          return {
            select() {
              return {
                single: async () =>
                  error
                    ? { data: null, error }
                    : { data: { id: "proj-1" }, error: null },
              };
            },
          };
        },
      };
    },
  };
}

const meta = {
  source: "blank" as const,
  category: "shop",
  description: "Collision fixture",
  countryCode: "SN",
  locale: "fr",
  subdomain: "shared-name",
};

describe("persistWebsiteDefinition subdomain collision (D79)", () => {
  it("maps a cross-customer unique_violation on subdomain to 409, not 500", async () => {
    const result = await persistWebsiteDefinition({
      supabase: supabaseForInsertError({
        code: "23505",
        message: 'duplicate key value violates unique constraint "projects_subdomain_uidx"',
      }) as never,
      user: { id: "user-b" },
      definition,
      meta,
    });
    expect(result).toEqual({
      ok: false,
      status: 409,
      error: "Subdomain already taken. Choose another.",
    });
  });

  it("does not treat an unrelated unique_violation as a subdomain collision", async () => {
    const result = await persistWebsiteDefinition({
      supabase: supabaseForInsertError({
        code: "23505",
        message: 'duplicate key value violates unique constraint "projects_pkey"',
      }) as never,
      user: { id: "user-b" },
      definition,
      meta,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(500);
      expect(result.error).toBe("Could not create project.");
    }
  });

  it("still returns 409 when the RLS-visible pre-check finds the same customer's subdomain", async () => {
    const supabase = {
      from() {
        return {
          select() {
            return {
              eq() {
                return {
                  maybeSingle: async () => ({ data: { id: "own-project" }, error: null }),
                };
              },
            };
          },
        };
      },
    };
    const result = await persistWebsiteDefinition({
      supabase: supabase as never,
      user: { id: "user-a" },
      definition,
      meta,
    });
    expect(result).toEqual({
      ok: false,
      status: 409,
      error: "Subdomain already taken. Choose another.",
    });
  });
});
