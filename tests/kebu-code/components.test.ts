import { describe, expect, it } from "vitest";
import {
  componentDefinitionSchema,
  componentDraftSchema,
  extractPlaceholders,
  formatPropValue,
  insertComponentInstance,
  instanceScopeClass,
  removeComponentInstance,
  renderComponentInstance,
  renderComponentTemplate,
  updateComponentInstance,
} from "@/lib/kebu-code/components";
import type { CodeFiles } from "@/lib/kebu-code/workspace";
import { starterFiles } from "@/lib/kebu-code/workspace";

const cardDef = componentDefinitionSchema.parse({
  id: "card-1",
  name: "Product card",
  html: '<h3>{{title}}</h3><a href="{{href}}">{{label}}</a>',
  css: ".{{scopeClass}} h3 { color: {{accent}}; }",
  props: [
    { key: "title", label: "Title", type: "text", default: "Untitled" },
    { key: "href", label: "Link", type: "url", default: "#" },
    { key: "label", label: "Button label", type: "text", default: "Buy" },
    { key: "accent", label: "Accent color", type: "color", default: "#E05A2B" },
  ],
});

describe("extractPlaceholders", () => {
  it("finds every {{key}} once, de-duplicated, ignoring malformed braces", () => {
    expect(extractPlaceholders("{{a}} and {{b}} and {{a}} again, but not {a} or {{ }}")).toEqual(["a", "b"]);
  });
});

