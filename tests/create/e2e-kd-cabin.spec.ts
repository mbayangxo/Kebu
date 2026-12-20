/**
 * K-Direction cabin in Chrome via the dev-only fixture (kd-fixture): the
 * original 3D aircraft (default) and the Lite view of stills rendered from it.
 * Skips where the fixture isn't served; this is not a hosted pass.
 */
import { test, expect, type Page } from "playwright/test";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const FIXTURE = `${BASE_URL}/create/demo/kd-fixture`;

async function served() {
  try {
    const res = await fetch(FIXTURE, { signal: AbortSignal.timeout(5000), redirect: "manual" });
    return res.status === 200 && (await res.text()).includes('data-fixture="kd"');
  } catch { return false; }
}
const worldTransform = (page: Page) => page.getByTestId("kd-world").evaluate((el) => (el as HTMLElement).style.transform);
async function board(page: Page, view: "3d" | "lite" = "lite") {
  await page.goto(FIXTURE, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Enter the cabin/ }).click();
  await expect(page.getByRole("dialog", { name: "Explore the K Direction cabin" })).toBeVisible();
  if (view === "lite") {
    await page.getByRole("button", { name: "Lite view" }).click();
    await expect(page.getByTestId("kd-world")).toBeVisible();
  } else {
    await expect(page.getByTestId("space-stage")).toHaveAttribute("data-ready", "true", { timeout: 90_000 });
  }
}
const canvasShot = async (page: Page) => page.getByTestId("space-stage").locator("canvas").screenshot();

