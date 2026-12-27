/**
 * K-Direction cabin in Chrome via the dev-only fixture (kd-fixture): the
 * original 3D aircraft (default) and the Lite view of stills rendered from it.
 * Skips where the fixture isn't served; this is not a hosted pass.
 */
import { test, expect, type Page } from "playwright/test";
import { registrationConfirmationCode, registrationSeat } from "@/lib/create/space-registration";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const FIXTURE = `${BASE_URL}/create/demo/kd-fixture`;

/** Registers for the real boarding pass (ledger D26/D27/D34) and returns the exact seat/code it must show, computed the same way the app does — never hand-guessed. */
async function registerForBoardingPass(page: Page, name: string) {
  await page.getByTestId("registration-name").fill(name);
  await page.getByTestId("registration-submit").click();
  return { seat: registrationSeat({ name }), code: registrationConfirmationCode({ name }) };
}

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
      // The boarding pass is a real, per-visitor generated document now
      // (ledger D26/D27/D34), not a static "May Lècor, 1A" copy: a real
      // registration step appears first, and the generated pass echoes
      // back exactly what was typed in.
      await expect(page.getByRole("complementary", { name: "Register for your boarding pass" })).toBeVisible();
      const { seat: seatCode } = await registerForBoardingPass(page, "Fatou Sow");
      await expect(page.getByRole("complementary", { name: "Boarding pass: Fatou Sow, KD001" })).toContainText(seatCode);
      // The 3D hotspot itself labels a fixed physical seat in the scene
      // (May Lècor's own seat in the cabin's narrative) — unrelated to,
      // and correctly unaffected by, the visitor's own generated pass.
      const hotspot = page.locator(".kebu-space-spot[title='Seat 1A: May Lècor']");
      await expect(hotspot).toHaveAttribute("data-visible", "true");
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
      expect(await still.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
      // A real registration step now gates the pass (ledger D26/D27/D34)
      // instead of a static "May Lècor" copy — register, then the
      // generated pass carries the real submitted name and flight number.
      await expect(page.getByRole("complementary", { name: "Register for your boarding pass" })).toBeVisible();
      await registerForBoardingPass(page, "Khadija Ba");
      const pass = page.getByRole("complementary", { name: "Boarding pass: Khadija Ba, KD001" });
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

  test("reduced motion: no fly-through animation, every stop still reachable", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await board(page);
    expect(await page.getByTestId("kd-world").evaluate((el) => getComputedStyle(el).transitionDuration)).toBe("0s");
    await page.getByRole("navigation", { name: "Cabin destinations" }).getByRole("button", { name: "Contact" }).click();
    await expect(page.getByRole("link", { name: /Contact the team/ })).toBeVisible();
  });

  test("the boarding pass is a real, per-visitor generated document (ledger D26/D27/D34) — not static copy shared by everyone", async ({ page }) => {
    await board(page);
    const nav = page.getByRole("navigation", { name: "Cabin destinations" });
    await nav.getByRole("button", { name: "Artists" }).click();

    // First visitor: registers, gets a real pass that echoes their own name.
    await expect(page.getByRole("complementary", { name: "Register for your boarding pass" })).toBeVisible();
    const first = await registerForBoardingPass(page, "Amina Diallo");
    await expect(page.getByRole("complementary", { name: "Boarding pass: Amina Diallo, KD001" })).toContainText(first.seat);

    // Leaving and returning to "Artists" in the SAME visit shows the
    // already-generated pass again — it does not re-ask for registration.
    await nav.getByRole("button", { name: "Cabin" }).click();
    await expect(page.getByRole("complementary")).toHaveCount(0);
    await nav.getByRole("button", { name: "Artists" }).click();
    await expect(page.getByRole("complementary", { name: "Boarding pass: Amina Diallo, KD001" })).toContainText(first.seat);

    // Closing the dialog and re-entering starts a genuinely new visitor —
    // the old registration is gone and the form appears again.
    await page.getByRole("button", { name: "Exit ✕" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await page.getByRole("button", { name: /Enter the cabin/ }).click();
    await nav.getByRole("button", { name: "Artists" }).click();
    await expect(page.getByRole("complementary", { name: "Register for your boarding pass" })).toBeVisible();

    // The second visitor gets their own, genuinely different pass.
    const second = await registerForBoardingPass(page, "Omar Ndiaye");
    await expect(page.getByRole("complementary", { name: "Boarding pass: Omar Ndiaye, KD001" })).toContainText(second.seat);
    expect(second.code).not.toBe(first.code);
  });
});

test("a passenger can retrieve a saved registration after reload and download a PDF", async ({ page }) => {
  await board(page);
  const artists = page.getByRole("navigation", { name: "Cabin destinations" }).getByRole("button", { name: "Artists" });
  await artists.click();
  const { code } = await registerForBoardingPass(page, "Aïssatou Diop");
  const pass = page.getByRole("complementary", { name: "Boarding pass: Aïssatou Diop, KD001" });
  await expect(pass).toContainText(code);
  await board(page);
  await artists.click();
  await expect(pass).toHaveCount(0);
  await page.getByRole("button", { name: "Reopen last pass" }).click();
  await expect(pass).toContainText(code);
  const link = pass.getByRole("link", { name: "Verify virtual registration" });
  await expect(link.locator("canvas")).toBeVisible();
  const url = new URL((await link.getAttribute("href"))!);
  expect(url.origin).toBe(new URL(BASE_URL).origin);
  expect(url.searchParams.get("verify")).toMatch(/^[0-9a-f-]{36}$/);
  const scan = await page.request.get(url.href);
  expect(scan.status()).toBe(200);
  expect(await scan.text()).not.toContain("Diop");
  const download = page.waitForEvent("download");
  await pass.getByRole("button", { name: "Download PDF" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("KD001-" + code + ".pdf");
  const { PDFDocument } = await import("pdf-lib");
  const { readFile } = await import("node:fs/promises");
  const pdf = await PDFDocument.load(await readFile(await file.path()));
  expect(pdf.getPageCount()).toBe(1);
  expect(pdf.getTitle()).toContain(code);
});

test("public pass details cannot retrieve a saved registration or overwrite an existing receipt", async ({ request }) => {
  const receipt = crypto.randomUUID();
  const submit = (data: object) => request.post(BASE_URL + "/api/create/registrations", { data: { event: "kd001", ...data } });
  const answers = { name: "Amina Diop" };
  for (let attempt = 0; attempt < 2; attempt++) expect((await submit({ receipt, answers })).status()).toBe(200);
  expect((await submit({ answers })).status()).toBe(400);
  expect((await submit({ receipt: registrationConfirmationCode(answers) })).status()).toBe(400);
  expect((await submit({ receipt: crypto.randomUUID() })).status()).toBe(404);
  expect((await submit({ receipt, answers: { name: "Someone else" } })).status()).toBe(409);
  expect(await (await submit({ receipt })).json()).toEqual(answers);
});
