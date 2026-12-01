import { describe, expect, it } from "vitest";
import { assistantWhatsAppHref, matchDepartmentRoute, messageNeedsOwnerAttention } from "@/lib/shop/assistant";

describe("messageNeedsOwnerAttention", () => {
  it("matches a configured phrase case-insensitively", () => {
    expect(messageNeedsOwnerAttention("I want a REFUND please", "refund, complaint")).toBe(true);
    expect(messageNeedsOwnerAttention("what colors do you have?", "refund, complaint")).toBe(false);
  });

  it("ignores empty/blank keyword entries", () => {
    expect(messageNeedsOwnerAttention("hello", ", , ,")).toBe(false);
  });
});

describe("matchDepartmentRoute", () => {
  const routes = [
    { keyword: "shipping", mailboxId: "mbx-shipping" },
    { keyword: "refund", mailboxId: "mbx-support" },
  ];

  it("returns the first matching route's mailbox id", () => {
    expect(matchDepartmentRoute("where is my shipping update?", routes)).toBe("mbx-shipping");
    expect(matchDepartmentRoute("I need a refund", routes)).toBe("mbx-support");
  });

  it("returns null when nothing matches", () => {
    expect(matchDepartmentRoute("do you have this in blue?", routes)).toBeNull();
  });
});

describe("assistantWhatsAppHref", () => {
  it("normalizes the phone and encodes the text", () => {
    const href = assistantWhatsAppHref("221771234567", "Need help: refund?");
    expect(href).toContain("https://wa.me/221771234567?text=");
    expect(href).toContain(encodeURIComponent("Need help: refund?"));
  });

  it("returns null for a phone that is too short to be real", () => {
    expect(assistantWhatsAppHref("123", "hi")).toBeNull();
    expect(assistantWhatsAppHref("", "hi")).toBeNull();
  });
});