test.describe("K-Direction cabin", () => {
  test.beforeAll(async () => { if (!(await served())) test.skip(true, `K-Direction fixture not served at ${BASE_URL}`); });

  for (const v of [{ w: 1440, h: 900 }, { w: 820, h: 1180 }, { w: 390, h: 844 }]) {
    test(`3D aircraft: stops fly the camera and hotspots follow at ${v.w}px`, async ({ page }) => {
      // Software WebGL (no GPU in CI) renders a full-screen canvas at a few frames a second.
      test.slow();
      const errors: string[] = [];
      page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      page.on("pageerror", (e) => errors.push(e.message));
      await page.setViewportSize({ width: v.w, height: v.h });
      await board(page, "3d");
      const dialog = page.getByRole("dialog", { name: "Explore the K Direction cabin" });
      await expect(dialog).toHaveAttribute("data-view", "3d");
      await expect(page.getByRole("img", { name: /K Direction aircraft cabin in 3D, cabin view, day/ })).toBeVisible();
      await page.waitForTimeout(800);
      const first = await canvasShot(page);
      const nav = page.getByRole("navigation", { name: "Cabin destinations" });
      await nav.getByRole("button", { name: "Artists" }).click();
      await page.waitForTimeout(1900); // 1.4 s flight
      const second = await canvasShot(page);
      expect(Buffer.compare(first, second)).not.toBe(0);
      await expect(page.getByRole("complementary", { name: /Boarding pass: May Lècor/ })).toContainText("1A");
      const seat = page.locator(".kebu-space-spot[title='Seat 1A: May Lècor']");
      await expect(seat).toHaveAttribute("data-visible", "true");
      // Clicking a 3D hotspot flies to its stop (from the cabin view, where every marker is in frame).
      await nav.getByRole("button", { name: "Cabin" }).click();
      const door = page.locator(".kebu-space-spot[title='Cabin door: the label']");
      await expect(door).toHaveAttribute("data-visible", "true");
      await page.waitForTimeout(1600);
      await door.click();
      await expect(page.locator(".kd-console h2")).toHaveText("K Direction", { timeout: 20_000 });
      for (const name of ["Cabin", "Artists", "Destinations", "The label", "Contact"]) {
        const box = (await nav.getByRole("button", { name }).boundingBox())!;
        const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.textContent, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
        expect(hit, name).toBe(name);
      }
      expect(errors).toEqual([]);
    });

    test(`Lite view: destinations fly the camera, print the pass and keep controls clear at ${v.w}px`, async ({ page }) => {
      const errors: string[] = [];
      page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      page.on("pageerror", (e) => errors.push(e.message));
      await page.setViewportSize({ width: v.w, height: v.h });
      await board(page);
      const nav = page.getByRole("navigation", { name: "Cabin destinations" });
      const still = page.getByTestId("kd-world").locator("img.kd-photo");
      const orientation = v.h > v.w ? "portrait" : "landscape";
      await expect(still).toHaveAttribute("src", `/templates/kdirection/cabin-stills/${orientation}-1.webp`);
      await nav.getByRole("button", { name: "Artists" }).click();
      await expect(still).toHaveAttribute("src", `/templates/kdirection/cabin-stills/${orientation}-2.webp`);
      await expect(still).toHaveAttribute("alt", /original render of the label's 3D aircraft/);
      await expect.poll(() => still.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
      const pass = page.getByRole("complementary", { name: /Boarding pass: May Lècor/ });
      await expect(pass).toContainText("KD001");
      await expect(page.getByRole("link", { name: /Enter May’s world/ })).toHaveAttribute("href", "https://www.maylecor.com/");
      await page.waitForTimeout(1000); // print animation
      // Every destination button stays clickable (not covered by the boarding pass).
      for (const name of ["Cabin", "Artists", "Destinations", "The label", "Contact"]) {
        const box = (await nav.getByRole("button", { name }).boundingBox())!;
        const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.textContent, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
        expect(hit, name).toBe(name);
      }
      await nav.getByRole("button", { name: "The label" }).click();
      await expect(pass).toBeHidden();
      await expect(page.locator(".kd-console h2")).toHaveText("K Direction");
      expect(errors).toEqual([]);
    });
  }

  test("Lite view: look around with drag and arrow keys, markers on the still, Escape returns focus", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await board(page);
    const before = await worldTransform(page);
    const stage = (await page.locator(".kd-stage").boundingBox())!;
    await page.mouse.move(stage.x + stage.width * 0.7, stage.y + stage.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(stage.x + stage.width * 0.3, stage.y + stage.height * 0.3, { steps: 8 });
    await page.mouse.up();
    expect(await worldTransform(page)).not.toBe(before);
    await page.getByRole("button", { name: "Next →" }).focus();
    const keyStart = await worldTransform(page);
    await page.keyboard.press("ArrowLeft");
    expect(await worldTransform(page)).not.toBe(keyStart);
    // A marker on the still selects the same stop as the destination button.
    await page.locator(".kd-spot[title='Cabin door: the label']").click();
    await expect(page.locator(".kd-console h2")).toHaveText("K Direction");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.getByRole("button", { name: /Enter the cabin/ })).toBeFocused();
  });

  test("3D: day, sunset and night rebuild the scene; keyboard look-around moves the camera", async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width: 1024, height: 700 });
    await board(page, "3d");
    await page.waitForTimeout(600);
    const day = await canvasShot(page);
    await page.getByRole("button", { name: /Time of day: day/ }).click();
    await expect(page.getByRole("button", { name: /Time of day: sunset/ })).toBeVisible();
    await page.getByRole("button", { name: /Time of day: sunset/ }).click();
    await expect(page.getByRole("img", { name: /night/ })).toBeVisible();
    await expect(page.getByTestId("space-stage")).toHaveAttribute("data-ready", "true", { timeout: 90_000 });
    await page.waitForTimeout(900);
    const night = await canvasShot(page);
    expect(Buffer.compare(day, night)).not.toBe(0);
    await page.getByRole("button", { name: "Next →" }).focus();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await page.waitForTimeout(700);
    expect(Buffer.compare(night, await canvasShot(page))).not.toBe(0);
    await page.getByRole("button", { name: "Lite view" }).click();
    await expect(page.getByTestId("kd-world")).toBeVisible();
    await page.getByRole("button", { name: "3D view" }).click();
    await expect(page.getByTestId("space-stage")).toBeVisible();
  });

  test("falls back to Lite view if WebGL is lost after boarding", async ({ page }) => {
    test.slow();
    await board(page, "3d");
    await page.getByTestId("space-stage").locator("canvas").evaluate((canvas: HTMLCanvasElement) => {
      const extension = canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context");
      if (!extension) throw new Error("The WebGL context-loss extension is unavailable");
      extension.loseContext();
    });
    await expect(page.getByTestId("kd-world")).toBeVisible();
    await expect(page.getByTestId("space-stage")).toHaveCount(0);
  });

  test("reduced motion: no fly-through animation, every stop still reachable", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await board(page);
    expect(await page.getByTestId("kd-world").evaluate((el) => getComputedStyle(el).transitionDuration)).toBe("0s");
    await page.getByRole("navigation", { name: "Cabin destinations" }).getByRole("button", { name: "Contact" }).click();
    await expect(page.getByRole("link", { name: /Contact the team/ })).toBeVisible();
  });
});
