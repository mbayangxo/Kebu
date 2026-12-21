/**
 * Builder "3D space" block + inspector in Chrome via the dev-only space-fixture
 * (same components Builder mounts; no DB). Covers authoring a space without
 * code: layout and light edits re-render, "Use this view" saves a camera,
 * GLB/JSON export, presets, and the text fallback.
 */
import { test, expect, type Page } from "playwright/test";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const FIXTURE = `${BASE_URL}/create/demo/space-fixture`;

async function served() {
  try {
    const res = await fetch(FIXTURE, { signal: AbortSignal.timeout(8000), redirect: "manual" });
    return res.status === 200 && (await res.text()).includes('data-fixture="space"');
  } catch { return false; }
}
const ready = (page: Page) => expect(page.getByTestId("space-stage")).toHaveAttribute("data-ready", "true", { timeout: 120_000 });
const shot = (page: Page) => page.getByTestId("space-stage").locator("canvas").screenshot();
const json = async (page: Page) => JSON.parse((await page.getByTestId("space-json").textContent()) ?? "{}");

test.describe("Builder 3D space block", () => {
  test.beforeAll(async () => { if (!(await served())) test.skip(true, `space fixture not served at ${BASE_URL}`); });
  test.slow();

  test("authoring: layout, light, camera and chapters are edits, not code", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await ready(page);
    await page.waitForTimeout(800);
    const before = await shot(page);

    // Removing row 3 would orphan the Contact chapter's marker: the edit is refused with a reason.
    await page.getByLabel("Seat rows").fill("2");
    await expect(page.getByTestId("space-inspector").getByRole("alert")).toContainText("console-3d");
    expect((await json(page)).layout.rows).toBe(3);

    await page.getByLabel("Windows per side").fill("8");
    await expect.poll(async () => (await json(page)).layout.windowsPerSide).toBe(8);
    await page.getByTestId("space-inspector").getByLabel("Time of day").selectOption("night");
    await ready(page);
    await page.waitForTimeout(1200);
    expect(Buffer.compare(before, await shot(page))).not.toBe(0);

    await page.getByLabel("Chapter 1 heading").fill("Boarding now");
    await expect(page.locator(".kebu-space-console h3")).toHaveText("Boarding now");

    const cam0 = (await json(page)).stops[0].camera;
    await page.getByRole("button", { name: "Next →" }).focus();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await page.waitForTimeout(1500);
    await page.getByRole("button", { name: /Use this view for “Cabin”/ }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved the camera" })).toBeVisible();
    const cam1 = (await json(page)).stops[0].camera;
    expect(cam1.position).toEqual(cam0.position);
    expect(cam1.target).not.toEqual(cam0.target);

    await page.getByRole("button", { name: "Add chapter" }).click();
    await expect(page.getByRole("navigation", { name: /stops/ }).getByRole("button")).toHaveCount(6);
    await page.getByRole("button", { name: "+ box" }).click();
    await expect.poll(async () => (await json(page)).objects.length).toBe(1);
    expect(errors).toEqual([]);
  });

  test("exports GLB for Blender and JSON; imports JSON back; presets switch the business", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await ready(page);
    const [glb] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download GLB (Blender)" }).click()]);
    expect(glb.suggestedFilename()).toBe("k-direction-kd001-cabin.glb");
    const bytes = await (await import("node:fs/promises")).readFile((await glb.path())!);
    expect(bytes.subarray(0, 4).toString("latin1")).toBe("glTF");
    expect(bytes.length).toBeGreaterThan(50_000);

    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download space (JSON)" }).click()]);
    const saved = JSON.parse(await (await import("node:fs/promises")).readFile((await file.path())!, "utf8"));
    expect(saved.name).toBe("K-Direction KD001 cabin");

    page.once("dialog", (d) => d.accept());
    await page.getByLabel("Space preset").selectOption("restaurant");
    await expect.poll(async () => (await json(page)).layout.kind).toBe("room");
    await ready(page);
    await expect(page.getByRole("navigation", { name: /stops/ }).getByRole("button", { name: "Counter" })).toBeVisible();

    await page.getByLabel("Import space file").setInputFiles({ name: "cabin.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(saved)) });
    await expect.poll(async () => (await json(page)).layout.kind).toBe("aircraft");
    await page.getByLabel("Import space file").setInputFiles({ name: "bad.json", mimeType: "application/json", buffer: Buffer.from("{\"version\":2}") });
    await expect(page.getByTestId("space-inspector").getByRole("alert")).toContainText("version");
    expect((await json(page)).layout.kind).toBe("aircraft");
  });

  test("Ultra renders chapters without starting WebGL", async ({ page }) => {
    await page.goto(FIXTURE + "?mode=ultra");
    await expect(page.getByRole("heading", { name: "Welcome aboard" })).toBeVisible();
    await expect(page.getByTestId("space-stage")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Open 3D view" })).toHaveCount(0);
  });

  test("Studio restores a saved product draft only within its account and workspace", async ({ page }) => {
    async function bench(scope: string) {
      await page.goto(FIXTURE + "?bench=" + scope);
      await page.getByRole("button", { name: /3D product studio/ }).click();
    }

    await bench("personal");
    await page.getByLabel("Brand").fill("Studio draft");
    await page.getByLabel("Surface finish").selectOption("Metal");
    await page.getByLabel("Photo and video format").selectOption("Story · 9:16");
    await page.getByLabel("Rotation", {exact:true}).fill("117");
    await page.getByLabel("Label artwork").setInputFiles("public/templates/maylecor/yaw-laa-taan-cover.png");
    await expect(page.getByRole("button", { name: "Remove artwork" })).toBeVisible();
    await page.getByRole("button", { name: "Save draft on this device" }).click();
    await expect(page.getByRole("status")).toHaveText("Draft saved on this device.");

    for (const scope of ["business", "other-account"]) {
      await bench(scope);
      await page.getByRole("button", { name: "Restore saved draft" }).click();
      await expect(page.getByRole("status")).toContainText("There is no saved draft");
      await expect(page.getByLabel("Brand")).not.toHaveValue("Studio draft");
      await expect(page.getByRole("button", { name: "Remove artwork" })).toHaveCount(0);
    }

    await bench("personal");
    await page.getByRole("button", { name: "Restore saved draft" }).click();
    await expect(page.getByRole("status")).toHaveText("Draft restored.");
    await expect(page.getByRole("button", { name: "Remove artwork" })).toBeVisible();
    await page.getByRole("button", { name: "Remove artwork" }).click();
    await expect(page.getByLabel("Brand")).toHaveValue("Studio draft");
    await expect(page.getByLabel("Surface finish")).toHaveValue("Metal");
    await expect(page.getByLabel("Product preview")).toHaveAttribute("height","1920");
    await expect(page.getByLabel("Rotation", {exact:true})).toHaveValue("117");
  });

  for (const v of [{ w: 820, h: 1180 }, { w: 390, h: 844 }]) {
    test(`chapters, markers and text view at ${v.w}px`, async ({ page }) => {
      await page.setViewportSize({ width: v.w, height: v.h });
      await page.goto(FIXTURE, { waitUntil: "networkidle" });
      await ready(page);
      const nav = page.getByRole("navigation", { name: /stops/ });
      await nav.getByRole("button", { name: "Artists" }).click();
      await expect(page.locator(".kebu-space-console h3")).toHaveText("May Lècor");
      await expect(page.locator(".kebu-space-spot[title='Seat 1A: May Lècor']")).toHaveAttribute("data-visible", "true", { timeout: 20_000 });
      for (const name of ["Cabin", "Contact"]) {
        const box = (await nav.getByRole("button", { name }).boundingBox())!;
        const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.textContent, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
        expect(hit, name).toBe(name);
      }
      await page.getByRole("button", { name: "Text view" }).click();
      await expect(page.getByRole("heading", { name: "Get in touch" })).toBeVisible();
      await expect(page.getByRole("link", { name: /Contact the team/ })).toHaveAttribute("href", "https://www.k-direction.com/contact");
      const reopen = page.getByRole("button", { name: "Open 3D view" });
      await expect(reopen).toBeFocused();
      await reopen.click();
      await ready(page);
      await expect(page.getByRole("button", { name: "Text view" })).toBeFocused();
      await expect(page.locator(".kebu-space-console h3")).toHaveText("May Lècor");
    });
  }
});

test("Studio saves a bouncing object, exports a still and reopens it in Builder", async ({ page }) => {
  test.slow();
  await page.goto(FIXTURE + "?mode=ultra");
  await page.getByRole("button", {name:/3D environment studio/}).click();
  const studio = page.getByRole("complementary", {name:"Environment settings"});
  await studio.getByLabel("Space name").fill("Showroom");
  await studio.getByRole("button", {name:"+ sphere"}).click();
  await studio.getByLabel("Drop onto this position").check();
  await studio.getByLabel("Bounce").fill("0.7");
  await studio.getByLabel("Sun direction (degrees)").fill("54");
  await studio.getByLabel("Sun elevation (degrees)").fill("29");
  await studio.getByLabel("Floor surface").selectOption("terrazzo");
  await studio.getByLabel("Floor metalness").fill("0.2");
  await studio.getByRole("button", {name:"Save to Studio"}).click();
  await expect(studio.getByRole("status")).toContainText("Showroom");
  await ready(page);
  const download = page.waitForEvent("download");
  await page.getByRole("button", {name:"Download camera still (PNG)"}).click();
  expect((await download).suggestedFilename()).toMatch(/^Showroom.*\.png$/);
  await page.getByRole("button", { name: "Record camera" }).click();
  await page.getByRole("button", { name: "Next →" }).click();
  await page.waitForTimeout(2000);
  const clip = page.waitForEvent("download");
  await page.getByRole("button", { name: "Stop and download" }).click();
  const file = await clip;
  expect(file.suggestedFilename()).toMatch(/^Showroom\.(webm|mp4)$/);
  const input = await page.evaluateHandle(() => document.createElement("input"));
  await input.evaluate(el => { el.type = "file"; document.body.appendChild(el); });
  await input.setInputFiles(await file.path());
  const width = await input.evaluate(el => new Promise<number>((resolve, reject) => {
    const video = document.createElement("video");
    video.onloadeddata = () => resolve(video.videoWidth);
    video.onerror = () => reject(new Error("Could not decode camera clip"));
    video.src = URL.createObjectURL(el.files![0]);
  }));
  expect(width).toBeGreaterThan(0);
  await page.reload();
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", {name:"Open Studio draft"}).click();
  await expect(page.getByLabel("Space name")).toHaveValue("Showroom");
  const saved = await json(page);
  expect(saved.objects.at(-1).drop.restitution).toBe(0.7);
  expect(saved.lighting).toMatchObject({sunDirection:54, sunElevation:29});
  expect(saved.materials.floor).toMatchObject({pattern:"terrazzo", metalness:0.2});
});

test("camera paths travel between independent browser contexts through the workspace API", async ({browser}) => {
  test.skip(process.env.KEBU_TEST_SPACE_CLOUD !== "1", "Uses the isolated Supabase API fixture");
  let draft = "";
  let revision = 0;
  async function editor() {
    const page = await browser.newPage({viewport:{width:390,height:844}, hasTouch:true});
    await page.route("**/rest/v1/studio_space_cloud_drafts**", async route => {
      const req = route.request();
      const url = new URL(req.url());
      const headers = {"access-control-allow-origin":"*"};
      if (req.method() === "GET") return route.fulfill({headers,json: [{draft,revision}]});
      if (req.method() === "PATCH" && url.searchParams.get("revision") !== "eq."+revision)
        return route.fulfill({headers,json:[]});
      draft = req.postDataJSON().draft;
      revision++;
      return route.fulfill({headers,json:req.method()==="POST"?{revision}:[{revision}]});
    });
    await page.goto(FIXTURE+"?mode=ultra");
    return page;
  }
  const first = await editor();
  const second = await editor();
  try {
    await first.getByText("Camera path", {exact:true}).first().tap();
    await first.getByRole("button",{name:"Add waypoint"}).first().tap();
    await first.getByLabel("Waypoint 1 position X").fill("2.1");
    await first.getByLabel("Travel time (seconds)").first().fill("3.5");
    await first.getByRole("button",{name:"Save environment to cloud"}).tap();
    await expect(first.getByText("Environment saved to your Kebu workspace.")).toBeVisible();
    second.once("dialog",dialog=>dialog.accept());
    await second.getByRole("button",{name:"Open cloud environment"}).tap();
    await expect(second.getByText("Opened the workspace environment.")).toBeVisible();
    expect((await json(second)).stops[0].waypoints[0].position[0]).toBe(2.1);
    expect((await json(second)).stops[0].flightSeconds).toBe(3.5);
    await second.getByLabel("Space name").fill("New revision");
    await second.getByRole("button",{name:"Save environment to cloud"}).tap();
    await expect.poll(()=>revision).toBe(2);
    await first.getByRole("button",{name:"Save environment to cloud"}).tap();
    await expect(first.getByText(/A cloud draft already exists/)).toBeVisible();
    expect(JSON.parse(draft).name).toBe("New revision");
  } finally {
    await first.close();
    await second.close();
  }
});

test("imported 3D model lands on a raised platform and exports at its contact height", async ({page}) => {
  test.slow();
  await page.route("https://models.example.test/room.glb", route => route.fulfill({
    path:"public/demo/3d/textured-box.glb", contentType:"model/gltf-binary",
    headers:{"access-control-allow-origin":"*"},
  }));
  await page.goto(FIXTURE + "?mode=ultra");
  await page.getByRole("button",{name:"+ box"}).click();
  await page.getByText("Place a 3D model",{exact:true}).click();
  await page.getByLabel("Public GLB link").fill("https://models.example.test/room.glb");
  await page.getByRole("button",{name:"Add model to room"}).click();
  await page.getByLabel("Model height (m)").fill("0.4");
  await page.getByLabel("Drop onto this position").last().check();
  await page.getByLabel(/Land on the first solid/).check();
  const model = (await json(page)).objects.at(-1);
  expect(model.size[1]).toBe(0.4);
  const download = page.waitForEvent("download");
  await page.getByRole("button", {name:"Download GLB (Blender)"}).click();
  const bytes = await (await import("node:fs/promises")).readFile(await (await download).path());
  const gltf = JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString());
  const node = gltf.nodes.find((item:{name:string}) => item.name===model.id);
  expect(node.children.length).toBeGreaterThan(0);
  expect(node.translation?.[1] ?? node.matrix[13]).toBeCloseTo(0.6,2);
});

test("a missing WebGL context leaves chapter links and the retry message accessible", async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      value(this: HTMLCanvasElement, type: string, ...args: unknown[]) {
        return type === "webgl2" ? null : Reflect.apply(original, this, [type, ...args]);
      },
    });
  });
  await page.goto(FIXTURE);
  await page.getByRole("button", { name: "Open 3D view" }).click();
  await expect(page.getByText(/3D is unavailable on this device/)).toBeVisible();
  await expect(page.getByRole("link", { name: /Contact the team/ })).toHaveAttribute("href", "https://www.k-direction.com/contact");
});
