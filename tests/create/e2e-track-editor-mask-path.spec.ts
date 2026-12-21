/**
 * Builder TrackEditor: setting a mask + mask-reveal keyframe, and an authored
 * curved motion path, via the dev-only track-fixture (data-tracks dumps the
 * live tracks JSON so the test can assert on the actual saved data model,
 * same pattern as the existing scene-interactions e2e spec).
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

test.describe("TrackEditor masks and curved motion paths", () => {
  test.beforeAll(async () => { if (!(await served())) test.skip(true, `track fixture not served at ${BASE_URL}`); });

  test("a mask shape plus its reveal keyframe round-trip into the saved tracks", async ({ page }) => {
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await page.getByText(/Layer timeline/).click();
    await page.getByRole("button", { name: "+ image", exact: true }).click();

    await page.getByLabel("Mask").selectOption("circle");
    await expect(page.locator("[data-tracks]")).toContainText('"mask":{"shape":"circle"}');

    const revealSlider = page.getByLabel(/Mask reveal/);
    await expect(revealSlider).toBeVisible();
    await revealSlider.fill("30");
    await expect(page.locator("[data-tracks]")).toContainText('"maskReveal":30');
  });

  test("a curved path's control point round-trips and only offers curving toward an existing next keyframe", async ({ page }) => {
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await page.getByText(/Layer timeline/).click();
    await page.getByRole("button", { name: "+ image", exact: true }).click();

    // A single-keyframe track has nothing to curve toward yet.
    await expect(page.getByText(/Curve toward a point/)).toHaveCount(0);

    // Add a second keyframe at 100%, then come back to the first (0%) to curve it.
    await page.getByLabel(/Scene progress/).fill("100");
    await page.getByRole("button", { name: "Add keyframe at 100%" }).click();
    await page.getByLabel(/Scene progress/).fill("0");

    const curveToggle = page.getByText(/Curve toward a point/);
    await expect(curveToggle).toBeVisible();
    await page.getByRole("checkbox").first().check();
    await expect(page.locator("[data-tracks]")).toContainText('"curve":{"x"');

    const acrossSlider = page.getByLabel(/Curve point · across/);
    await acrossSlider.fill("90");
    await expect(page.locator("[data-tracks]")).toContainText('"curve":{"x":90');

    // Unchecking removes it again — a plain straight line, same as before this feature existed.
    await page.getByRole("checkbox").first().uncheck();
    await expect(page.locator("[data-tracks]")).not.toContainText('"curve"');
  });
});
