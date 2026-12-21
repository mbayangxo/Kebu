import { test, expect, type BrowserContext, type Page, type APIRequestContext } from "playwright/test";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { documentToRows } from "../../lib/create/kcd-adapter";
import { prepareBuilderTransaction } from "../../lib/create/kcd-write-boundary";
import { validateGlb } from "../../lib/create/glb-validate";
import type { NodeId, Transaction } from "../../lib/creative-core";
import { emptyDocument, node, PAGE_A, uuidFor } from "../creative-core/helpers";

const owner = "33333333-3333-4333-8333-333333333333";
const other = "44444444-4444-4444-8444-444444444444";

async function session(context: BrowserContext, id = owner) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = [
    Buffer.from('{"alg":"none","typ":"JWT"}').toString("base64url"),
    Buffer.from(JSON.stringify({ sub: id, exp })).toString("base64url"),
    "fixture",
  ].join(".");
  await context.addCookies([{
    name: "sb-127-auth-token",
    value: "base64-" + Buffer.from(JSON.stringify({
      access_token: token, refresh_token: "fixture", expires_at: exp, expires_in: 3600, token_type: "bearer",
      user: { id, email: "qa@example.test", app_metadata: {}, user_metadata: {} },
    })).toString("base64url"),
    url: "http://127.0.0.1:38440",
    sameSite: "Lax",
  }]);
}

async function state(request: APIRequestContext) {
  return (await request.get("http://127.0.0.1:38441/__qa/state")).json();
}

async function createDeck(page: Page, request: APIRequestContext): Promise<string> {
  await request.post("http://127.0.0.1:38441/__qa/reset");
  await session(page.context());
  await page.goto("/slides/new");
  await page.waitForURL(/\/slides\/[0-9a-f-]{36}$/, { timeout: 15_000 });
  return page.url().split("/slides/")[1]!;
}

test("adding a text layer, editing it, and autosave survives a reload", async ({ page, request }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const id = await createDeck(page, request);

  await page.getByTestId("add-layer-text").click();
  await page.getByLabel("Layer text").fill("Hello deck");
  await expect(page.getByRole("status")).toHaveText("Saved", { timeout: 10_000 });

  await expect.poll(async () => {
    const data = await state(request);
    const body = data.slideBodies[0];
    return body?.slides?.[0]?.layers?.[0]?.text;
  }, { timeout: 10_000 }).toBe("Hello deck");

  await page.reload();
  await page.waitForURL(new RegExp(id));
  await expect(page.getByLabel("Layer text")).toHaveCount(0); // nothing selected after reload
  await page.getByTestId(/^layer-/).first().click();
  await expect(page.getByLabel("Layer text")).toHaveValue("Hello deck");
  expect(errors).toEqual([]);
});

test("dragging a layer moves it and the new position autosaves", async ({ page, request }) => {
  await createDeck(page, request);
  await page.getByTestId("add-layer-rect").click();

  const handle = page.getByTestId(/^layer-/).first();
  const box = await handle.boundingBox();
  if (!box) throw new Error("layer not rendered");
  const startX = box.x + box.width / 2;
  const startY = box.y + box.height / 2;

  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 120, startY + 60, { steps: 5 });
  await page.mouse.up();

  await expect(page.getByRole("status")).toHaveText("Saved", { timeout: 10_000 });
  // The blank rect layer starts at deckWidth/2 - 180 = 780 (default 1920px deck); a real rightward
  // drag must land strictly to the right of that, not just at some positive x.
  await expect.poll(async () => {
    const data = await request.get("http://127.0.0.1:38441/__qa/state").then((r) => r.json());
    const layer = data.slideBodies[0]?.slides?.[0]?.layers?.[0];
    return layer?.x;
  }, { timeout: 10_000 }).toBeGreaterThan(780);
});

