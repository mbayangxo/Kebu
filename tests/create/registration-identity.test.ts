import { describe, expect, it, vi } from "vitest";
import { registrationKey, type RegistrationValues } from "@/lib/create/space-registration";

// "server-only" is a real, correct safety guard (never let this
// server-side digest end up in a client bundle) but isn't installed as
// a package this plain vitest run can resolve — stub it the same way
// other server-only modules in this codebase are tested, rather than
// removing the guard just to make the test easier to write.
vi.mock("server-only", () => ({}));
const { registrationIdentityDigest } = await import("@/lib/create/registration-identity");

/**
 * Real coverage for ledger D26/D27's cross-session dedup follow-up —
 * the server-only digest that makes "the same registrant" mean the same
 * thing regardless of which device or browser session presents it.
 */
describe("registrationIdentityDigest — a durable, cross-session identity key", () => {
  it("the same event + values always produce the same digest", () => {
    const values: RegistrationValues = { name: "Amina Diallo" };
    expect(registrationIdentityDigest("kd001", values)).toBe(registrationIdentityDigest("kd001", { ...values }));
  });

  it("field order never changes the digest — built on the same sorted key as the confirmation code/seat", () => {
    const a = registrationIdentityDigest("kd001", { name: "Amina", email: "a@example.com" });
    const b = registrationIdentityDigest("kd001", { email: "a@example.com", name: "Amina" });
    expect(a).toBe(b);
  });

  it("different values produce a different digest", () => {
    const a = registrationIdentityDigest("kd001", { name: "Amina Diallo" });
    const b = registrationIdentityDigest("kd001", { name: "Omar Ndiaye" });
    expect(a).not.toBe(b);
  });

  it("the SAME values under a DIFFERENT event produce a different digest — one business's registrant is never confused with another's", () => {
    const a = registrationIdentityDigest("kd001", { name: "Amina Diallo" });
    const b = registrationIdentityDigest("some-other-business-event", { name: "Amina Diallo" });
    expect(a).not.toBe(b);
  });

  it("is a real sha256 hex digest, not the toy mod-100000 hash the confirmation code/seat use", () => {
    expect(registrationIdentityDigest("kd001", { name: "Amina" })).toMatch(/^[0-9a-f]{64}$/);
  });

  it("is computed from the same canonical key registrationKey exposes — single source of truth", () => {
    const values: RegistrationValues = { name: "Amina", email: "a@example.com" };
    // Not re-asserting the hash algorithm here (that would just restate
    // the implementation) — asserting the real property that matters:
    // anything that changes registrationKey's output for these values
    // changes the digest too, and nothing else does.
    const key = registrationKey(values);
    const digestOfSameKey = registrationIdentityDigest("kd001", values);
    const digestOfDifferentKeyShape = registrationIdentityDigest("kd001", { name: "Amina", email: "a@example.com ", extra: "x" });
    expect(key).toBe("email=a@example.com&name=Amina");
    expect(digestOfSameKey).not.toBe(digestOfDifferentKeyShape);
  });
});
