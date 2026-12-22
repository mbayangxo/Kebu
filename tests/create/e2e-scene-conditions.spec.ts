/**
 * Scene Studio trigger conditions/branching, in Chrome via the dev-only
 * scene-condition-fixture: a layer locked until another is open (guided,
 * progressive disclosure) and a layer that branches to a different place
 * depending on whether another is open (a real if/else). Each control keeps
 * to its own region of the stage (see the fixture) so clicks never land on
 * the wrong element.
 */
import { test, expect, type Page } from "playwright/test";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const FIXTURE = `${BASE_URL}/create/demo/scene-condition-fixture`;

async function served() {
  try {
    const res = await fetch(FIXTURE, { signal: AbortSignal.timeout(8000), redirect: "manual" });
    return res.status === 200 && (await res.text()).includes('data-fixture="scene-condition"');
  } catch { return false; }
}
async function open(page: Page) {
  await page.goto(FIXTURE, { waitUntil: "networkidle" });
  await expect(page.getByRole("button", { name: "Intro" })).toBeVisible();
}
const topOf = (page: Page, name: string) => page.getByRole("button", { name }).evaluate((el) => parseFloat((el as HTMLElement).style.top));

test.describe("Scene Studio trigger conditions", () => {
  test.beforeAll(async () => { if (!(await served())) test.skip(true, `scene-condition fixture not served at ${BASE_URL}`); });

  test("a gated layer is locked until the layer it requires is open, then responds", async ({ page }) => {
    await open(page);
    const secret = page.getByRole("button", { name: "Secret" });
    await expect(secret).toBeDisabled();

    await page.getByRole("button", { name: "Intro" }).click();
    await expect(secret).toBeEnabled();
    const beforeBranch = await topOf(page, "Branch"); // Branch: y 40->50, Intro's goto 30% -> 43

    await secret.click(); // Secret's own goto (50%) now sets the shared target
    const afterBranch = await topOf(page, "Branch"); // -> 45
    expect(afterBranch).not.toBeCloseTo(beforeBranch, 0);
    expect(afterBranch).toBeCloseTo(45, 0);
  });

  test("a locked layer does nothing when activated early (no console errors, no movement)", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await open(page);
    const introTop = await topOf(page, "Intro");
    await page.getByRole("button", { name: "Secret" }).click({ force: true }); // disabled; force proves it's truly inert, not just unreachable
    await page.waitForTimeout(100);
    expect(await topOf(page, "Intro")).toBeCloseTo(introTop, 0);
    expect(errors).toEqual([]);
  });

  test("a branching trigger jumps elsewhere when its condition is unmet, and normally when met", async ({ page }) => {
    await open(page);
    // Unmet: Intro was never opened, so Branch's "otherwise" (10%) applies.
    await page.getByRole("button", { name: "Branch" }).click();
    expect(await topOf(page, "Secret")).toBeCloseTo(11, 0); // Secret: y 10->20, at 10% -> 11
  });

  test("a branching trigger uses its normal target once the condition is met", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: "Intro" }).click();
    await page.getByRole("button", { name: "Branch" }).click(); // Intro is active -> condition met -> goto 90%
    expect(await topOf(page, "Secret")).toBeCloseTo(19, 0); // Secret: y 10->20, at 90% -> 19
  });

  test("a trigger's second action pair (open) navigates for real, alongside its own scene jump", async ({ page }) => {
    await open(page);
    const jump = page.getByRole("button", { name: "Jump" });
    const introTopBefore = await topOf(page, "Intro");
    await jump.click();
    // The scene jump still happens (goto 50%): Intro moves from its frame-0 pose.
    await expect.poll(() => topOf(page, "Intro")).not.toBeCloseTo(introTopBefore, 0);
    // And the second action actually navigated the real page, not just local state.
    await expect.poll(() => page.evaluate(() => location.hash)).toBe("#opened");
  });
});
