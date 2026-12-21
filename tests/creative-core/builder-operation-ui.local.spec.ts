import { defaultMaylecorKsendrProps } from "../../lib/create/maylecor-ksendr-defaults";
import { brandCreativeWorld } from "../../lib/create/brand-creative-sites";
import { readFileSync, writeFileSync } from "node:fs";
import { evenlySpacedKeys } from "../../lib/creative-core";
import { test, expect, type Page } from "playwright/test";
import { documentToRows } from "../../lib/create/kcd-adapter";
import { prepareBuilderTransaction } from "../../lib/create/kcd-write-boundary";
import type { NodeId, Transaction } from "../../lib/creative-core";
import { emptyDocument, node, PAGE_A, uuidFor } from "./helpers";

test.skip(process.env.KEBU_LOCAL_OPERATION_UI !== "1", "Supplemental local UI harness: controlled authority, no QA authentication/database proof.");
const id = uuidFor(1, 0x91) as NodeId;
const projectId = "11111111-1111-4111-8111-111111111111";
async function authority(page: Page, failure?: "conflict" | "lost-reply" | "unavailable" | "nav-failure", size = 1, creativeLayout?: "campaign-wall" | "directional-world" | "collage" | "immersive") {
  let doc = emptyDocument(); doc.title = "Operation UI fixture"; doc.meta.documentSchemaVersion = "kcd-1";
  doc.nodes[id] = node({ id, pageId: PAGE_A, type: "legacy-section:hero", orderKey: "V", props: { heading: "Original", align: "center" } });
  if (creativeLayout === "collage") {
    doc.nodes[id].type = "legacy-section:legally-blonde-hero";
    doc.nodes[id].props = defaultMaylecorKsendrProps();
  } else if (creativeLayout === "immersive") {
    doc.nodes[id].type = "legacy-section:gallery";
    doc.nodes[id].props = { layout: "immersive", sceneMode: "timeline", items: [{ src: "/brand/kebu-mark.png", alt: "Opening scene" }] };
  } else if (creativeLayout) {
    doc.nodes[id].type = "legacy-section:gallery";
    doc.nodes[id].props = { layout: creativeLayout, items: [], creativeWorld: brandCreativeWorld(creativeLayout === "campaign-wall" ? "dklns" : "kdirection") };
  }
  const keys = evenlySpacedKeys(size);
  doc.nodes[id].orderKey = keys[0];
  for (let index = 1; index < size; index++) {
    const childId = uuidFor(index + 1, 0x91) as NodeId;
    doc.nodes[childId] = node({ id: childId, pageId: PAGE_A, type: "legacy-section:text", orderKey: keys[index], props: { heading: `Element ${index}`, body: "Performance fixture content" } });
  }
  const transactions: Transaction[] = []; const legacyWrites: string[] = []; const journal = new Map<string, unknown>();
  let dropped = false;
  await page.route("**/api/**", async (route) => {
    const request = route.request(); const pathname = new URL(request.url()).pathname;
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (pathname === `/api/projects/${projectId}`) {
      const rows = documentToRows(doc);
      return json({ ...rows, project: { ...rows.project, business_id: uuidFor(1, 0x92), subdomain: "local-fixture", status: "draft" }, renderPath: "kcd", publishState: { isLive: false, hasUnpublishedChanges: false, lastPublishedAt: null }, siteChrome: { enabled: false } });
    }
    if (pathname.endsWith("/billing")) return json({ canPublish: true, billingExempt: true });
    if (pathname.endsWith("/operations")) {
      if (request.method() === "GET") return failure === "unavailable" ? json({ error: "Operation editing is temporarily unavailable." }, 503) : json({ document: doc });
      const tx = request.postDataJSON() as Transaction; transactions.push(tx);
      if (failure === "conflict") return json({ error: "Changed elsewhere", conflicts: [{ id, expected: 1, actual: 2 }] }, 409);
      const replay = journal.get(tx.txId); if (replay) return json(replay);
      const result = prepareBuilderTransaction(doc, tx);
      if (!result.ok) return json({ error: result.error.message, ...result.error }, result.error.code === "KCD_CONFLICT" ? 409 : 400);
      doc = result.prediction.document;
      const acknowledgement = { status: "committed", versions: result.prediction.versions, removed: result.prediction.removed, removedPages: result.prediction.removedPages ?? [], pages: doc.pages.filter((page) => result.prediction.versions[page.id]), nodes: Object.keys(result.prediction.versions).flatMap((key) => doc.nodes[key as NodeId] ? [doc.nodes[key as NodeId]] : []) };
      journal.set(tx.txId, acknowledgement);
      if (failure === "lost-reply" && !dropped) { dropped = true; return json({ status: "committed" }); }
      return json(acknowledgement);
    }
    if (pathname.endsWith("/site-chrome/sync-nav")) return failure === "nav-failure" ? json({ error: "Nav sync failed" }, 500) : json({ ok: true });
    if (pathname.endsWith("/site-chrome")) return json({ siteChrome: { enabled: false } });
    if (pathname.endsWith("/pages") && request.method() !== "GET") { legacyWrites.push(pathname); return json({ error: "Unexpected legacy page write" }, 500); }
    if (/\/sections(?:\/|$)/.test(pathname) && request.method() !== "GET") { legacyWrites.push(pathname); return json({ error: "Unexpected legacy write" }, 500); }
    return json({});
  });
  return { transactions, legacyWrites, document: () => doc };
}
async function openInspector(page: Page, deviceLabel = "Desktop") {
  await page.goto(`/create/${projectId}`);
  if (deviceLabel !== "Desktop") await page.getByRole("button", { name: deviceLabel, exact: true }).first().click();
  if ((page.viewportSize()?.width ?? 1440) < 640) {
    for (const name of ["Desktop", "Tablet", "Phone", "Save draft", "Publish"]) {
      const control = page.getByRole("button", { name, exact: true }).first();
      const box = await control.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
    }
    // Phone starts with the section panel closed so the canvas has room.
    await page.getByRole("button", { name: "Build", exact: true }).first().click();
  }
  await page.getByRole("button", { name: "Edit section", exact: true }).first().click();
  await expect(page.getByRole("textbox", { name: "Hero heading" })).toHaveValue("Original");
}

