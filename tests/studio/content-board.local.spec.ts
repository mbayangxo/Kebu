import { expect, test } from "playwright/test";
import { CONTENT_LABEL, NEXT_CONTENT_STATE, type ContentCard } from "../../lib/studio/content-board";

test.skip(process.env.KEBU_CONTENT_BOARD_FIXTURE !== "1", "Requires the isolated Studio board fixture route.");

test("a creator can draft, edit, approve and hand off a video, then see the recorded manual post after reload", async ({ page }) => {
  let card: ContentCard | undefined;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/studio/content-board**", async (route) => {
    const request = route.request();
    if (request.method() === "GET") return route.fulfill({ json: { items: card ? [card] : [] } });
    const action = request.postDataJSON();
    if (request.method() === "POST") card = { ...action, id: "local-card", status: "draft" };
    else if (card && action.action === "edit") card = { ...card, ...action.draft };
    else if (card && action.action === "return-to-draft") card = { ...card, status: "draft" };
    else if (card) card = { ...card, status: NEXT_CONTENT_STATE[card.status]! };
    return route.fulfill({ json: { item: card } });
  });
  await page.goto("/studio-board-local-probe");
  await page.getByLabel("Title", { exact: true }).fill("New reel");
  await page.getByLabel("Artwork or video").selectOption("video:sample-video");
  await page.getByLabel("Handoff notes").fill("Social team: add captions before posting.");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { name: "New reel" })).toBeVisible();
  await page.getByRole("button", { name: "Edit draft" }).click();
  await page.getByLabel("Title", { exact: true }).fill("December reel");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByRole("heading", { name: "December reel" })).toBeVisible();
  for (const name of ["Send for review", "Approve", "Hand off for manual posting", "Mark as posted manually"]) {
    await page.getByRole("button", { name, exact: true }).click();
  }
  await expect(page.getByText(`Instagram · ${CONTENT_LABEL.posted}`, { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("article").getByText("Video: Sample reel", { exact: true })).toBeVisible();
  await expect(page.getByText("Handoff: Social team: add captions before posting.")).toBeVisible();
  await expect(page.getByText(`Instagram · ${CONTENT_LABEL.posted}`, { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
