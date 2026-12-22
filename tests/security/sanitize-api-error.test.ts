import { describe, expect, it } from "vitest";
import { sanitizeApiError } from "@/lib/sanitize-error";

describe("sanitizeApiError", () => {
  it("falls back for null/undefined/empty input", () => {
    expect(sanitizeApiError(undefined)).toBe("Something went wrong.");
    expect(sanitizeApiError(null)).toBe("Something went wrong.");
    expect(sanitizeApiError("")).toBe("Something went wrong.");
  });

  it("honors a custom fallback", () => {
    expect(sanitizeApiError(undefined, "Could not load businesses.")).toBe("Could not load businesses.");
    expect(sanitizeApiError("", "Could not load businesses.")).toBe("Could not load businesses.");
  });

  it("passes safe, user-meaningful messages through unchanged", () => {
    expect(sanitizeApiError("Not an active member of the buyer business.")).toBe(
      "Not an active member of the buyer business.",
    );
    expect(sanitizeApiError("That UPC or SKU is already used on another product in this shop.")).toBe(
      "That UPC or SKU is already used on another product in this shop.",
    );
  });

  it("strips 'Apply migration ...' developer hints", () => {
    expect(sanitizeApiError("Apply migration 025 to the database.")).toBe("Something went wrong.");
    expect(sanitizeApiError("apply migration 066 before retrying.")).toBe("Something went wrong.");
  });

  it("strips 'Re-run APPLY_MIGRATIONS ...' developer hints", () => {
    expect(sanitizeApiError("Re-run APPLY_MIGRATIONS now in the SQL editor.")).toBe(
      "Something went wrong.",
    );
  });

  it("strips sentences mentioning supabase", () => {
    expect(sanitizeApiError("Could not reach supabase right now.")).toBe("Could not reach");
  });

  it("keeps the part of a message before a stripped developer hint", () => {
    const cleaned = sanitizeApiError("relation \"opportunities\" does not exist. Apply migration 001 first.");
    expect(cleaned).not.toContain("Apply migration");
    expect(cleaned).toContain("does not exist");
  });

  it("truncates a stack trace to its first line", () => {
    const withStack = "TypeError: Cannot read properties of undefined (reading 'foo')\n    at Object.<anonymous> (/home/user/app/lib/thing.ts:42:11)\n    at Module._compile (node:internal/modules/cjs/loader:1105:14)";
    expect(sanitizeApiError(withStack)).toBe("TypeError: Cannot read properties of undefined (reading 'foo')");
  });

  it("falls back for a raw filesystem path (unix)", () => {
    expect(sanitizeApiError("ENOENT: no such file or directory, open '/tmp/kebu-studio-render-abc123/out.mp4'")).toBe(
      "Something went wrong.",
    );
  });

  it("falls back for a raw filesystem path (windows)", () => {
    expect(sanitizeApiError("EBUSY: resource busy or locked, open 'C:\\Users\\svc\\AppData\\out.mp4'")).toBe(
      "Something went wrong.",
    );
  });

  it("falls back for node_modules-rooted detail", () => {
    expect(sanitizeApiError("Cannot find module 'sharp' imported from node_modules/@img/sharp-linux-x64")).toBe(
      "Something went wrong.",
    );
  });

  it("falls back for an internal IP address or loopback host", () => {
    expect(sanitizeApiError("connect ECONNREFUSED 10.0.5.3:5432")).toBe("Something went wrong.");
    expect(sanitizeApiError("fetch failed: connection refused to localhost:5432")).toBe("Something went wrong.");
    expect(sanitizeApiError("getaddrinfo ENOTFOUND db.internal.cluster.local")).toBe("Something went wrong.");
  });

  it("falls back for low-level socket/connection error codes", () => {
    for (const code of ["ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "ETIMEDOUT", "EADDRINUSE", "EPIPE", "EACCES"]) {
      expect(sanitizeApiError(`${code}: something broke`)).toBe("Something went wrong.");
    }
  });

  it("does not false-positive on ordinary business text mentioning numbers or colons", () => {
    expect(sanitizeApiError("Sale was recorded but could not be marked paid: insufficient stock")).toBe(
      "Sale was recorded but could not be marked paid: insufficient stock",
    );
  });
});