test("Builder publishes the site address and SEO edited in the sidebar", async ({ page }) => {
  await authority(page);
  let saved = { subdomain: "local-fixture", seo: { metaTitle: "Original SEO title" } };
  let published: { address: string; savedAddress: string; savedTitle: string } | undefined;
  await page.route(`**/api/projects/${projectId}/settings`, async (route) => {
    const patch = route.request().postDataJSON() as Partial<typeof saved>;
    saved = { subdomain: patch.subdomain ?? saved.subdomain, seo: patch.seo ?? saved.seo };
    await route.fulfill({ json: { project: { id: projectId, ...saved } } });
  });
  await page.route(`**/api/projects/${projectId}/publish`, async (route) => {
    const { subdomain } = route.request().postDataJSON() as { subdomain: string };
    published = { address: subdomain, savedAddress: saved.subdomain, savedTitle: saved.seo.metaTitle };
    await route.fulfill({ json: { deployment: { status: "live", subdomain, public_path: `/sites/${subdomain}` } } });
  });

  await page.goto(`/create/${projectId}`);
  await page.getByRole("button", { name: "SEO", exact: true }).click();
  await page.getByRole("textbox", { name: "Subdomain slug" }).fill("cinematic-catalogue");
  await page.getByRole("textbox", { name: "SEO title", exact: true }).fill("Cinematic catalogue");
  await page.getByRole("button", { name: "Build", exact: true }).click();
  await page.getByRole("button", { name: "Publish", exact: true }).first().click();

  await expect.poll(() => published).toEqual({
    address: "cinematic-catalogue",
    savedAddress: "cinematic-catalogue",
    savedTitle: "Cinematic catalogue",
  });
});

