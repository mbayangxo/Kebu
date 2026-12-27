/**
 * Builder "3D space" block + inspector in Chrome via the dev-only space-fixture
 * (same components Builder mounts; no DB). Covers authoring a space without
 * code: layout and light edits re-render, "Use this view" saves a camera,
 * GLB/JSON export, presets, and the text fallback.
 */
import { test, expect, type Page } from "playwright/test";
import { objectPoseAtTime } from "@/lib/create/immersive-space";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const FIXTURE = `${BASE_URL}/create/demo/space-fixture`;

async function served() {
  try {
    const res = await fetch(FIXTURE, { signal: AbortSignal.timeout(20000), redirect: "manual" });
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

  test("an animated object actually moves in the live scene, and Stop removes it again", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await ready(page);
    await page.waitForTimeout(500);

    await page.getByRole("button", { name: "+ box" }).click();
    await expect.poll(async () => (await json(page)).objects.length).toBe(1);

    const spin = page.getByTestId("space-inspector").getByRole("button", { name: "Spin" });
    await spin.click();
    const saved = await json(page);
    expect(saved.objects[0].animation).toEqual([
      { timeMs: 0, rotationY: 0, easing: "linear" },
      { timeMs: 4000, rotationY: 360, easing: "linear" },
    ]);

    // Hold the camera still (no chapter change) and sample the same still frame
    // twice, far enough apart to land on a different point of the spin — the
    // only thing that can change the pixels here is the animated object itself.
    await page.waitForTimeout(600);
    const first = await shot(page);
    await page.waitForTimeout(900);
    const second = await shot(page);
    expect(Buffer.compare(first, second)).not.toBe(0);

    await page.getByTestId("space-inspector").getByRole("button", { name: "Stop" }).click();
    await expect.poll(async () => (await json(page)).objects[0].animation).toBeUndefined();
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
    });
  }

  test("an author's own uploaded 3D model can be placed in the space and actually loads, with no console warning", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const warnings: string[] = [];
    page.on("console", (m) => { if (m.type() === "warning" && m.text().includes("immersive-space")) warnings.push(m.text()); });
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await ready(page);
    await page.waitForTimeout(500);

    // A relative, same-origin path — exactly what the schema's "https:// or
    // /path" rule allows besides an absolute https:// link, and the same
    // convention `model-fixture`'s own page already uses for this file.
    const url = "/demo/3d/textured-box.glb";
    await page.getByLabel("New model URL").fill(url);
    await page.getByLabel("New model URL").press("Enter");
    const saved = await json(page);
    expect(saved.objects).toHaveLength(1);
    expect(saved.objects[0]).toMatchObject({ type: "model", modelUrl: url, scale: 1 });
    // The input clears itself once accepted, confirming the add actually
    // went through rather than silently failing validation.
    await expect(page.getByLabel("New model URL")).toHaveValue("");

    // Give the real (small, locally-served) GLB time to fetch, parse and
    // mount before checking for the failure warning this same mechanism
    // would raise — a real network fetch, not a mock.
    await page.waitForTimeout(2000);
    expect(warnings).toEqual([]);

    // Per-object controls switch to the model's own fields (URL + size),
    // not the generic Material picker every other object type gets.
    const panel = page.getByTestId("space-inspector");
    await expect(panel.getByLabel("model-1 model URL")).toHaveValue(url);
    await expect(panel.getByLabel("model-1 scale")).toHaveValue("1");
  });

  test("a broken model URL fails honestly: a visible placeholder, a console warning, and the rest of the space keeps working", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const warnings: string[] = [];
    page.on("console", (m) => { if (m.type() === "warning" && m.text().includes("immersive-space")) warnings.push(m.text()); });
    const url = "/demo/3d/textured-box.glb";
    await page.route("**/demo/3d/textured-box.glb", (route) => route.fulfill({ status: 404, body: "" }));
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await ready(page);
    await page.waitForTimeout(500);

    await page.getByLabel("New model URL").fill(url);
    await page.getByLabel("New model URL").press("Enter");
    await expect.poll(async () => (await json(page)).objects.length).toBe(1);

    await expect.poll(() => warnings.length, { timeout: 15_000 }).toBeGreaterThan(0);
    expect(warnings[0]).toContain("could not be loaded");
    // The failure is contained to the one broken object — the rest of the
    // space (its chapters) is still fully usable, not crashed.
    await expect(page.getByRole("navigation", { name: /stops/ }).getByRole("button")).toHaveCount(5);
  });

  test("material edits: a model's own named material can be tinted, and Reset removes the edit again — a real pixel change, not just saved JSON", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await ready(page);
    await page.waitForTimeout(500);

    // textured-box.glb's one real material is named "Checker" (confirmed by
    // reading the file's own glTF JSON chunk, not guessed) — a 1m cube at
    // the cabin's centre floor, squarely in the default "Cabin" camera's view.
    await page.getByLabel("New model URL").fill("/demo/3d/textured-box.glb");
    await page.getByLabel("New model URL").press("Enter");
    await page.waitForTimeout(2000);
    const panel = page.getByTestId("space-inspector");

    // Before reading material names, there is nothing to edit yet — the
    // button is the real gate, not a fixed list baked into the editor.
    await expect(panel.getByLabel(/Checker colour/)).toHaveCount(0);
    await panel.getByRole("button", { name: "Read material, part & animation names" }).click();
    await expect(panel.getByLabel("model-1 Checker colour")).toBeVisible();

    const stage = page.getByTestId("space-stage").locator("canvas");
    // Sampled empirically against this exact fixture/camera: a point on the
    // cube's lit, checker-textured face that is neither background nor an
    // edge pixel, so a tint multiply is unambiguous either way.
    const point = { x: 450, y: 420 };
    const sample = async () => {
      const buf = await stage.screenshot();
      const sharp = (await import("sharp")).default;
      const { data, info } = await sharp(buf).raw().toBuffer({ resolveWithObject: true });
      const i = (point.y * info.width + point.x) * info.channels;
      return { r: data[i]!, g: data[i + 1]!, b: data[i + 2]! };
    };
    const before = await sample();

    await panel.getByLabel("model-1 Checker colour").evaluate((el: HTMLInputElement, value: string) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
      setter.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }, "#00ff00");
    await expect.poll(async () => (await json(page)).objects[0].materialOverrides).toEqual({ Checker: { color: "#00ff00" } });
    await page.waitForTimeout(1200);
    const tinted = await sample();

    // A pure-green tint multiplies the material's own colour against the
    // texture: red and blue are forced toward zero everywhere on this
    // material regardless of what the checker texture itself looks like,
    // while green survives — a real, texture-independent signature of the
    // override actually reaching the render, not just the saved JSON.
    expect(tinted.r).toBeLessThan(before.r);
    expect(tinted.b).toBeLessThan(before.b);
    expect(tinted.g).toBeGreaterThan(tinted.r);
    expect(tinted.g).toBeGreaterThan(tinted.b);

    await panel.getByLabel("Reset Checker").click();
    await expect.poll(async () => (await json(page)).objects[0].materialOverrides).toBeUndefined();
    await page.waitForTimeout(1200);
    const reset = await sample();
    // Back to (approximately) the original, untinted appearance — Reset
    // actually restores the file's own material, not just clears the field.
    expect(Math.abs(reset.r - before.r)).toBeLessThan(25);
    expect(Math.abs(reset.g - before.g)).toBeLessThan(25);
    expect(Math.abs(reset.b - before.b)).toBeLessThan(25);
  });

  test("part-level hide/show: an imported model's own named parts can be hidden independently, and each is a real pixel change", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await ready(page);
    await page.waitForTimeout(500);

    // two-part-box.glb (a generated fixture committed for this test) is two
    // stacked boxes, each its own named node — "Base" (blue, lower) and
    // "Lid" (orange, upper) — so hiding either leaves an unambiguous gap,
    // confirmed by reading the file's own glTF JSON, not guessed.
    await page.getByLabel("New model URL").fill("/demo/3d/two-part-box.glb");
    await page.getByLabel("New model URL").press("Enter");
    await page.waitForTimeout(2000);
    const panel = page.getByTestId("space-inspector");

    // Before reading the model's own details, there is nothing to toggle —
    // the button is the real gate, not a fixed list baked into the editor.
    await expect(panel.getByLabel("Show Lid")).toHaveCount(0);
    await panel.getByRole("button", { name: "Read material, part & animation names" }).click();
    await expect(panel.getByLabel("Show Base")).toBeVisible();
    await expect(panel.getByLabel("Show Lid")).toBeVisible();
    // Both parts start shown — nothing hidden until the author acts.
    await expect(panel.getByLabel("Show Base")).toBeChecked();
    await expect(panel.getByLabel("Show Lid")).toBeChecked();

    const stage = page.getByTestId("space-stage").locator("canvas");
    const sample = async (x: number, y: number) => {
      const buf = await stage.screenshot();
      const sharp = (await import("sharp")).default;
      const { data, info } = await sharp(buf).raw().toBuffer({ resolveWithObject: true });
      const i = (y * info.width + x) * info.channels;
      return { r: data[i]!, g: data[i + 1]!, b: data[i + 2]! };
    };
    // Sampled empirically against this exact fixture/camera: one point that
    // is genuinely part of "Lid" (hiding Lid changes it sharply, hiding
    // Base alone does not move it at all) and one genuinely part of "Base"
    // (the reverse) — not just "the model moved" but the two parts toggle
    // independently of one another.
    const lidPoint = { x: 424, y: 398 };
    const basePoint = { x: 472, y: 466 };
    const bothShown = { lid: await sample(lidPoint.x, lidPoint.y), base: await sample(basePoint.x, basePoint.y) };

    await panel.getByLabel("Show Lid").uncheck();
    await expect.poll(async () => (await json(page)).objects[0].hiddenParts).toEqual(["Lid"]);
    await page.waitForTimeout(1200);
    const lidHidden = { lid: await sample(lidPoint.x, lidPoint.y), base: await sample(basePoint.x, basePoint.y) };
    // Lid's own point darkens sharply (it is genuinely gone, revealing the
    // dim cabin behind it) while Base's own point is untouched.
    expect(bothShown.lid.r - lidHidden.lid.r).toBeGreaterThan(100);
    expect(Math.abs(bothShown.base.b - lidHidden.base.b)).toBeLessThan(10);

    await panel.getByLabel("Show Lid").check();
    await panel.getByLabel("Show Base").uncheck();
    await expect.poll(async () => (await json(page)).objects[0].hiddenParts).toEqual(["Base"]);
    await page.waitForTimeout(1200);
    const baseHidden = { lid: await sample(lidPoint.x, lidPoint.y), base: await sample(basePoint.x, basePoint.y) };
    // Base's own point loses its blue (it is genuinely gone) while Lid's
    // own point — rechecked, so it should be exactly back — is untouched.
    expect(bothShown.base.b - baseHidden.base.b).toBeGreaterThan(40);
    expect(Math.abs(bothShown.lid.r - baseHidden.lid.r)).toBeLessThan(10);

    await panel.getByLabel("Show Base").check();
    await expect.poll(async () => (await json(page)).objects[0].hiddenParts).toBeUndefined();
  });

  test("real geometry/vertex editing: selecting one of a model's own vertices, moving it with Apply, and Undo are all genuine, part-scoped reshapes of the mesh", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await ready(page);
    await page.waitForTimeout(500);

    // two-part-box.glb's two boxes are geometrically identical (same local
    // vertex coordinates, just differently positioned by their own node
    // transform) — the real case `vertexEdits`' part-scoped key exists to
    // handle: without it, moving one box's corner would silently also move
    // the other box's matching corner.
    await page.getByLabel("New model URL").fill("/demo/3d/two-part-box.glb");
    await page.getByLabel("New model URL").press("Enter");
    await page.waitForTimeout(2000);
    const panel = page.getByTestId("space-inspector");
    const stage = page.getByTestId("space-stage").locator("canvas");

    // A real baseline: the model present and UN-edited (comparing against
    // a screenshot taken before the model even existed would show "a model
    // appeared", not "this vertex moved" — a mistake worth guarding against
    // explicitly, not just avoiding by accident).
    const sample = async (x: number, y: number) => {
      const buf = await stage.screenshot();
      const sharp = (await import("sharp")).default;
      const { data, info } = await sharp(buf).raw().toBuffer({ resolveWithObject: true });
      const i = (y * info.width + x) * info.channels;
      return { r: data[i]!, g: data[i + 1]!, b: data[i + 2]! };
    };
    const point = { x: 474, y: 440 };
    const before = await sample(point.x, point.y);

    // Before "Load vertices", there is nothing to pick — the button is the
    // real gate, not a fixed list baked into the editor.
    await expect(page.getByTestId("vertex-edit-canvas")).toHaveCount(0);
    await panel.getByRole("button", { name: "Load vertices" }).click();
    await page.waitForTimeout(1500);
    const vcanvas = page.getByTestId("vertex-edit-canvas");
    await expect(vcanvas).toBeVisible();
    const vbox = (await vcanvas.boundingBox())!;

    // Sampled empirically against this exact fixture/camera: this point in
    // the editor's own mini-view genuinely selects a real vertex of
    // "Base" (not "Lid", which happens to share the identical local
    // coordinates) — read back from the UI's own selection label, not
    // assumed.
    await page.mouse.click(vbox.x + 144, vbox.y + 152);
    await expect(page.getByText(/Selected vertex at Base::/)).toBeVisible();

    await page.getByLabel("Vertex move y").fill("1");
    await panel.getByRole("button", { name: "Apply move" }).click();
    const saved = await json(page);
    expect(saved.objects[0].vertexEdits).toEqual({ "Base::0.3000,0.2000,0.3000": [0, 1, 0] });
    await page.waitForTimeout(1500);
    const moved = await sample(point.x, point.y);

    // The corner now reaches 1m higher — a real, large reshape, not a
    // cosmetic change. This point goes from the shadowed cabin interior
    // behind the box to the box's own (lighter) material colour.
    expect(moved.b - before.b).toBeGreaterThan(60);

    await panel.getByRole("button", { name: "Undo" }).click();
    await expect.poll(async () => (await json(page)).objects[0].vertexEdits).toBeUndefined();
    await page.waitForTimeout(1500);
    const undone = await sample(point.x, point.y);
    // Undo is a REAL geometry revert, verified on the actual rendered
    // frame — not just that the saved field was cleared.
    expect(Math.abs(undone.r - before.r)).toBeLessThan(10);
    expect(Math.abs(undone.g - before.g)).toBeLessThan(10);
    expect(Math.abs(undone.b - before.b)).toBeLessThan(10);
  });

  test("rigged (skinned-mesh) playback: a real GLB skeleton animation plays, and only when a clip is actually selected", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await ready(page);
    await page.waitForTimeout(500);

    // rigged-flag.glb (a generated fixture committed for this test) is a
    // real 2-bone skinned mesh with a real glTF animation clip named
    // "Wave" that swings its tip bone — confirmed by reading the file's
    // own glTF JSON (a real skin + a real animation channel), not assumed.
    await page.getByLabel("New model URL").fill("/demo/3d/rigged-flag.glb");
    await page.getByLabel("New model URL").press("Enter");
    await page.waitForTimeout(2000);
    const panel = page.getByTestId("space-inspector");
    const stage = page.getByTestId("space-stage").locator("canvas");
    const sample = async () => {
      const buf = await stage.screenshot();
      const sharp = (await import("sharp")).default;
      return sharp(buf).raw().toBuffer({ resolveWithObject: true });
    };
    // Scoped tightly to the flag's own on-screen footprint (located
    // empirically, by diffing a before/after-model-added screenshot pair
    // against this exact fixture/camera/viewport — the strongest, most
    // concentrated pixel differences cluster around x:450-456, y:464-474).
    // A wider or whole-canvas scan picks up the sky texture drifting
    // elsewhere in frame, which is continuous and unrelated to the rig, and
    // would false-positive on ambient motion the model never caused.
    const diffCount = (a: { data: Buffer; info: { width: number; channels: number } }, b: { data: Buffer }) => {
      let n = 0;
      for (let y = 450; y < 480; y++) {
        for (let x = 430; x < 470; x++) {
          const i = (y * a.info.width + x) * a.info.channels;
          let d = 0;
          for (let c = 0; c < 3; c++) d += Math.abs(a.data[i + c]! - b.data[i + c]!);
          if (d > 30) n++;
        }
      }
      return n;
    };

    // Negative control FIRST: before any clip is selected, two captures
    // taken apart in time must NOT show the rig moving (nothing to
    // misattribute an unrelated ambient change in the scene to "the rig").
    const before1 = await sample();
    await page.waitForTimeout(600);
    const before2 = await sample();
    expect(diffCount(before1, before2)).toBeLessThan(20);

    // Before reading the model's own details, there is no Animation field
    // to select yet — the button is the real gate.
    await expect(page.getByLabel(/animation$/i)).toHaveCount(0);
    await panel.getByRole("button", { name: "Read material, part & animation names" }).click();
    const animationSelect = page.getByLabel("model-1 animation");
    await expect(animationSelect).toBeVisible();
    await expect(animationSelect.locator("option")).toHaveText(["None", "Wave"]);

    await animationSelect.selectOption({ label: "Wave" });
    const saved = await json(page);
    expect(saved.objects[0].animationClip).toBe(0);
    await page.waitForTimeout(300);

    // Positive case: with "Wave" actually selected, the rig genuinely
    // moves. A single pair of captures 600ms apart can land on two points
    // in the clip's own 1s cycle that happen to be close in angle (verified
    // empirically: an isolated pair occasionally measured well under 200),
    // so this samples several frames across time and takes the largest
    // consecutive-pair diff — real playback always produces at least one
    // big jump somewhere in that window, where a frozen rig never does.
    // A real, if rare, flake was caught by this exact test's own
    // regression run during a later batch (113 vs a 120 threshold, using 5
    // samples/400ms): the clip's 3-keyframe linear swing has constant
    // angular velocity within each half, but a 0.4s-apart pair that happens
    // to straddle the swing's own direction-reversal point (t=0.5 or the
    // loop seam) partially cancels out, so an unlucky wall-clock phase
    // offset can make EVERY consecutive pair in a short window land near a
    // reversal at once. Fixed by widening to 8 samples/300ms (covering
    // ~2.1s, more than two full cycles, so some pair is virtually certain
    // to miss every reversal) and lowering the bar to 80 — still nowhere
    // near the negative control's ~0, with real margin below it.
    const frames: Awaited<ReturnType<typeof sample>>[] = [];
    for (let i = 0; i < 8; i++) {
      frames.push(await sample());
      await page.waitForTimeout(300);
    }
    const playingDiffs = frames.slice(1).map((f, i) => diffCount(frames[i]!, f));
    expect(Math.max(...playingDiffs)).toBeGreaterThan(80);

    // Back to "None" stops it again — not left permanently animating once
    // ever selected.
    await animationSelect.selectOption({ label: "None" });
    await expect.poll(async () => (await json(page)).objects[0].animationClip).toBeUndefined();
  });

  test("rigged playback: a second clip can be blended in by weight, and the whole thing can be paused at an exact point instead of looping", async ({ page }) => {
    // This is the single heaviest animation workload in the file (two
    // clips' bone matrices updated and blended every frame, under this
    // sandbox's software/SwiftShader WebGL rendering — no real GPU). Root-
    // caused a real, repeated "GPU stall due to ReadPixels" driver warning
    // (confirmed via a Playwright trace) on exactly this test: each
    // `locator.screenshot()` forces a synchronous GPU-pipeline readback
    // against a renderer that is simultaneously mid-frame on a genuinely
    // expensive animated scene, and under momentary extra load the stall
    // time compounds across the sampling loop's own repeated screenshots
    // until it can exceed even a generous test timeout — manifesting as
    // whichever Playwright action happens to be in flight at that moment
    // (a screenshot call itself, a checkbox's own stability wait, or, in
    // the worst case, the page looking unresponsive enough to report the
    // element as detached). Mitigated below with fewer, more widely-spaced
    // samples (less cumulative readback pressure) and extra timeout
    // headroom — not by weakening what the test actually verifies.
    test.setTimeout(300_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await ready(page);
    await page.waitForTimeout(500);

    // rigged-flag-2clips.glb (a generated fixture committed for this test)
    // is the same 2-bone rig as rigged-flag.glb, but with TWO real glTF
    // clips — "Wave" (swings the tip around Z) and "Twist" (around X) —
    // confirmed by reading the file's own glTF JSON directly, not assumed.
    // Two genuinely different rotation axes make a blend between them
    // numerically and visually distinguishable from either clip alone,
    // the same reasoning the headless setupModelAnimations unit tests use.
    await page.getByLabel("New model URL").fill("/demo/3d/rigged-flag-2clips.glb");
    await page.getByLabel("New model URL").press("Enter");
    await page.waitForTimeout(2000);
    const panel = page.getByTestId("space-inspector");
    const stage = page.getByTestId("space-stage").locator("canvas");
    const sample = async () => {
      const buf = await stage.screenshot();
      const sharp = (await import("sharp")).default;
      return sharp(buf).raw().toBuffer({ resolveWithObject: true });
    };
    // Same empirically-located region as the single-clip rigging test
    // above — the rig's own on-screen footprint is identical (same
    // geometry, same camera), re-verified directly for this fixture too
    // rather than assumed to carry over.
    const diffCount = (a: { data: Buffer; info: { width: number; channels: number } }, b: { data: Buffer }) => {
      let n = 0;
      for (let y = 450; y < 480; y++) {
        for (let x = 430; x < 470; x++) {
          const i = (y * a.info.width + x) * a.info.channels;
          let d = 0;
          for (let c = 0; c < 3; c++) d += Math.abs(a.data[i + c]! - b.data[i + c]!);
          if (d > 30) n++;
        }
      }
      return n;
    };

    await panel.getByRole("button", { name: "Read material, part & animation names" }).click();
    const animationSelect = page.getByLabel("model-1 animation");
    await expect(animationSelect.locator("option")).toHaveText(["None", "Wave", "Twist"]);

    // The blend section only appears once there's a primary clip AND at
    // least 2 clips to blend between — not a decorative control shown with
    // nothing meaningful to do.
    await expect(page.getByLabel("model-1 blend clip")).toHaveCount(0);
    await animationSelect.selectOption({ label: "Wave" });
    const blendSelect = page.getByLabel("model-1 blend clip");
    await expect(blendSelect).toBeVisible();
    await blendSelect.selectOption({ label: "Twist" });
    const weightInput = page.getByLabel("model-1 blend weight");
    await weightInput.fill("0.5");
    await weightInput.blur();
    const saved = await json(page);
    expect(saved.objects[0].animationBlend).toEqual({ clip: 1, weight: 0.5 });

    // Positive case: with both clips blended and playing, the rig genuinely
    // moves — sampled across several frames and taking the largest
    // consecutive-pair diff (the same reasoning the single-clip rigging
    // test above was fixed with: a periodic swing's own direction-reversal
    // point can make a short window of consecutive pairs all land near it
    // at once, by unlucky wall-clock phase). Two blended clips with
    // different periods and rotation axes already make a simultaneous
    // near-zero-velocity moment on BOTH less likely than the single-clip
    // case, so 6 samples/600ms (rather than 8/300ms) still safely covers
    // more than a full cycle of each while roughly halving the number of
    // screenshot-forced GPU readbacks and giving the renderer real time to
    // drain between them (see the GPU-stall root cause noted above).
    await page.waitForTimeout(500);
    const playingFrames: Awaited<ReturnType<typeof sample>>[] = [];
    for (let i = 0; i < 6; i++) {
      playingFrames.push(await sample());
      await page.waitForTimeout(600);
    }
    const playingDiffs = playingFrames.slice(1).map((f, i) => diffCount(playingFrames[i]!, f));
    expect(Math.max(...playingDiffs)).toBeGreaterThan(80);

    // Pausing at an exact point freezes BOTH blended clips together — a
    // real negative control, not assumed from the checkbox's own label.
    await page.getByLabel("model-1 pause at a point").check();
    await expect.poll(async () => (await json(page)).objects[0].animationScrub).toBe(0);
    await page.waitForTimeout(500);
    const paused1 = await sample();
    await page.waitForTimeout(600);
    const paused2 = await sample();
    expect(diffCount(paused1, paused2)).toBeLessThan(20);

    // Unchecking resumes looping and clears the field again.
    await page.getByLabel("model-1 pause at a point").uncheck();
    await expect.poll(async () => (await json(page)).objects[0].animationScrub).toBeUndefined();
  });

  test("morph targets: a model's own named blend shape genuinely deforms the mesh by weight, and resets cleanly", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await ready(page);
    await page.waitForTimeout(500);

    // morph-box.glb (a generated fixture committed for this test) is a
    // real 0.6m box with a real glTF morph target named "Squish" that
    // halves its own height at full weight — confirmed by reading the
    // file's own glTF JSON directly (a real `targets` array and
    // `extras.targetNames: ["Squish"]`), not assumed.
    await page.getByLabel("New model URL").fill("/demo/3d/morph-box.glb");
    await page.getByLabel("New model URL").press("Enter");
    await page.waitForTimeout(2000);
    const panel = page.getByTestId("space-inspector");
    const stage = page.getByTestId("space-stage").locator("canvas");
    const sample = async () => {
      const buf = await stage.screenshot();
      const sharp = (await import("sharp")).default;
      return sharp(buf).raw().toBuffer({ resolveWithObject: true });
    };
    // Scoped to the box's own upper silhouette, where a height squish
    // actually changes pixels (located empirically: squishing from the
    // top down, floor-anchored, so the box's lower half and everything
    // below it never moves) — confirmed by directly sampling a vertical
    // scan line through the box before/after squishing, not guessed.
    const diffCount = (a: { data: Buffer; info: { width: number; channels: number } }, b: { data: Buffer }) => {
      let n = 0;
      for (let y = 405; y < 490; y++) {
        for (let x = 460; x < 500; x++) {
          const i = (y * a.info.width + x) * a.info.channels;
          let d = 0;
          for (let c = 0; c < 3; c++) d += Math.abs(a.data[i + c]! - b.data[i + c]!);
          if (d > 30) n++;
        }
      }
      return n;
    };

    await panel.getByRole("button", { name: "Read material, part & animation names" }).click();
    const weightSlider = page.getByLabel("model-1 Squish weight");
    await expect(weightSlider).toBeVisible();
    await expect(weightSlider).toHaveValue("0"); // default: unsquished, matching "absent from saved JSON"
    await expect.poll(async () => (await json(page)).objects[0].morphTargets).toBeUndefined();

    // Negative control FIRST: at the default weight, two captures apart in
    // time show the box static — this is a NON-animated, author-set pose,
    // not something that drifts on its own.
    const before1 = await sample();
    await page.waitForTimeout(600);
    const before2 = await sample();
    expect(diffCount(before1, before2)).toBeLessThan(20);

    await weightSlider.fill("1");
    await expect.poll(async () => (await json(page)).objects[0].morphTargets).toEqual({ Squish: 1 });
    await page.waitForTimeout(500);
    const squished = await sample();
    // Genuine, large deformation — not a cosmetic no-op.
    expect(diffCount(before2, squished)).toBeGreaterThan(1000);

    // Resetting the weight to 0 reverts the mesh to its original shape
    // (removes the field from saved JSON, same "0 = default, not stored"
    // convention the inspector's own UI documents) and the rendered pixels
    // genuinely match the pre-squish baseline again, not just the JSON.
    await weightSlider.fill("0");
    await expect.poll(async () => (await json(page)).objects[0].morphTargets).toBeUndefined();
    await page.waitForTimeout(500);
    const reset = await sample();
    expect(diffCount(before2, reset)).toBeLessThan(20);
  });

  test("physics: a box genuinely falls under gravity once enabled, and settles instead of jittering forever", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await ready(page);
    await page.waitForTimeout(500);

    await page.getByRole("button", { name: "+ box" }).click();
    await expect.poll(async () => (await json(page)).objects.length).toBe(1);
    // Raised to 1.4m — well inside this room's own 2m ceiling (the default
    // "aircraft" preset), so it falls a real, visible distance without
    // clipping through the ceiling or camera planes.
    await page.getByLabel("box-1 y").fill("1.4");
    await page.getByLabel("box-1 y").blur();
    await page.waitForTimeout(600);

    const panel = page.getByTestId("space-inspector");
    const stage = page.getByTestId("space-stage").locator("canvas");
    const sample = async () => {
      const buf = await stage.screenshot();
      const sharp = (await import("sharp")).default;
      return sharp(buf).raw().toBuffer({ resolveWithObject: true });
    };
    // Scoped tightly to the raised box's own on-screen silhouette (located
    // empirically against this exact fixture/camera/viewport) — a wider
    // region picks up the cabin's own window/sky view nearby, which drifts
    // continuously regardless of the box and would false-positive on
    // "movement" the box never caused (the same class of mistake caught and
    // fixed during the rigging batch's own test).
    const diffCount = (a: { data: Buffer; info: { width: number; channels: number } }, b: { data: Buffer }) => {
      let n = 0;
      for (let y = 330; y < 350; y++) {
        for (let x = 415; x < 495; x++) {
          const i = (y * a.info.width + x) * a.info.channels;
          let d = 0;
          for (let c = 0; c < 3; c++) d += Math.abs(a.data[i + c]! - b.data[i + c]!);
          if (d > 30) n++;
        }
      }
      return n;
    };

    // Negative control FIRST: before physics is enabled, the box just sits
    // there — two captures apart in time must show it static. (The region's
    // bottom few rows were trimmed out during tuning: they sit right at the
    // box's own silhouette edge, where the camera's residual look-easing
    // right after this dev fixture loads — not this object's own fault —
    // occasionally shifts a handful of boundary pixels by one, found by
    // directly measuring several repeated negative-control runs, not
    // guessed.)
    const before1 = await sample();
    await page.waitForTimeout(600);
    const before2 = await sample();
    expect(diffCount(before1, before2)).toBeLessThan(20);

    await panel.getByLabel("box-1 enable physics").check();
    const saved = await json(page);
    expect(saved.objects[0].physics).toEqual({ mass: 1 });

    // Multiple samples across ~3.2s, not a single before/after pair — real
    // free-fall from 1.4m covers this region's own (small) vertical span
    // within a few hundred milliseconds, so the EARLY frames already show
    // a big difference from the start position, while the LATE frames
    // settle down to near-zero consecutive change (resting on the floor),
    // rather than jittering indefinitely (which would indicate an
    // unresolved/unstable collision, not a real settle).
    const frames: Awaited<ReturnType<typeof sample>>[] = [before2];
    for (let i = 0; i < 8; i++) {
      await page.waitForTimeout(400);
      frames.push(await sample());
    }
    const vsStart = frames.slice(1).map((f) => diffCount(before2, f));
    expect(Math.max(...vsStart)).toBeGreaterThan(500); // it genuinely left where it started
    const lateConsecutive = frames.slice(-3).map((f, i, arr) => (i === 0 ? 0 : diffCount(arr[i - 1]!, f))).slice(1);
    expect(Math.max(...lateConsecutive)).toBeLessThan(200); // settled, not still actively moving

    // Turning physics off again removes the field — an author can undo it.
    await panel.getByLabel("box-1 enable physics").uncheck();
    await expect.poll(async () => (await json(page)).objects[0].physics).toBeUndefined();
  });

  test("manual keyframe editing: an author can build a custom animation from scratch — not only the fixed presets — and a non-preset easing curve genuinely moves the object", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await ready(page);
    await page.waitForTimeout(500);

    await page.getByRole("button", { name: "+ box" }).click();
    await expect.poll(async () => (await json(page)).objects.length).toBe(1);

    const panel = page.getByTestId("space-inspector");
    const addKeyframe = panel.getByRole("button", { name: "Add keyframe" });

    // No animation yet — building from a blank object, not starting from a
    // preset, is itself the thing being proven here.
    await expect.poll(async () => (await json(page)).objects[0].animation).toBeUndefined();

    await addKeyframe.click();
    await addKeyframe.click();
    let saved = await json(page);
    expect(saved.objects[0].animation).toHaveLength(2);
    expect(saved.objects[0].animation[0]).toEqual({ timeMs: 1000, position: [0, 0, 0], rotationY: 0, easing: "linear" });
    expect(saved.objects[0].animation[1]).toEqual({ timeMs: 2000, position: [0, 0, 0], rotationY: 0, easing: "linear" });

    // Edit the second keyframe's turn and easing directly — the field the
    // presets never expose a selector for (they always hardcode their own
    // easing). "smooth" was unreachable from an object keyframe before this
    // batch; selecting it here and seeing it round-trip through the saved
    // JSON is the real proof it's wired, not just present in the dropdown.
    await page.getByLabel("box-1 keyframe 2 turn").fill("90");
    await page.getByLabel("box-1 keyframe 2 turn").blur();
    await page.getByLabel("box-1 keyframe 2 easing").selectOption("smooth");
    saved = await json(page);
    expect(saved.objects[0].animation[1]).toEqual({ timeMs: 2000, position: [0, 0, 0], rotationY: 90, easing: "smooth" });

    // Real visible motion: a 0° → 90° turn over 2s is a large, obvious
    // change to the box's own silhouette, the same whole-canvas comparison
    // the existing "Spin" preset test already relies on for the same reason
    // (unlike the physics/rigging tests above, there's no ambiguous "is it
    // the sky or the object" risk here — the sky doesn't rotate with it).
    await page.waitForTimeout(400);
    const first = await shot(page);
    await page.waitForTimeout(900);
    const second = await shot(page);
    expect(Buffer.compare(first, second)).not.toBe(0);

    // Removing a keyframe shrinks the array; removing the last one clears
    // the field entirely (same "undo back to nothing" convention as Stop).
    await page.getByLabel("Remove keyframe 2").click();
    await expect.poll(async () => (await json(page)).objects[0].animation).toHaveLength(1);
    await page.getByLabel("Remove keyframe 1").click();
    await expect.poll(async () => (await json(page)).objects[0].animation).toBeUndefined();
  });

  test("drag-to-scrub timeline: dragging a keyframe retimes it by pointer, and the scrubber previews the real interpolated pose", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await ready(page);
    await page.waitForTimeout(500);

    await page.getByRole("button", { name: "+ box" }).click();
    await expect.poll(async () => (await json(page)).objects.length).toBe(1);

    const panel = page.getByTestId("space-inspector");
    // "Drift" bakes 3 real keyframes (0 / 1500 / 3000ms) with a distinct
    // middle position — a real starting animation, not a hand-crafted
    // fixture shaped to make the drag math convenient.
    await panel.getByRole("button", { name: "Drift" }).click();
    let saved = await json(page);
    expect(saved.objects[0].animation).toEqual([
      { timeMs: 0, position: [0, 0, 0], easing: "ease_in_out" },
      { timeMs: 1500, position: [0, 0.12, 0], easing: "ease_in_out" },
      { timeMs: 3000, position: [0, 0, 0], easing: "ease_in_out" },
    ]);

    const track = panel.getByTestId("box-1-timeline-track");
    const trackBox = await track.boundingBox();
    if (!trackBox) throw new Error("timeline track has no bounding box");

    // Drag keyframe #2 (authored at 1500ms, 50% along the current 3000ms
    // track) to 80% along the track with a REAL pointer drag (mouse down on
    // the handle, multi-step move, mouse up) — not a direct field edit, the
    // thing a numeric-only editor could never do. 80% of 3000ms is already
    // an exact multiple of the component's own 50ms snap, so the result is
    // deterministic: 2400ms.
    const kf2 = panel.getByLabel("box-1 timeline keyframe 2");
    const kf2Box = await kf2.boundingBox();
    if (!kf2Box) throw new Error("keyframe handle has no bounding box");
    const handleY = kf2Box.y + kf2Box.height / 2;
    await page.mouse.move(kf2Box.x + kf2Box.width / 2, handleY);
    await page.mouse.down();
    await page.mouse.move(trackBox.x + trackBox.width * 0.8, handleY, { steps: 5 });
    await page.mouse.up();
    saved = await json(page);
    expect(saved.objects[0].animation[1].timeMs).toBe(2400);
    // The drag only ever touches timeMs — position and easing are untouched.
    expect(saved.objects[0].animation[1].position).toEqual([0, 0.12, 0]);
    expect(saved.objects[0].animation[1].easing).toBe("ease_in_out");
    // The other two keyframes are completely unaffected by dragging this one.
    expect(saved.objects[0].animation[0]).toEqual({ timeMs: 0, position: [0, 0, 0], easing: "ease_in_out" });
    expect(saved.objects[0].animation[2]).toEqual({ timeMs: 3000, position: [0, 0, 0], easing: "ease_in_out" });

    // Drag the scrubber to 40% along the (still 3000ms) track — 1200ms —
    // and confirm the readout shows the REAL interpolated pose at that
    // exact point, computed independently here with the SAME pure function
    // the component itself calls (objectPoseAtTime), not a value hand-typed
    // to match whatever the UI happens to show.
    const scrubber = panel.getByLabel("box-1 timeline scrubber");
    const scrubBox = await scrubber.boundingBox();
    if (!scrubBox) throw new Error("scrubber has no bounding box");
    const scrubY = scrubBox.y + scrubBox.height / 2;
    await page.mouse.move(scrubBox.x + scrubBox.width / 2, scrubY);
    await page.mouse.down();
    await page.mouse.move(trackBox.x + trackBox.width * 0.4, scrubY, { steps: 5 });
    await page.mouse.up();

    const expectedPose = objectPoseAtTime(saved.objects[0], 1200);
    const text = (await panel.locator("p", { hasText: /^Scrub / }).textContent()) ?? "";
    expect(text).toContain("Scrub 1.20s");
    expect(text).toContain(`x ${expectedPose.position[0].toFixed(2)}`);
    expect(text).toContain(`y ${expectedPose.position[1].toFixed(2)}`);
    expect(text).toContain(`z ${expectedPose.position[2].toFixed(2)}`);
    // A real, non-trivial interpolated value (not 0/0/0, which a broken or
    // always-fallback readout would also happen to show for this object).
    expect(expectedPose.position[1]).toBeGreaterThan(0);

    // Dragging either handle never commits a spurious extra keyframe or
    // touches the animation array's own length.
    expect((await json(page)).objects[0].animation).toHaveLength(3);
  });

  test("positional sound: an object's audio is an editable field, the sound toggle only appears once one exists, and turning it on genuinely plays and resumes a real AudioContext", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    // three.js's AudioListener (and the real AudioContext inside it) is
    // created exactly ONCE, the first time this page builds its 3D scene —
    // not re-created on every edit — so the tracking shim must be in place
    // BEFORE that first build runs, not patched in afterwards.
    await page.addInitScript(() => {
      const w = window as unknown as { __kebuAudioContexts: AudioContext[] };
      w.__kebuAudioContexts = [];
      const Native = window.AudioContext;
      class Tracked extends Native {
        constructor(...args: ConstructorParameters<typeof Native>) {
          super(...args);
          w.__kebuAudioContexts.push(this);
        }
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (window as any).AudioContext = Tracked;
    });
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await ready(page);
    await page.waitForTimeout(500);

    // No sounding object yet: the toggle must not be in the DOM at all (a
    // visitor should never see a sound control for a silent space).
    await expect(page.getByTestId("space-sound-toggle")).toHaveCount(0);

    await page.getByRole("button", { name: "+ box" }).click();
    await expect.poll(async () => (await json(page)).objects.length).toBe(1);

    const panel = page.getByTestId("space-inspector");
    // A tiny, real, self-contained 8kHz mono WAV embedded as a data: URI —
    // genuinely decodable audio, with no network dependency for this test.
    const wav = "data:audio/wav;base64,UklGRsQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YaAAAAAAALsH+w5NFUwaqB0sH8AeahxRGLQS7QtpBJ78CvUk7lroCOR04cbgCeIp5fTpHvBF9/f+uQYQDogUuRlQHRUf6x7VHPQYhhPhDG8Fp/0E9gDvCumC5LDhwODC4aTkO+k770f27f21BSENvRMeGfAc9R4NHzcdkBlSFNENdAaw/gH34e/C6QXl9eHD4IPhKOSI6F7uTPXl/K8ELwzsEn0Y";

    await panel.getByLabel("box-1 enable audio").check();
    await panel.getByLabel("box-1 audio url").fill(wav);
    await panel.getByLabel("box-1 audio url").blur();
    let saved = await json(page);
    // Every default (volume, loop, distances) is a real, editable value —
    // not left undefined because the field was only half-wired.
    expect(saved.objects[0].audio).toEqual({ url: wav, volume: 1, loop: true, refDistance: 2, maxDistance: 30 });

    await panel.getByLabel("box-1 audio volume").fill("0.5");
    saved = await json(page);
    expect(saved.objects[0].audio.volume).toBe(0.5);

    // The toggle now exists (a sounding object was added) and starts off.
    const toggle = page.getByTestId("space-sound-toggle");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");

    // Before any gesture, this page's real AudioContext (created the moment
    // the scene first built, via the init script above) must exist and must
    // NOT be "running" yet — the browser's own autoplay policy, not merely
    // a setting this feature forgot to apply.
    const contextStates = () => page.evaluate(() => (window as unknown as { __kebuAudioContexts?: AudioContext[] }).__kebuAudioContexts?.map((c) => c.state) ?? []);
    await expect.poll(contextStates).not.toHaveLength(0);
    expect(await contextStates()).not.toContain("running");

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    // A real click is a real user gesture (Playwright drives it through the
    // actual input pipeline), so the real AudioContext this feature created
    // genuinely leaves "suspended" — proof the gesture-gated resume() call
    // actually ran, not merely that clicking didn't throw.
    await expect.poll(contextStates, { timeout: 5000 }).toContain("running");

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");

    // Removing audio again removes the field and the toggle disappears.
    await panel.getByLabel("box-1 enable audio").uncheck();
    await expect.poll(async () => (await json(page)).objects[0].audio).toBeUndefined();
    await expect(page.getByTestId("space-sound-toggle")).toHaveCount(0);
  });

  test("particles: an object's emitter is a real editable field, and its particles genuinely, independently move every frame", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await ready(page);
    await page.waitForTimeout(500);

    await page.getByRole("button", { name: "+ box" }).click();
    await expect.poll(async () => (await json(page)).objects.length).toBe(1);

    const panel = page.getByTestId("space-inspector");
    await panel.getByLabel("box-1 enable particles").check();
    let saved = await json(page);
    // Every default is a real, editable value — not left undefined because
    // the field was only half-wired.
    expect(saved.objects[0].particles).toEqual({ count: 40, color: "#ffffff", size: 0.05, speed: 0.6, spreadDeg: 45, lifetimeSeconds: 2.5, gravity: 0.3 });

    // A deliberately small, fast-cycling configuration so this test can
    // observe real, continuous motion without waiting out a long lifetime.
    await panel.getByLabel("box-1 particle count").fill("8");
    await panel.getByLabel("box-1 particle speed").fill("2");
    await panel.getByLabel("box-1 particle lifetime").fill("0.6");
    saved = await json(page);
    expect(saved.objects[0].particles).toMatchObject({ count: 8, speed: 2, lifetimeSeconds: 0.6 });

    // Real introspection of the actual CPU-side particle buffer this frame
    // is feeding the GPU — never a screenshot/pixel readback, so this
    // carries none of this sandbox's documented GPU-stall risk (see the
    // rig-blend flake's own root-cause writeup) regardless of how many
    // samples this test takes.
    const sample = () => page.evaluate(() => (window as unknown as { __kebuSpaceStageDebug?: { particleSample: (id: string) => [number, number, number][] | null } }).__kebuSpaceStageDebug?.particleSample("box-1") ?? null);
    await expect.poll(sample).not.toBeNull();
    const early = (await sample())!;
    expect(early).toHaveLength(8);

    await page.waitForTimeout(400);
    const mid = (await sample())!;
    // Every particle genuinely moved from where it started — real motion,
    // not a static authored pose.
    for (let i = 0; i < 8; i++) expect(mid[i]).not.toEqual(early[i]);
    // Different particles are at genuinely different positions from each
    // other — independently animated, not one shared point rendered 8
    // times.
    const distinct = new Set(mid.map((p) => p.join(",")));
    expect(distinct.size).toBeGreaterThan(1);

    // Past its own 0.6s lifetime, the emitter keeps running — a continuous
    // fountain, still producing real, finite positions, not a one-shot
    // burst that ran out and froze.
    await page.waitForTimeout(700);
    const late = (await sample())!;
    for (const [x, y, z] of late) for (const v of [x, y, z]) expect(Number.isFinite(v)).toBe(true);
    expect(late).not.toEqual(mid);

    // Removing particles again removes the field.
    await panel.getByLabel("box-1 enable particles").uncheck();
    await expect.poll(async () => (await json(page)).objects[0].particles).toBeUndefined();
    await expect.poll(sample).toBeNull();
  });
});
