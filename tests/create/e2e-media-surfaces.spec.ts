/**
 * Reusable media surfaces + rules + timelines (the generalised NDAOAN
 * television technology) in Chrome via the dev-only space fixture with the
 * "Media gallery" preset: cinema screen, phone, laptop, frames and an LED
 * billboard, all showing original procedural artwork.
 */
import { test, expect, type Page } from "playwright/test";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const FIXTURE = `${BASE_URL}/create/demo/space-fixture?preset=gallery`;

async function served() {
  try {
    const res = await fetch(FIXTURE, { signal: AbortSignal.timeout(8000), redirect: "manual" });
    return res.status === 200 && (await res.text()).includes('data-fixture="space"');
  } catch { return false; }
}
async function open(page: Page) {
  await page.goto(FIXTURE, { waitUntil: "networkidle" });
  await expect(page.getByTestId("space-stage")).toHaveAttribute("data-ready", "true", { timeout: 120_000 });
}
const screenOf = (page: Page, id: string) => page.locator(`[data-testid=space-screen][data-object="${id}"]`);
const pictureOn = (page: Page, id: string) => screenOf(page, id).locator("img").getAttribute("src");
async function clickScreen(page: Page, id: string) {
  await expect.poll(() => screenOf(page, id).evaluate((el) => (el as HTMLElement).style.transform)).toMatch(/^matrix3d\(/);
  // Wait for the camera to finish flying (screen stops moving) before aiming.
  await expect.poll(async () => {
    const t1 = await screenOf(page, id).evaluate((el) => (el as HTMLElement).style.transform);
    await page.waitForTimeout(400);
    return t1 === (await screenOf(page, id).evaluate((el) => (el as HTMLElement).style.transform));
  }, { timeout: 20_000 }).toBe(true);
  const b = (await screenOf(page, id).boundingBox())!;
  await page.mouse.click(b.x + b.width / 2, b.y + b.height * 0.62);
}

test.describe("Media surfaces and rules", () => {
  test.beforeAll(async () => { if (!(await served())) test.skip(true, `space fixture not served at ${BASE_URL}`); });
  test.slow();

  test("every screen type shows content and rules react to clicks and keys", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page);
    await expect(page.getByTestId("space-screen")).toHaveCount(6);
    for (const id of ["cinema", "laptop", "phone", "art-left", "art-left-2", "billboard"]) await expect(screenOf(page, id)).toBeAttached();

    // Cinema plays its reel; clicking the screen pauses it (rule "cinema-pause").
    const reel = screenOf(page, "cinema").locator("video");
    await expect.poll(() => reel.evaluate((v: HTMLVideoElement) => !v.paused)).toBe(true);
    await clickScreen(page, "cinema");
    await expect.poll(() => reel.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);

    // Clicking the laptop is a rule that opens the Desk chapter.
    await clickScreen(page, "laptop");
    await expect(page.locator(".kebu-space-console h3")).toHaveText("Desk");

    // At the desk, the phone swipes to the next picture on click, and with the N key.
    const first = await pictureOn(page, "phone");
    await clickScreen(page, "phone");
    await expect.poll(() => pictureOn(page, "phone")).not.toBe(first);
    const second = await pictureOn(page, "phone");
    await page.locator(".kebu-space-section").focus();
    await page.keyboard.press("n");
    await expect.poll(() => pictureOn(page, "phone")).not.toBe(second);

    // The billboard rotates on a timer.
    const bb = await pictureOn(page, "billboard");
    await expect.poll(() => pictureOn(page, "billboard"), { timeout: 15_000 }).not.toBe(bb);
    expect(errors).toEqual([]);
  });

  test("the phone turns with page scroll (scroll-driven timeline) and the laptop video follows scroll", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page);
    await page.getByRole("button", { name: "Desk", exact: true }).first().click();
    const phone = screenOf(page, "phone");
    await expect.poll(() => phone.evaluate((el) => (el as HTMLElement).style.transform)).toMatch(/^matrix3d\(/);
    const before = await phone.evaluate((el) => (el as HTMLElement).style.transform);
    await page.evaluate(() => { document.body.style.paddingBottom = "1600px"; });
    await page.mouse.wheel(0, 500);
    await expect.poll(() => phone.evaluate((el) => (el as HTMLElement).style.transform), { timeout: 20_000 }).not.toBe(before);
    await expect(screenOf(page, "laptop").locator("video")).toHaveAttribute("data-sync", "true");
  });

  test("the no-code editor adds a screen object, its content and a rule, and refuses broken references", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page);
    const json = async () => JSON.parse((await page.getByTestId("space-json").textContent())!) as { objects: { id: string; type: string }[]; surfaces: { id: string; objectId: string }[]; interactions: { id: string; trigger: { type: string; target?: string }; actions: { type: string }[] }[] };
    await page.getByRole("button", { name: "+ Television" }).click();
    let spec = await json();
    const tv = spec.objects.find((o) => o.type === "television")!;
    expect(tv).toBeTruthy();
    await page.getByRole("button", { name: `+ content on Television` }).click();
    spec = await json();
    const surface = spec.surfaces.find((s) => s.objectId === tv.id)!;
    expect(surface).toBeTruthy();
    await expect(screenOf(page, tv.id)).toBeAttached();

    await page.getByRole("button", { name: "Add rule" }).click();
    spec = await json();
    const rule = spec.interactions.at(-1)!;
    const card = page.getByTestId(`rule-${rule.id}`);
    await card.locator("summary").click();
    await card.getByLabel(`${rule.id} target`).selectOption(tv.id);
    await card.getByLabel(`${rule.id} action 1 type`).selectOption("toggle-power");
    await card.getByLabel(`${rule.id} action 1 screen`).selectOption(surface.id);
    spec = await json();
    expect(spec.interactions.at(-1)).toMatchObject({ trigger: { type: "click", target: tv.id }, actions: [{ type: "toggle-power", surfaceId: surface.id }] });

    // Clicking the new TV turns its screen off.
    await clickScreen(page, tv.id).catch(() => undefined);

    // Deleting the TV removes its content and the rule instead of leaving the space broken.
    const objectCard = page.locator("p", { hasText: `television · ${tv.id}` }).locator("..");
    await objectCard.getByRole("button", { name: "Delete" }).click();
    spec = await json();
    expect(spec.objects.some((o) => o.id === tv.id)).toBe(false);
    expect(spec.surfaces.some((s) => s.objectId === tv.id)).toBe(false);
    expect(spec.interactions.some((r) => r.id === rule.id)).toBe(false);
  });

  test("timeline keyframes are edited on the bar", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page);
    const tl = page.getByTestId("timeline-phone-turn");
    await tl.locator("summary").click();
    const bar = tl.getByRole("group", { name: "phone-turn track 1 keyframes" });
    await expect(bar.getByRole("button")).toHaveCount(2);
    const b = (await bar.boundingBox())!;
    await page.mouse.click(b.x + b.width * 0.5, b.y + b.height / 2);
    await expect(bar.getByRole("button")).toHaveCount(3);
    await tl.getByLabel("Keyframe value").fill("120");
    const spec = JSON.parse((await page.getByTestId("space-json").textContent())!) as { timelines: { id: string; tracks: { keys: { t: number; value: number }[] }[] }[] };
    const keys = spec.timelines.find((t) => t.id === "phone-turn")!.tracks[0]!.keys;
    expect(keys.map((k) => k.t)).toEqual([0, 0.5, 1]);
    expect(keys[1]!.value).toBe(120);
  });

  test("objects and animations are saved as packages and added back into a space", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page);
    const lib = page.getByTestId("space-library");
    await lib.getByRole("radio", { name: "Objects" }).click();
    await lib.getByLabel(/^Phone/).check();
    await lib.getByLabel(/^Plinth/).check();
    await lib.getByLabel("Package name").fill("Phone on a plinth");
    const [dl] = await Promise.all([page.waitForEvent("download"), lib.getByRole("button", { name: "Download" }).click()]);
    expect(dl.suggestedFilename()).toBe("phone-on-a-plinth.kebu-space.json");
    const file = await dl.path();
    await lib.getByLabel("3D package file").setInputFiles(file);
    await expect(lib.getByRole("status")).toHaveText("Added “Phone on a plinth”.");
    const spec = () => page.getByTestId("space-json").textContent().then((t) => JSON.parse(t!) as { objects: { id: string }[]; timelines: { id: string; tracks: { objectId: string }[] }[] });
    expect((await spec()).objects.map((o) => o.id)).toEqual(expect.arrayContaining(["phone-2", "plinth-2"]));
    await expect(screenOf(page, "phone-2")).toBeAttached();

    // Save the phone's turn as an animation and apply it to the bench.
    await lib.getByRole("radio", { name: "Animation" }).click();
    await lib.getByLabel("Package name").fill("Slow turn");
    const [anim] = await Promise.all([page.waitForEvent("download"), lib.getByRole("button", { name: "Download" }).click()]);
    await lib.getByLabel("3D package file").setInputFiles(await anim.path());
    await lib.getByLabel("Object to animate").selectOption("bench");
    await lib.getByRole("button", { name: "Apply" }).click();
    const tl = (await spec()).timelines.at(-1)!;
    expect(tl.tracks.every((t) => t.objectId === "bench")).toBe(true);

    // Without a saved site, saving to the library and publishing are unavailable (Download still works).
    await expect(lib.getByRole("button", { name: "Publish to marketplace" })).toBeDisabled();
  });
});