test("Builder retries unconfirmed SEO without submitting an address change", async ({ page }) => {
  await authority(page);
  const writes: Array<Record<string, unknown>> = [];
  let allowSave = false;
  let publishes = 0;
  await page.route(`**/api/projects/${projectId}/settings`, async (route) => {
    const patch = route.request().postDataJSON() as Record<string, unknown>;
    writes.push(patch);
    await route.fulfill({ json: { project: {
      id: allowSave ? projectId : "wrong-project",
      subdomain: allowSave ? "local-fixture" : "wrong-project",
    } } });
  });
  await page.route(`**/api/projects/${projectId}/publish`, async (route) => {
    publishes++;
    await route.fulfill({ json: { deployment: { status: "live", subdomain: "local-fixture", public_path: "/sites/local-fixture" } } });
  });

  await page.goto(`/create/${projectId}`);
  await page.getByRole("button", { name: "SEO", exact: true }).click();
  await page.getByRole("textbox", { name: "SEO title", exact: true }).fill("Retained SEO");
  await page.getByRole("button", { name: "Publish", exact: true }).first().click();
  await expect(page.getByText("Site settings are not confirmed saved. Retry Save draft before continuing.", { exact: true })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Subdomain slug" })).toHaveValue("local-fixture");
  await expect(page.getByRole("textbox", { name: "SEO title", exact: true })).toHaveValue("Retained SEO");
  expect(publishes).toBe(0);

  allowSave = true;
  await page.getByRole("button", { name: "Publish", exact: true }).first().click();
  await expect.poll(() => publishes).toBe(1);
  expect(writes.length).toBeGreaterThanOrEqual(2);
  for (const write of writes) {
    expect(write).not.toHaveProperty("subdomain");
    expect(write.seo).toMatchObject({ metaTitle: "Retained SEO" });
  }
});

test("property save → operation Undo/Redo → reload uses canonical storage and no legacy writes", async ({ page }) => {
  const server = await authority(page); const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
  await openInspector(page);
  await page.getByRole("textbox", { name: "Hero heading" }).fill("Edited in Builder");
  await expect.poll(() => server.document().nodes[id].props.heading).toBe("Edited in Builder");
  await expect(page.getByRole("button", { name: "Undo", exact: true }).first()).toBeEnabled();
  await page.getByRole("button", { name: "Undo", exact: true }).first().click();
  await expect(page.getByRole("textbox", { name: "Hero heading" })).toHaveValue("Original");
  await page.getByRole("button", { name: "Redo", exact: true }).first().click();
  await expect.poll(() => server.document().nodes[id].props.heading).toBe("Edited in Builder");
  await expect(page.getByText("Draft saved", { exact: true }).first()).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Edit section", exact: true }).first().click();
  await expect(page.getByRole("textbox", { name: "Hero heading" })).toHaveValue("Edited in Builder");
  expect(server.transactions.map((tx) => tx.expect[id])).toEqual([1, 2, 3]);
  expect(server.legacyWrites).toEqual([]); expect(errors).toEqual([]);
  await page.screenshot({ path: "evidence/3c/s5/local-builder-1440.png" });
});
test("one keyboard shortcut moves one saved edit and respects handled events", async ({ page }) => {
  const server = await authority(page);
  await openInspector(page);
  const heading = page.getByRole("textbox", { name: "Hero heading" });
  for (const value of ["First edit", "Second edit"]) {
    await heading.fill(value);
    await expect.poll(() => server.document().nodes[id].props.heading).toBe(value);
  }
  await heading.blur();
  await page.keyboard.down("Control");
  await page.evaluate(() => document.addEventListener("keydown", event => event.preventDefault(), { once: true }));
  await page.keyboard.press("z");
  await page.keyboard.up("Control");
  await page.keyboard.press("Control+z");
  await expect(heading).toHaveValue("First edit");
  await expect.poll(() => server.transactions.length).toBe(3);
  await page.keyboard.press("Control+Shift+z");
  await expect(heading).toHaveValue("Second edit");
  await expect.poll(() => server.transactions.length).toBe(4);
});

test("phone user edits, saves and reopens a draft", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const server = await authority(page);
  await openInspector(page);
  await page.getByRole("textbox", { name: "Hero heading" }).fill("Saved from phone");
  await expect.poll(() => server.document().nodes[id].props.heading).toBe("Saved from phone");
  await expect(page.getByText("Draft saved", { exact: true }).first()).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Build", exact: true }).first().click();
  await page.getByRole("button", { name: "Edit section", exact: true }).first().click();
  await expect(page.getByRole("textbox", { name: "Hero heading" })).toHaveValue("Saved from phone");
  expect(server.legacyWrites).toEqual([]);
});
test("conflict preserves the user's edit and shows the failure", async ({ page }) => {
  const server = await authority(page, "conflict"); await openInspector(page);
  await page.getByRole("textbox", { name: "Hero heading" }).fill("My pending edit");
  await expect(page.getByRole("textbox", { name: "Hero heading" })).toHaveValue("My pending edit");
  await expect(page.getByRole("alert").filter({ hasText: "Changed elsewhere" }).first()).toBeVisible();
  expect(server.document().nodes[id].props.heading).toBe("Original"); expect(server.legacyWrites).toEqual([]);
});
test("device editing preserves Desktop and Undo/Redo travels override plus state atomically", async ({ page }) => {
  const server = await authority(page); await openInspector(page);
  await page.getByRole("button", { name: "Phone", exact: true }).first().click();
  await page.getByRole("textbox", { name: "Hero heading" }).fill("Phone only");
  await expect.poll(() => server.document().nodes[id].overrides.mobile?.heading).toBe("Phone only");
  expect(server.document().nodes[id].props.heading).toBe("Original");
  expect(server.document().nodes[id].responsiveState?.mode).toBe("custom");
  expect(server.transactions[0].ops.map((op) => op.op)).toEqual(["setOverride", "setResponsiveState"]);
  await page.getByRole("button", { name: "Desktop", exact: true }).first().click();
  await expect(page.getByRole("textbox", { name: "Hero heading" })).toHaveValue("Original");
  await page.getByRole("button", { name: "Undo", exact: true }).first().click();
  await expect.poll(() => server.document().nodes[id].overrides.mobile?.heading ?? null).toBeNull();
  await page.getByRole("button", { name: "Redo", exact: true }).first().click();
  await expect.poll(() => server.document().nodes[id].overrides.mobile?.heading).toBe("Phone only");
  expect(server.legacyWrites).toEqual([]);
});
test("duplicate → remove → Undo restores the same id through structural operations", async ({ page }) => {
  const server = await authority(page); await openInspector(page);
  await page.getByRole("button", { name: "Duplicate", exact: true }).first().click();
  await expect.poll(() => Object.keys(server.document().nodes).length).toBe(2);
  const copyId = Object.keys(server.document().nodes).find((key) => key !== id)! as NodeId;
  await page.getByRole("button", { name: "Remove", exact: true }).first().click();
  await page.getByRole("group", { name: "Confirm remove section", exact: true }).getByRole("button", { name: "Remove", exact: true }).click();
  await expect.poll(() => Object.keys(server.document().nodes).length).toBe(1);
  expect(server.document().nodes[id]).toBeDefined();
  await page.getByRole("button", { name: "Undo", exact: true }).first().click();
  await expect.poll(() => server.document().nodes[copyId]?.version).toBe(2);
  expect(server.transactions.map((tx) => tx.ops[0].op)).toEqual(["insertNode", "removeNode", "restoreSubtree"]);
  expect(server.legacyWrites).toEqual([]);
});
test("a truncated committed reply retries the exact transaction without a second version bump", async ({ page }) => {
  const server = await authority(page, "lost-reply"); await openInspector(page);
  await page.getByRole("textbox", { name: "Hero heading" }).fill("Retry once");
  await expect.poll(() => server.transactions.length).toBe(1);
  await expect(page.getByText(/acknowledgement/i).first()).toBeVisible();
  await page.getByRole("button", { name: "Save draft", exact: true }).first().click();
  await expect.poll(() => server.transactions.length).toBe(2);
  expect(server.transactions[1]).toEqual(server.transactions[0]);
  expect(server.document().nodes[id].version).toBe(2);
  await expect(page.getByText("Draft saved", { exact: true }).first()).toBeVisible();
});
test("missing operation protocol blocks the editing surface with Retry", async ({ page }) => {
  const server = await authority(page, "unavailable"); await page.goto(`/create/${projectId}`);
  await expect(page.getByRole("alert").filter({ hasText: "temporarily unavailable" }).last()).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry", exact: true }).last()).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Hero heading" })).toHaveCount(0);
  expect(server.transactions).toEqual([]);
});
for (const width of [768, 390]) test(`local operation Builder loads at ${width}px`, async ({ page }) => {
  const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  await page.setViewportSize({ width, height: 900 }); await authority(page); await page.goto(`/create/${projectId}`);
  await expect(page.getByText("Operation UI fixture", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Loading…", { exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
  await page.screenshot({ path: `evidence/3c/s5/local-builder-${width}.png` });
});

// Supplements QA evidence: real Builder/React/Chromium, controlled authority without auth/SQL.
const performanceResults: Array<{ nodes: number; device: string; viewportWidth: number; samplesMs: number[]; medianMs: number }> = [];
for (const target of [
  { device: "desktop", label: "Desktop", width: 1440 },
  { device: "tablet", label: "Tablet", width: 768 },
  { device: "mobile", label: "Phone", width: 390 },
]) for (const size of [100, 500, 2000]) test(`Builder ${target.device} edit-to-painted-canvas baseline at ${size} nodes`, async ({ page }) => {
  test.skip(!process.env.KEBU_BUILDER_BROWSER_PERF_REPORT, "Optional evidence run; not the authenticated QA gate.");
  test.setTimeout(60_000);
  await page.setViewportSize({ width: target.width, height: 900 });
  const server = await authority(page, undefined, size);
  await openInspector(page, target.label);
  // Tablet/Phone render their live canvas inside the real responsive preview iframe.
  const canvas = target.device === "desktop" ? page : page.frameLocator(`iframe[title="${target.device} preview"]`);
  await expect(canvas.getByRole("heading", { name: "Original", exact: true }).first()).toBeVisible();
  if (target.device !== "desktop") await canvas.locator("body").evaluate(() => {
    const capture = window as unknown as { previewDeltaSizes: number[] };
    capture.previewDeltaSizes = [];
    window.addEventListener("message", (event) => {
      if (event.data?.type === "kebu:definition:patch" && event.data.update?.kind === "delta") {
        capture.previewDeltaSizes.push(event.data.update.sections.length);
      }
    });
  });
  const samplesMs: number[] = [];
  for (let index = 0; index < 9; index++) {
    const value = `Painted ${size} nodes ${index}`;
    const start = await page.evaluate(() => performance.now());
    await page.getByRole("textbox", { name: "Hero heading" }).fill(value);
    await expect(canvas.getByRole("heading", { name: value, exact: true }).first()).toBeVisible();
    await canvas.locator("body").evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const end = await page.evaluate(() => performance.now());
    if (index > 1) samplesMs.push(end - start);
    await expect.poll(() => target.device === "desktop" ? server.document().nodes[id].props.heading
      : server.document().nodes[id].overrides[target.device as "tablet" | "mobile"]?.heading).toBe(value);
  }
  if (target.device !== "desktop") {
    const sizes = await canvas.locator("body").evaluate(() => (window as unknown as { previewDeltaSizes: number[] }).previewDeltaSizes);
    expect(sizes.length).toBeGreaterThan(0);
    expect(Math.max(...sizes)).toBe(1);
  }
  const sorted = [...samplesMs].sort((a, b) => a - b);
  performanceResults.push({ nodes: size, device: target.device, viewportWidth: target.width, samplesMs, medianMs: sorted[Math.floor(sorted.length / 2)] });
  writeFileSync(process.env.KEBU_BUILDER_BROWSER_PERF_REPORT!, JSON.stringify({
    scope: "Real Builder input fill through visible heading update and two animation frames at Desktop/Tablet/Phone viewport and edited device; includes Playwright command overhead. Controlled authority, no auth/SQL/network latency. Two warmups, seven samples. Other nodes are legacy text sections.",
    chromium: page.context().browser()?.version(), results: performanceResults,
  }, null, 2) + "\n");
});

test("Pages adds, renames, reorders and deletes through atomic operation history", async ({ page }) => {
  const server = await authority(page); await page.goto(`/create/${projectId}`);
  await page.getByRole("button", { name: "Pages", exact: true }).click();
  await page.getByRole("button", { name: "+ New page", exact: true }).click();
  await page.getByPlaceholder("Page title (e.g. About, Shop…)").fill("About");
  await page.getByRole("button", { name: "Add page", exact: true }).click();
  await expect.poll(() => server.document().pages.length).toBe(2);
  await expect(page.getByText("Draft saved", { exact: true }).first()).toBeVisible();
  const added = server.document().pages.find((p) => p.slug === "about")!;
  const nodeIds = Object.values(server.document().nodes).filter((n) => n.pageId === added.id).map((n) => n.id);
  expect(nodeIds).toHaveLength(2); expect(server.transactions[0].ops.map((op) => op.op)).toEqual(["insertPage", "insertNode", "insertNode"]);
  const row = page.locator("li").filter({ has: page.getByRole("button", { name: "About", exact: true }) });
  await row.hover(); await row.getByRole("button", { name: "Rename page" }).click();
  await page.getByPlaceholder("Title", { exact: true }).fill("About us");
  await page.getByPlaceholder("slug", { exact: true }).fill("about-us");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => server.document().pages.find((p) => p.id === added.id)?.slug).toBe("about-us");
  await expect(page.getByText("Draft saved", { exact: true }).first()).toBeVisible();
  const updated = page.locator("li").filter({ has: page.getByRole("button", { name: "About us", exact: true }) });
  await updated.hover(); await updated.getByRole("button", { name: "Move page up", exact: true }).click();
  await expect.poll(() => server.document().pages[0].id).toBe(added.id);
  await expect(page.getByText("Draft saved", { exact: true }).first()).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await updated.hover(); await updated.getByRole("button", { name: "Delete page", exact: true }).click();
  await expect.poll(() => server.document().pages.length).toBe(1);
  await expect(page.getByRole("button", { name: "Undo", exact: true }).first()).toBeEnabled();
  await page.getByRole("button", { name: "Undo", exact: true }).first().click();
  await expect.poll(() => server.document().pages.find((p) => p.id === added.id)?.slug).toBe("about-us");
  for (const id of nodeIds) expect(server.document().nodes[id].version).toBe(2);
  expect(server.legacyWrites).toEqual([]);
});

test("page save reports navigation failure and blocks Undo until reconciliation", async ({ page }) => {
  const server = await authority(page, "nav-failure"); await page.goto(`/create/${projectId}`);
  await page.getByRole("button", { name: "Pages", exact: true }).click();
  await page.getByRole("button", { name: "+ New page", exact: true }).click();
  await page.getByPlaceholder("Page title (e.g. About, Shop…)").fill("About");
  await page.getByRole("button", { name: "Add page", exact: true }).click();
  await expect.poll(() => server.document().pages.length).toBe(2);
  await expect(page.getByRole("alert").filter({ hasText: "navigation still needs synchronization" }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo", exact: true }).first()).toBeDisabled();
  expect(server.legacyWrites).toEqual([]);
});


for (const layout of ["campaign-wall", "directional-world"] as const) {
  test(`normal Builder saves ${layout} content, reloads and exposes public interactions`, async ({ page }) => {
    const server = await authority(page, undefined, 1, layout);
    const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
    await page.goto(`/create/${projectId}`);
    await page.getByRole("button", { name: "Edit section", exact: true }).first().click();
    await expect(page.getByLabel("Opening headline", { exact: true })).toBeVisible();
    await page.getByLabel("Opening headline", { exact: true }).fill("A world built in Kebu");
    await expect.poll(() => (server.document().nodes[id].props.creativeWorld as { heading: string }).heading).toBe("A world built in Kebu");
    await page.getByRole("button", { name: "Add work or artist card" }).click();
    await page.getByLabel("Card 2 title", { exact: true }).fill("My work");
    await expect.poll(() => (server.document().nodes[id].props.creativeWorld as { cards: { title: string }[] }).cards[1]?.title).toBe("My work");
    await page.reload();
    await page.getByRole("button", { name: "Edit section", exact: true }).first().click();
    await expect(page.getByLabel("Opening headline", { exact: true })).toHaveValue("A world built in Kebu");
    await expect(page.getByLabel("Card 2 title", { exact: true })).toHaveValue("My work");
    const link = page.getByLabel("Card 2 link", { exact: true });
    await link.fill("javascript:bad()"); await link.press("Tab");
    await expect(link).toHaveAttribute("aria-invalid", "true");
    await link.fill("https://maylecor.com"); await link.press("Tab");
    await expect.poll(() => (server.document().nodes[id].props.creativeWorld as { cards: { href: string }[] }).cards[1]?.href).toBe("https://maylecor.com");
    // These are the actual SiteRenderer interactions inside the normal editor canvas.
    if (layout === "campaign-wall") {
      await page.getByRole("button", { name: "chaos", exact: true }).click();
      const card = page.locator(".world-card").filter({ hasText: "May Lècor" });
      const before = await card.evaluate(el => getComputedStyle(el).transform);
      await page.getByRole("button", { name: "Move May Lècor", exact: true }).press("ArrowRight");
      await expect.poll(() => card.evaluate(el => getComputedStyle(el).transform)).not.toBe(before);
      await page.getByRole("button", { name: "people", exact: true }).click();
      await expect(page.getByRole("button", { name: "Open My work", exact: true })).toHaveCount(0);
    } else {
      await page.getByRole("button", { name: "↑ ARTISTS", exact: true }).click();
      await expect(page.locator(".world-intro h1")).toHaveText("ARTISTS");
      await page.getByRole("button", { name: "→ RELEASES", exact: true }).click();
      await expect(page.locator(".world-empty")).toHaveText("No releases added yet.");
      await page.getByRole("button", { name: "↑ ARTISTS", exact: true }).click();
    }
    await page.getByRole("button", { name: "Open May Lècor", exact: true }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByRole("link", { name: "Explore project" })).toHaveAttribute("href", "https://maylecor.com");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(server.legacyWrites).toEqual([]); expect(errors).toEqual([]);
    await page.screenshot({ path: `evidence/3c/s5/${layout}-normal-builder.png` });
  });
}

test("ordinary user creates a neutral directional world from Add section without code", async ({ page }) => {
  const server = await authority(page);
  await page.goto(`/create/${projectId}`);
  await page.getByRole("button", { name: /^\+\s*Add section$/ }).first().click();
  await page.getByRole("button", { name: /Photo grid/ }).click();
  const layout = page.getByRole("combobox", { name: "Gallery layout", exact: true });
  await layout.selectOption("directional-world");
  await expect(page.getByLabel("Brand", { exact: true })).toHaveValue("Your studio");
  await page.getByLabel("Brand", { exact: true }).fill("My own studio");
  await page.getByLabel("Opening headline", { exact: true }).fill("Made without code");
  await expect.poll(() => {
    const gallery = Object.values(server.document().nodes).find(node => node.type === "legacy-section:gallery");
    return (gallery?.props.creativeWorld as { heading?: string })?.heading;
  }).toBe("Made without code");
  const gallery = Object.values(server.document().nodes).find(node => node.type === "legacy-section:gallery")!;
  const world = gallery.props.creativeWorld as { brand: string; cards: unknown[] };
  expect(world.brand).toBe("My own studio"); expect(world.cards).toEqual([]);
  expect(JSON.stringify(world)).not.toMatch(/May|maylecor|DKLNS|K↑/);
  await expect(page.locator(".creative-world h1")).toHaveText("Made without code");
  expect(server.legacyWrites).toEqual([]);
});


test("May cutout travel is editable and saved by the normal Builder", async ({ page }) => {
  const server = await authority(page, undefined, 1, "collage");
  await page.goto(`/create/${projectId}`);
  await page.getByRole("button", { name: "Edit section", exact: true }).first().click();
  const panel = page.getByText("Scroll-driven cutout movement", { exact: true }).locator("..");
  await panel.locator("summary").click();
  await panel.getByLabel("Moving layer", { exact: true }).selectOption("cutoutAccent");
  await panel.getByRole("button", { name: "Right", exact: true }).click();
  await panel.getByLabel("Horizontal travel (px)", { exact: true }).fill("240");
  await expect.poll(() => (server.document().nodes[id].props.layerScroll as Record<string,{x:number}>).cutoutAccent.x).toBe(240);
  await page.reload(); await page.getByRole("button", { name: "Edit section", exact: true }).first().click();
  await panel.locator("summary").click(); await panel.getByLabel("Moving layer", { exact: true }).selectOption("cutoutAccent");
  await expect(panel.getByLabel("Horizontal travel (px)", { exact: true })).toHaveValue("240");
  await expect(panel.getByLabel("Vertical travel (px)", { exact: true })).toHaveValue("0");
  expect(server.legacyWrites).toEqual([]);
});

test('ordinary Builder uploads, choreographs, saves and reloads a video layer through canonical operations',async({page})=>{
  const server=await authority(page,undefined,1,'collage');
  let uploads=0;
  await page.route(`**/api/projects/${projectId}/assets/upload`,async route=>{uploads++;await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({url:'/qa-native-video.webm'})});});
  await page.goto(`/create/${projectId}`);
  await page.getByRole('button',{name:'Edit section',exact:true}).first().click();
  await page.getByText('Video layers',{exact:true}).click();
  await page.getByRole('button',{name:'Add video layer',exact:true}).click();
  const panel=page.getByText('Video layers',{exact:true}).locator('..');
  await panel.locator('input[type="file"]').setInputFiles('tests/creative-core/fixtures/native-video.webm');
  await expect.poll(()=>(server.document().nodes[id].props.sceneVideos as {src:string}[]|undefined)?.[0]?.src).toBe('/qa-native-video.webm');
  expect(uploads).toBe(1);
  await page.getByLabel('Video playback',{exact:true}).selectOption('scrub');
  await page.getByLabel('Video horizontal travel (px)',{exact:true}).fill('180');
  await page.getByLabel('Video end scale',{exact:true}).fill('1.4');
  await page.getByLabel('Video page link',{exact:true}).fill('/music');await page.getByLabel('Video page link',{exact:true}).press('Tab');
  await expect.poll(()=>(server.document().nodes[id].props.sceneVideos as {href:string}[]|undefined)?.[0]?.href).toBe('/music');
  await page.reload();await page.getByRole('button',{name:'Edit section',exact:true}).first().click();
  await page.getByText('Video layers',{exact:true}).click();
  await expect(page.getByLabel('Video playback',{exact:true})).toHaveValue('scrub');
  await expect(page.getByLabel('Video horizontal travel (px)',{exact:true})).toHaveValue('180');
  await expect(page.getByLabel('Video end scale',{exact:true})).toHaveValue('1.4');
  await expect(page.getByLabel('Video page link',{exact:true})).toHaveValue('/music');
  expect(server.legacyWrites).toEqual([]);
});

test("Builder reuses a project film in a gallery scene and saves it on the current scene", async ({ page }) => {
  const server = await authority(page, undefined, 1, "immersive");
  const source = "/qa-native-video.webm";
  let unavailable = true;
  await page.route(`**/api/projects/${projectId}/assets`, (route) => unavailable
    ? route.fulfill({ status: 503, json: { error: "Library unavailable" } })
    : route.fulfill({ json: { assets: [
      { id: "film", url: source, kind: "video", alt: "Opening film" },
      { id: "photo", url: "/brand/kebu-mark.png", kind: "section", alt: "Cover photo" },
    ] } }));
  const bytes = readFileSync("tests/creative-core/fixtures/native-video.webm");
  await page.route(`**${source}`, (route) => route.fulfill({ contentType: "video/webm", body: bytes }));

  await page.goto(`/create/${projectId}`);
  await page.getByRole("button", { name: "Edit section", exact: true }).first().click();
  await page.getByRole("button", { name: "Choose video from library", exact: true }).click();
  const library = page.getByRole("group", { name: "Video file URL library" });
  await expect(library.getByRole("alert")).toHaveText("Library unavailable");
  expect(server.transactions).toHaveLength(0);
  unavailable = false;
  await library.getByRole("button", { name: "Retry library", exact: true }).click();
  await expect(library.getByRole("button")).toHaveCount(1);
  await library.getByRole("button", { name: "Use Opening film", exact: true }).click();

  await expect.poll(() => server.document().nodes[id].props.items).toMatchObject([{ videoSrc: source, alt: "Opening scene" }]);
  await page.reload();
  await page.getByRole("button", { name: "Edit section", exact: true }).first().click();
  await expect(page.getByRole("textbox", { name: "Video file URL", exact: true })).toHaveValue(source);
  const video = page.locator(`.kscene video[src="${source}"]`);
  await expect(video).toBeVisible();
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.videoWidth)).toBeGreaterThan(0);
  expect(server.legacyWrites).toEqual([]);
});