test("Studio exports the saved presentation and rejects an older revision", async ({ page, request }) => {
  await request.post("http://127.0.0.1:38441/__qa/reset");
  await session(page.context());
  await page.goto("/studio");
  await page.getByRole("link", { name: "New presentation" }).click();
  await page.waitForURL(/\/slides\/[0-9a-f-]{36}$/);

  const slideApi = /\/api\/library\/slides\/[0-9a-f-]{36}$/;
  let releaseSave: () => void = () => {};
  const savePaused = new Promise<void>((resolve) => { releaseSave = resolve; });
  await expect(page.getByRole("status")).toHaveText("Saved");
  await page.route(slideApi, async (route) => {
    await savePaused;
    await route.continue();
  }, { times: 1 });
  try {
    const saving = page.waitForRequest((request) => request.method() === "PATCH" && slideApi.test(request.url()));
    await page.getByTestId("add-layer-text").click();
    await page.getByLabel("Layer text").fill("First saved slide");
    await saving;
    await page.getByTestId("add-slide").click();
    await expect(page.getByRole("button", { name: "Export PDF" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Export PPTX" })).toBeDisabled();
  } finally {
    releaseSave();
  }
  await expect(page.getByRole("status")).toHaveText("Saved");

  const pdfPath = await page.getByRole("link", { name: "Export PDF" }).getAttribute("href");
  const pptxPath = await page.getByRole("link", { name: "Export PPTX" }).getAttribute("href");
  if (!pdfPath || !pptxPath) throw new Error("Saved export links are missing");

  const pdf = await page.request.get(pdfPath);
  expect(pdf.status()).toBe(200);
  expect((await PDFDocument.load(await pdf.body())).getPageCount()).toBe(2);

  const pptx = await page.request.get(pptxPath);
  expect(pptx.status()).toBe(200);
  const archive = await JSZip.loadAsync(await pptx.body());
  expect(await archive.file("ppt/slides/slide1.xml")?.async("string")).toContain("First saved slide");
  expect(archive.file("ppt/slides/slide2.xml")).toBeTruthy();

  await page.getByTestId("add-layer-text").click();
  await page.getByLabel("Layer text").fill("Second saved slide");
  await expect(page.getByRole("status")).toHaveText("Saved");
  expect((await page.request.get(pdfPath)).status()).toBe(409);
});

test.describe("touch presentation editing", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("slides, canvas, inspector and downloads fit the phone viewport", async ({ page, request }) => {
    await createDeck(page, request);
    await page.getByTestId("add-layer-text").tap();
    const text = page.getByLabel("Layer text");
    await text.fill("Edited on a phone");
    await expect(page.getByRole("status")).toHaveText("Saved");
    await expect(page.getByTestId(/^layer-/).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Export PDF" })).toBeVisible();
    await page.getByRole("button", { name: "Duplicate slide" }).tap();
    await expect(page.getByTestId("slide-thumb-1")).toHaveAttribute("aria-current", "true");
    await page.getByTestId(/^layer-/).first().tap();
    await expect(text).toHaveValue("Edited on a phone");
    for (const width of [390, 768]) {
      await page.setViewportSize({ width, height: 844 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  });
});

test("present mode enters fullscreen, advances with the keyboard, and exits with Escape", async ({ page, request }) => {
  await createDeck(page, request);
  await page.getByTestId("add-slide").click();
  await expect(page.getByTestId("slide-thumb-1")).toBeVisible();
  await page.getByTestId("slide-thumb-0").click(); // present starts from the active slide

  await page.getByTestId("present-button").click();
  await expect(page.getByTestId("present-overlay")).toBeVisible();
  await expect(page.getByTestId("present-position")).toHaveText("1 / 2");

  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("present-position")).toHaveText("2 / 2");

  await page.keyboard.press("ArrowLeft");
  await expect(page.getByTestId("present-position")).toHaveText("1 / 2");

  await page.keyboard.press("Escape");
  await expect(page.getByTestId("present-overlay")).toHaveCount(0);
});

test("a deck is invisible to a user it was never shared with, enforced by the real API, not just the UI", async ({ page, browser, request }) => {
  const id = await createDeck(page, request);
  const stranger = await browser.newContext();
  try {
    await session(stranger, other);
    const get = await stranger.request.get(`http://127.0.0.1:38440/api/library/slides/${id}`);
    expect(get.status()).toBe(404);
    const patch = await stranger.request.patch(`http://127.0.0.1:38440/api/library/slides/${id}`, { data: { slides: [{ id: "s1", name: "x", backgroundColor: "#fff", layers: [], transitionKind: "cut", transitionDurationMs: 0 }] } });
    expect(patch.status()).toBe(404);
  } finally {
    await stranger.close();
  }
});

test("Product Studio restores editable designs in another browser and rejects a stale cloud save", async ({ page, browser, request }) => {
  await request.post("http://127.0.0.1:38441/__qa/reset");
  await session(page.context());
  const secondDevice = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    await session(secondDevice);
    const phone = await secondDevice.newPage();
    for (const device of [page, phone]) {
      device.on("dialog", (dialog) => dialog.accept());
      await device.goto("http://127.0.0.1:38440/studio");
      await device.getByRole("button", { name: /3D product studio/ }).click();
    }

    await page.getByRole("textbox", { name: "Brand", exact: true }).fill("Campaign packaging");
    await page.getByLabel("Surface finish").selectOption("Metal");
    await page.getByRole("button", { name: "Save draft to cloud" }).click();
    await expect(page.getByText("Draft saved to your Kebu workspace.")).toBeVisible();

    await phone.getByRole("button", { name: "Restore cloud draft" }).tap();
    await expect(phone.getByRole("textbox", { name: "Brand", exact: true })).toHaveValue("Campaign packaging");
    await expect(phone.getByLabel("Surface finish")).toHaveValue("Metal");
    await phone.getByRole("textbox", { name: "Brand", exact: true }).fill("Edited on phone");
    await phone.getByRole("button", { name: "Save draft to cloud" }).tap();
    await expect(phone.getByText("Draft saved to your Kebu workspace.")).toBeVisible();

    const brand = page.getByRole("textbox", { name: "Brand", exact: true });
    await brand.fill("Retain my unsynced edit");
    await page.getByRole("button", { name: "Save draft to cloud" }).click();
    await expect(page.getByText(/A newer cloud draft exists/)).toBeVisible();
    await expect(brand).toHaveValue("Retain my unsynced edit");
    await page.getByRole("button", { name: "Restore cloud draft" }).click();
    await expect(brand).toHaveValue("Edited on phone");
  } finally {
    await secondDevice.close();
  }
});

test("an editable Product Studio draft opens in Builder and exports a model that survives reopening the site draft", async ({ page, request }) => {
  await request.post("http://127.0.0.1:38441/__qa/reset");
  await session(page.context());
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/studio");
  await page.getByRole("button", { name: /3D product studio/ }).click();
  await page.getByRole("textbox", { name: "Brand", exact: true }).fill("Gallery product");
  await page.getByLabel("Surface finish").selectOption("Metal");
  await page.getByLabel("Label artwork", { exact: true }).setInputFiles("public/brand/kebu-mark.png");
  await expect(page.getByRole("button", { name: "Remove artwork", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Save draft to cloud" }).click();
  await expect(page.getByText("Draft saved to your Kebu workspace.")).toBeVisible();

  const projectId = "11111111-1111-4111-8111-111111111111";
  const gallery = uuidFor(1, 0x91) as NodeId;
  const assetUrl = "https://fixtures.example/gallery-product.glb";
  let modelBytes: Buffer | undefined;
  let doc = emptyDocument();
  doc.id = projectId;
  doc.meta.documentSchemaVersion = "kcd-1";
  doc.nodes[gallery] = node({ id: gallery, pageId: PAGE_A, type: "legacy-section:gallery", orderKey: "V", props: { layout: "immersive", items: [{ src: "/brand/kebu-mark.png", alt: "Opening scene" }] } });
  await page.route(`**/api/projects/${projectId}**`, async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path.endsWith("/assets/upload")) {
      const body = req.postDataBuffer();
      if (!body) throw new Error("Expected Studio model upload body");
      const form = await new Request(req.url(), { method: "POST", headers: req.headers(), body: Uint8Array.from(body) }).formData();
      expect(form.get("kind")).toBe("model");
      const file = form.get("file");
      if (!(file instanceof File)) throw new Error("Studio export did not include a model file");
      modelBytes = Buffer.from(await file.arrayBuffer());
      expect(validateGlb(modelBytes).ok).toBe(true);
      return route.fulfill({ json: { url: assetUrl } });
    }
    if (path.endsWith("/operations")) {
      if (req.method() === "GET") return route.fulfill({ json: { document: doc } });
      const change = prepareBuilderTransaction(doc, req.postDataJSON() as Transaction);
      if (!change.ok) throw new Error(change.error.message);
      const { document, versions, removed } = change.prediction;
      doc = document;
      return route.fulfill({ json: { status: "committed", versions, removed, removedPages: [], pages: [], nodes: [doc.nodes[gallery]] } });
    }
    if (path === `/api/projects/${projectId}`) {
      const rows = documentToRows(doc);
      return route.fulfill({ json: {
        ...rows,
        project: { ...rows.project, business_id: null, subdomain: "local-model", status: "draft" },
        productDraftScope: { userId: owner, businessId: null },
        renderPath: "kcd", siteChrome: { enabled: false },
      } });
    }
    return route.fulfill({ json: {} });
  });
  await page.route(assetUrl, (route) => route.fulfill({
    status: modelBytes ? 200 : 404,
    body: modelBytes,
    contentType: "model/gltf-binary",
    headers: { "Access-Control-Allow-Origin": "*" },
  }));

  const openProductInBuilder = async () => {
    await page.getByRole("button", { name: "Edit section", exact: true }).first().click();
    await page.getByText("3D model and direction", { exact: true }).click();
    await page.getByRole("button", { name: /3D product studio/ }).click();
  };
  await page.goto(`/create/${projectId}`);
  await openProductInBuilder();
  await page.getByRole("button", { name: "Restore cloud draft" }).click();
  await expect(page.getByRole("button", { name: "Remove artwork", exact: true })).toBeVisible();
  await expect(page.getByLabel("Surface finish")).toHaveValue("Metal");
  await page.getByLabel("Surface finish").selectOption("Matte");
  await page.getByRole("button", { name: "Save draft to cloud" }).click();
  await expect(page.getByText("Draft saved to your Kebu workspace.")).toBeVisible();
  await page.getByRole("button", { name: "Upload to scene" }).click();
  await expect.poll(() => doc.nodes[gallery].props.items).toMatchObject([{ modelUrl: assetUrl }]);

  await page.reload();
  await openProductInBuilder();
  await expect(page.getByLabel(/3D model URL/)).toHaveValue(assetUrl);
  await page.getByRole("button", { name: "Restore cloud draft" }).click();
  await expect(page.getByRole("button", { name: "Remove artwork", exact: true })).toBeVisible();
  await expect(page.getByLabel("Surface finish")).toHaveValue("Matte");
});