describe("formatPropValue — the one real security boundary (escaping per declared type)", () => {
  const textProp = { key: "t", label: "T", type: "text" as const, default: "fallback" };
  const urlProp = { key: "u", label: "U", type: "url" as const, default: "#" };
  const colorProp = { key: "c", label: "C", type: "color" as const, default: "#000" };
  const numberProp = { key: "n", label: "N", type: "number" as const, default: 0 };
  const boolProp = { key: "b", label: "B", type: "boolean" as const, default: false };

  it("HTML-escapes a text value so it cannot break out of its tag/attribute", () => {
    expect(formatPropValue(textProp, '"><script>alert(1)</script>')).toBe("&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  it("rejects a javascript: URL, falling back to the declared default", () => {
    expect(formatPropValue(urlProp, "javascript:alert(1)")).toBe("#");
    expect(formatPropValue(urlProp, "data:text/html,<script>1</script>")).toBe("#");
  });

  it("accepts http(s)/mailto/tel/in-page URLs and still escapes them", () => {
    expect(formatPropValue(urlProp, "https://example.test/a?b=1&c=2")).toBe("https://example.test/a?b=1&amp;c=2");
    expect(formatPropValue(urlProp, "mailto:hi@example.test")).toBe("mailto:hi@example.test");
    expect(formatPropValue(urlProp, "/local-page")).toBe("/local-page");
  });

  it("only accepts a real hex or named CSS color, else falls back to default", () => {
    expect(formatPropValue(colorProp, "#ff00aa")).toBe("#ff00aa");
    expect(formatPropValue(colorProp, "red")).toBe("red");
    expect(formatPropValue(colorProp, "red; } body { display:none")).toBe("#000");
  });

  it("coerces numbers and falls back to default for non-numeric input", () => {
    expect(formatPropValue(numberProp, 42)).toBe("42");
    expect(formatPropValue(numberProp, "not a number")).toBe("0");
  });

  it("renders booleans as literal true/false", () => {
    expect(formatPropValue(boolProp, true)).toBe("true");
    expect(formatPropValue(boolProp, false)).toBe("false");
  });

  it("falls back to the prop's own default when no value (or an empty string) was supplied", () => {
    expect(formatPropValue(textProp, undefined)).toBe("fallback");
    expect(formatPropValue(textProp, "")).toBe("fallback");
  });
});

describe("componentDraftSchema / componentDefinitionSchema", () => {
  it("rejects a template placeholder that isn't declared as a property", () => {
    const result = componentDraftSchema.safeParse({ name: "Broken", html: "<p>{{typo}}</p>", css: "", props: [{ key: "title", label: "Title", type: "text", default: "x" }] });
    expect(result.success).toBe(false);
  });

  it("rejects two properties sharing the same key", () => {
    const result = componentDraftSchema.safeParse({
      name: "Dup",
      html: "<p>{{a}}</p>",
      css: "",
      props: [{ key: "a", label: "A1", type: "text", default: "x" }, { key: "a", label: "A2", type: "text", default: "y" }],
    });
    expect(result.success).toBe(false);
  });

  it("allows the reserved {{scopeClass}} placeholder without declaring it as a prop", () => {
    const result = componentDraftSchema.safeParse({ name: "Scoped", html: "<div class=\"{{scopeClass}}-inner\"></div>", css: "", props: [] });
    expect(result.success).toBe(true);
  });

  it("accepts a well-formed draft and the id-bearing definition built from it", () => {
    const draft = componentDraftSchema.parse({ name: "Card", html: "<h3>{{title}}</h3>", css: "", props: [{ key: "title", label: "Title", type: "text", default: "x" }] });
    const definition = componentDefinitionSchema.parse({ ...draft, id: "abc" });
    expect(definition.id).toBe("abc");
  });
});

describe("renderComponentTemplate / renderComponentInstance", () => {
  it("substitutes every declared prop and the reserved scopeClass", () => {
    const html = renderComponentTemplate(cardDef.html, cardDef, { title: "Shea butter", href: "https://shop.test/p1", label: "Buy now" }, "kebu-c-xyz");
    expect(html).toBe('<h3>Shea butter</h3><a href="https://shop.test/p1">Buy now</a>');
  });

  it("falls back to each prop's default for a missing value", () => {
    const html = renderComponentTemplate(cardDef.html, cardDef, {}, "kebu-c-xyz");
    expect(html).toBe('<h3>Untitled</h3><a href="#">Buy</a>');
  });

  it("wraps the rendered instance in a unique scope class and scopes the CSS the same way", () => {
    const { html, css } = renderComponentInstance(cardDef, "11111111-1111-4111-8111-111111111111", { title: "Shea butter", accent: "#1a1a1a" });
    const scopeClass = instanceScopeClass("11111111-1111-4111-8111-111111111111");
    expect(html).toBe(`<div class="${scopeClass}"><h3>Shea butter</h3><a href="#">Buy</a></div>`);
    expect(css).toBe(`.${scopeClass} h3 { color: #1a1a1a; }`);
  });

  it("never executes anything — a value containing HTML is inert text in the output, not new markup", () => {
    const html = renderComponentTemplate(cardDef.html, cardDef, { title: "<img src=x onerror=alert(1)>" }, "kebu-c-xyz");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });
});

describe("insertComponentInstance / updateComponentInstance / removeComponentInstance — marker-based file editing", () => {
  const instanceId = "11111111-1111-4111-8111-111111111111";

  function base(): CodeFiles {
    return { ...starterFiles };
  }

  it("inserts a real instance block before </body> and its CSS into styles.css", () => {
    const next = insertComponentInstance(base(), cardDef, instanceId, { title: "Shea butter" });
    expect(next["index.html"]).toContain(`kebu:instance:start id="${instanceId}" component="card-1"`);
    expect(next["index.html"]).toContain("Shea butter");
    expect(next["index.html"].indexOf("kebu:instance:start")).toBeLessThan(next["index.html"].indexOf("</body>"));
    expect(next["styles.css"]).toContain(`kebu:instance:start id="${instanceId}"`);
  });

  it("updates only the one instance's block, leaving everything else (including a second instance) untouched", () => {
    const otherId = "22222222-2222-4222-8222-222222222222";
    let files = insertComponentInstance(base(), cardDef, instanceId, { title: "First" });
    files = insertComponentInstance(files, cardDef, otherId, { title: "Second" });
    const handWritten = "<!-- my own manual edit, outside any instance block -->";
    files = { ...files, "index.html": files["index.html"].replace("</body>", `${handWritten}\n</body>`) };

    const updated = updateComponentInstance(files, cardDef, instanceId, { title: "First, renamed" });
    expect(updated).not.toBeNull();
    expect(updated!["index.html"]).toContain("First, renamed");
    expect(updated!["index.html"]).not.toContain(">First<"); // old value for THIS instance is gone
    expect(updated!["index.html"]).toContain("Second"); // the other instance is untouched
    expect(updated!["index.html"]).toContain(handWritten); // the owner's own manual edit survives
  });

  it("returns null (not a throw, not a silent duplicate) when the instance's markers are missing", () => {
    const files = base(); // never had any instance inserted
    expect(updateComponentInstance(files, cardDef, instanceId, { title: "x" })).toBeNull();
    expect(removeComponentInstance(files, instanceId)).toBeNull();
  });

  it("rejects a non-UUID instance id outright rather than building an unsafe regex from it", () => {
    const files = insertComponentInstance(base(), cardDef, instanceId, { title: "x" });
    expect(updateComponentInstance(files, cardDef, "not-a-uuid; DROP", { title: "y" })).toBeNull();
  });

  it("removes exactly one instance's html and css blocks and nothing else", () => {
    const otherId = "22222222-2222-4222-8222-222222222222";
    let files = insertComponentInstance(base(), cardDef, instanceId, { title: "First" });
    files = insertComponentInstance(files, cardDef, otherId, { title: "Second" });
    const removed = removeComponentInstance(files, instanceId);
    expect(removed).not.toBeNull();
    expect(removed!["index.html"]).not.toContain(instanceId);
    expect(removed!["index.html"]).toContain(otherId);
    expect(removed!["styles.css"]).not.toContain(instanceId);
  });
});
