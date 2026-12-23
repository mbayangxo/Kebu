import { describe, expect, it } from "vitest";
import { buildCustomerAgentSystemPrompt, extractCustomerKnowledgeFromDefinition } from "@/lib/yande/customer-knowledge";
import type { WebsiteDefinition } from "@/lib/create/website-schema";

function definitionWith(pages: WebsiteDefinition["pages"]): WebsiteDefinition {
  return { title: "Test Shop", pages } as WebsiteDefinition;
}

describe("extractCustomerKnowledgeFromDefinition", () => {
  it("returns empty, honest results when no faq or policy pages exist", () => {
    const result = extractCustomerKnowledgeFromDefinition(
      definitionWith([{ slug: "home", title: "Home", sections: [{ type: "hero", props: {} }] }] as WebsiteDefinition["pages"]),
    );
    expect(result).toEqual({ faq: [], policies: [] });
  });

  it("extracts real FAQ items from the faq page's faq section only", () => {
    const result = extractCustomerKnowledgeFromDefinition(
      definitionWith([
        {
          slug: "faq",
          title: "FAQ",
          sections: [
            { type: "faq", props: { items: [
              { question: "How long is delivery?", answer: "2-5 days." },
              { question: "", answer: "Dropped — empty question." },
              { question: "Incomplete — no answer", answer: "" },
            ] } },
            { type: "hero", props: { items: [{ question: "Ignored — not a faq section", answer: "x" }] } },
          ],
        },
      ] as WebsiteDefinition["pages"]),
    );
    expect(result.faq).toEqual([{ question: "How long is delivery?", answer: "2-5 days." }]);
    expect(result.policies).toEqual([]);
  });

  it("extracts real policy text only from the four recognized policy slugs, by their text sections", () => {
    const result = extractCustomerKnowledgeFromDefinition(
      definitionWith([
        { slug: "shipping-policy", title: "Shipping Policy", sections: [{ type: "text", props: { body: "Ships in 2 days." } }] },
        { slug: "returns-policy", title: "Returns & Refunds", sections: [{ type: "text", props: { body: "7-day returns." } }] },
        { slug: "about", title: "About", sections: [{ type: "text", props: { body: "Ignored — not a recognized policy slug." } }] },
      ] as WebsiteDefinition["pages"]),
    );
    expect(result.policies).toEqual([
      { title: "Shipping Policy", body: "Ships in 2 days." },
      { title: "Returns & Refunds", body: "7-day returns." },
    ]);
  });

  it("does not throw on malformed props and drops only the malformed entries", () => {
    const result = extractCustomerKnowledgeFromDefinition(
      definitionWith([
        { slug: "faq", title: "FAQ", sections: [{ type: "faq", props: { items: "not an array" } }] },
        { slug: "privacy-policy", title: "Privacy", sections: [{ type: "text", props: { body: 42 } }] },
      ] as unknown as WebsiteDefinition["pages"]),
    );
    expect(result).toEqual({ faq: [], policies: [] });
  });
});

describe("buildCustomerAgentSystemPrompt", () => {
  it("says plainly when no knowledge has been published yet — never invents a fact", () => {
    const prompt = buildCustomerAgentSystemPrompt("Test Shop", { products: [], faq: [], policies: [] });
    expect(prompt).toContain("No products are listed on this site yet.");
    expect(prompt).toContain("No FAQ has been published on this site yet.");
    expect(prompt).toContain("No shipping, returns, privacy or terms pages have been published on this site yet.");
  });

  it("includes real product, FAQ and policy content when present", () => {
    const prompt = buildCustomerAgentSystemPrompt("Test Shop", {
      products: [{ name: "Shea Butter 250g", description: "Raw, unrefined.", priceLabel: "3,000 XOF" }],
      faq: [{ question: "How long is delivery?", answer: "2-5 days." }],
      policies: [{ title: "Shipping Policy", body: "Ships within 2 days." }],
    });
    expect(prompt).toContain("Shea Butter 250g (3,000 XOF): Raw, unrefined.");
    expect(prompt).toContain("Q: How long is delivery?\nA: 2-5 days.");
    expect(prompt).toContain("## Shipping Policy\nShips within 2 days.");
  });

  it("explicitly forbids inventing facts and taking dangerous actions", () => {
    const prompt = buildCustomerAgentSystemPrompt("Test Shop", { products: [], faq: [], policies: [] });
    expect(prompt).toMatch(/never invent/i);
    expect(prompt).toMatch(/cannot place an order, change an order, issue a refund, cancel an order/i);
  });
});
