import { describe, expect, it } from "vitest";
import { registrationConfirmationCode, registrationFieldSchema, registrationSeat, type RegistrationValues } from "@/lib/create/space-registration";

/**
 * Real coverage for ledger D26's complimentary registration capability
 * and D27's own acceptance bar ("a real per-visitor generated artifact,
 * not static editable copy") — the two pure, generic functions every
 * real site derives its per-registrant document from.
 */
describe("registrationConfirmationCode — a real, deterministic code from the actual submitted values", () => {
  it("the same values always produce the same code", () => {
    const values: RegistrationValues = { name: "Amina Diallo", email: "amina@example.com" };
    expect(registrationConfirmationCode(values)).toBe(registrationConfirmationCode({ ...values }));
  });

  it("different values produce a different code — real per-registrant generation, not a fixed output", () => {
    const a = registrationConfirmationCode({ name: "Amina Diallo", email: "amina@example.com" });
    const b = registrationConfirmationCode({ name: "Omar Ndiaye", email: "omar@example.com" });
    expect(a).not.toBe(b);
  });

  it("field order in the input object never changes the code — the key is sorted first", () => {
    const a = registrationConfirmationCode({ name: "Amina", email: "a@example.com" });
    const b = registrationConfirmationCode({ email: "a@example.com", name: "Amina" });
    expect(a).toBe(b);
  });

  it("uses the given prefix, defaulting to KBU, with a real 5-digit body", () => {
    const values: RegistrationValues = { name: "Test" };
    expect(registrationConfirmationCode(values)).toMatch(/^KBU-\d{5}$/);
    expect(registrationConfirmationCode(values, "KD")).toMatch(/^KD-\d{5}$/);
  });
});

describe("registrationSeat — a real, deterministic per-registrant slot", () => {
  it("the same values always produce the same seat", () => {
    const values: RegistrationValues = { name: "Amina Diallo", email: "amina@example.com" };
    expect(registrationSeat(values)).toBe(registrationSeat({ ...values }));
  });

  it("different values produce a different seat most of the time (not a fixed output)", () => {
    const seats = new Set<string>();
    for (let i = 0; i < 20; i++) seats.add(registrationSeat({ name: `Visitor ${i}`, email: `v${i}@example.com` }));
    expect(seats.size).toBeGreaterThan(1);
  });

  it("every seat matches the given row/letter shape", () => {
    for (let i = 0; i < 10; i++) {
      const seat = registrationSeat({ name: `Visitor ${i}` }, 24, "ABCDEF");
      expect(seat).toMatch(/^([1-9]|1\d|2[0-4])[A-F]$/);
    }
  });

  it("a different row/letter configuration still produces a real, matching shape", () => {
    const seat = registrationSeat({ name: "X" }, 6, "AB");
    expect(seat).toMatch(/^[1-6][AB]$/);
  });
});

describe("registrationFieldSchema — a real, generic field definition", () => {
  it("accepts a minimal field and fills in real defaults", () => {
    const parsed = registrationFieldSchema.parse({ id: "name", label: "Name" });
    expect(parsed).toEqual({ id: "name", label: "Name", type: "text", required: true });
  });

  it("rejects an invalid id (not a safe identifier)", () => {
    expect(registrationFieldSchema.safeParse({ id: "not a valid id!", label: "x" }).success).toBe(false);
  });
});
