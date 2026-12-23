/**
 * Builder TrackEditor: setting a trigger condition (locked until / branching),
 * via the dev-only track-fixture (data-tracks dumps the live tracks JSON so
 * the test can assert on the actual saved data model).
 */
import { test, expect } from "playwright/test";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const FIXTURE = `${BASE_URL}/create/demo/track-fixture`;

async function served() {
  try {
    const res = await fetch(FIXTURE, { signal: AbortSignal.timeout(8000), redirect: "manual" });
    return res.status === 200 && (await res.text()).includes('data-fixture="track"');
  } catch { return false; }
}

test.describe("TrackEditor trigger conditions", () => {
  test.beforeAll(async () => { if (!(await served())) test.skip(true, `track fixture not served at ${BASE_URL}`); });

  test("a layer gets a stable id only once it is actually edited, and a second layer can then condition on it", async ({ page }) => {
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await page.getByText(/Layer timeline/).click();

    await page.getByRole("button", { name: "+ text", exact: true }).click();
    await page.getByLabel("Label", { exact: true }).fill("Intro");
    await expect(page.locator("[data-tracks]")).toContainText('"id":');

    await page.getByRole("button", { name: "+ text", exact: true }).click();
    await page.getByLabel("Label", { exact: true }).fill("Secret");
    await page.getByLabel("Interaction").selectOption("click");

    const condition = page.getByLabel("Condition");
    await expect(condition.locator("option")).toHaveCount(2); // "Always available" + Intro
    await expect(condition.getByText('Only react to "Intro"')).toHaveCount(1);
    await condition.selectOption({ label: 'Only react to "Intro"' });

    await expect(page.locator("[data-tracks]")).toContainText('"state":"active"');
    await expect(page.getByText(/Locked and shown dimmed/)).toBeVisible();

    // Branching: "Go somewhere else" adds a real alternate target.
    await page.getByText(/Go somewhere else when the condition isn.t met/).click();
    await page.getByLabel(/Otherwise, go to/).fill("15");
    await expect(page.locator("[data-tracks]")).toContainText('"otherwise":15');
    await expect(page.getByText(/A real branch/)).toBeVisible();

    // Removing the layer this one depends on clears the dangling reference.
    await page.getByLabel("Active layer").selectOption({ index: 0 }); // back to "Intro"
    await page.getByText("Remove layer").click();
    await expect(page.locator("[data-tracks]")).not.toContainText('"requires"');
  });
});
