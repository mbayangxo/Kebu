import { test, expect } from "playwright/test";

test("Yande preserves real follow-up context, restores failed input and starts a clean chat", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const requests: unknown[] = [];
  await page.route("**/api/yande/chat", async (route) => {
    requests.push(route.request().postDataJSON());
    if (requests.length === 2) return route.fulfill({ status: 502, json: { error: "Yande couldn't finish that reply." } });
    return route.fulfill({ json: { reply: requests.length === 1 ? "We will use YANMAY." : "The chosen name is YANMAY.", sources: [{ url: "https://example.com/source", title: "Supporting source" }] } });
  });
  await page.goto("/assistant");
  const input = page.getByRole("textbox", { name: "Message Yande" });
  await input.fill("Call my shop YANMAY.");
  await input.press("Enter");
  await expect(page.getByText("We will use YANMAY.", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Supporting source" })).toHaveAttribute("href", "https://example.com/source");
  await input.fill("What name did we choose?");
  await input.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "couldn't finish" })).toBeVisible();
  await expect(input).toHaveValue("What name did we choose?");
  await input.press("Enter");
  await expect(page.getByText("The chosen name is YANMAY.", { exact: true })).toBeVisible();
  expect(requests[2]).toEqual(requests[1]);
  expect(requests[1]).toEqual({ message: "What name did we choose?", history: [
    { role: "user", content: "Call my shop YANMAY." }, { role: "assistant", content: "We will use YANMAY." },
  ] });
  await page.getByRole("button", { name: "New chat" }).click();
  await expect(page.getByText("We will use YANMAY.", { exact: true })).toHaveCount(0);
  await input.fill("A new question");
  await input.press("Enter");
  await expect.poll(() => requests[3]).toEqual({ message: "A new question", history: [] });
});