test("Builder reuses a project film in an editable collage video layer", async ({ page }) => {
  const server = await authority(page, undefined, 1, "collage");
  const source = "/qa-native-video.webm";
  await page.route(`**/api/projects/${projectId}/assets`, (route) => route.fulfill({ json: { assets: [
    { id: "film", url: source, kind: "video", alt: "Opening film" },
  ] } }));
  await page.goto(`/create/${projectId}`);
  await page.getByRole("button", { name: "Edit section", exact: true }).first().click();
  await page.getByText("Video layers", { exact: true }).click();
  await page.getByRole("button", { name: "Add video layer", exact: true }).click();
  await page.getByRole("button", { name: "Choose video from library", exact: true }).click();
  await page.getByRole("button", { name: "Use Opening film", exact: true }).click();
  await page.getByLabel("Video horizontal travel (px)", { exact: true }).fill("120");
  await expect.poll(() => server.document().nodes[id].props.sceneVideos).toMatchObject([{ src: source, travelX: 120 }]);

  await page.reload();
  await page.getByRole("button", { name: "Edit section", exact: true }).first().click();
  await page.getByText("Video layers", { exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Video file address", exact: true })).toHaveValue(source);
  await expect(page.getByLabel("Video horizontal travel (px)", { exact: true })).toHaveValue("120");
  expect(server.legacyWrites).toEqual([]);
});

test("History saves the current edit before restore and reloads the restored document", async ({ page }) => {
  const server = await authority(page);
  const versionId = uuidFor(22, 0x91);
  let checkpoint: unknown;
  await page.route("**/versions", route => route.fulfill({json:{versions:[
    { id: versionId, version_number: 1, label: "Earlier draft", created_at: "2026-12-01T12:00:00Z" },
  ]}}));
  await page.route("**/versions/restore", route => {
    expect(route.request().postDataJSON()).toEqual({versionId});
    checkpoint = server.document().nodes[id].props.heading;
    server.document().nodes[id].props.heading = "Restored heading";
    return route.fulfill({json:{ok:true, restoredVersionNumber:1, newVersionNumber:3}});
  });
  await openInspector(page);
  await page.getByRole("textbox", { name: "Hero heading" }).fill("Before restore");
  await page.getByRole("button", { name: "History", exact:true }).first().click();
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Restore", exact:true }).click();
  await expect.poll(() => checkpoint).toBe("Before restore");
  await expect(page.getByRole("heading", { name: "Restored heading" }).first()).toBeVisible();
  await page.getByRole("button", { name: "Build", exact:true }).first().click();
  await page.getByRole("button", { name: "Edit section", exact:true }).first().click();
  await expect(page.getByRole("textbox", { name: "Hero heading" })).toHaveValue("Restored heading");
  await expect(page.getByRole("button", { name: "Undo", exact:true }).first()).toBeDisabled();
});
