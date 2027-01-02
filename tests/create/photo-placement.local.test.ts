import { expect, it } from "vitest";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";

const MAC_CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

it.each([390, 820])("places a library image on the editable collage by touch at %ipx", async width => {
  const executablePath = process.env.KEBU_CHROMIUM_EXECUTABLE_PATH
    ?? (process.platform === "darwin" && existsSync(MAC_CHROME) ? MAC_CHROME : undefined)
    ?? await (await import("@sparticuz/chromium")).default.executablePath();
  const server = await createServer({
    configFile: false, resolve: { alias: { "next/font/google": resolve("tests/shims/next-font-google.ts"), "@": resolve(".") } },
    define: { "process.env.NODE_ENV": '"development"' },
    css: { postcss: { plugins: [] } },
    cacheDir: "node_modules/.vite-photo-placement-acceptance",
    optimizeDeps: { include: ["react", "react-dom/client", "react/jsx-dev-runtime", "next/link", "zod", "jszip"] },
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
    plugins: [{ name: "photo-placement", configureServer(vite) {
      vite.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith("/fixture")) return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await vite.transformIndexHtml(req.url, '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>.relative{position:relative}.shrink-0{flex-shrink:0}.min-h-full{min-height:100%}.w-full{width:100%}[data-photo-placement]{position:absolute;inset:0;z-index:100}.fixed{position:fixed;bottom:0;z-index:110}</style><div id="root"></div><script type="module" src="/tests/create/photo-placement-fixture.tsx"></script>'));
      });
    } }],
  });
  await server.listen();
  try {
    const address = server.httpServer!.address();
    if (!address || typeof address === "string") throw new Error("Fixture is not listening");
    const browser = await chromium.launch({ executablePath, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"] });
    try {
      const page = await browser.newPage({ hasTouch: true, viewport: {width,height:844} });
      const errors: string[] = [];
      page.on("pageerror", e => errors.push(e.message));
      page.setDefaultTimeout(15000);
      await page.route("**/api/projects/demo/assets**", route => route.fulfill({json:{assets:[{id:"1", kind:"image", url:"/photo.png", file_name:"Photo"}]}}));
      await page.goto(`http://127.0.0.1:${address.port}/fixture`);
      await page.getByText("Place on canvas", {exact:true}).first().tap();
      await page.getByRole("button", {name:/Cancel/}).tap();
      await page.locator("[data-photo-placement]").waitFor({ state: "detached" });
      expect(await page.getByTestId("placed-photos").textContent()).toBe("[]");
      await page.getByText("Place on canvas", {exact:true}).first().tap();
      const section = page.locator('[data-section-id="kd-home"]').first();
      const box = await section.boundingBox();
      if (!box) throw new Error("Canvas missing");
      const x = Math.round(box.x + box.width * 0.35);
      const y = Math.round(box.y + Math.min(230,box.height * 0.4));
      await page.touchscreen.tap(x,y);
      await page.locator("[data-photo-placement]").waitFor({ state: "detached" });
      const photos = JSON.parse((await page.getByTestId("placed-photos").textContent()) ?? "");
      expect(errors).toEqual([]);
      expect(photos).toHaveLength(1);
      expect(photos[0].leftPct).toBeCloseTo(100*(x-box.x)/box.width,1);
      expect(photos[0].topPct).toBeCloseTo(100*(y-box.y)/box.height,1);
    } finally { await browser.close(); }
  } finally { await server.close(); }
}, 60000);

it("places a library image after the collage has scrolled below the first screen", async () => {
  const executablePath = process.env.KEBU_CHROMIUM_EXECUTABLE_PATH
    ?? (process.platform === "darwin" && existsSync(MAC_CHROME) ? MAC_CHROME : undefined)
    ?? await (await import("@sparticuz/chromium")).default.executablePath();
  const server = await createServer({
    configFile: false, resolve: { alias: { "next/font/google": resolve("tests/shims/next-font-google.ts"), "@": resolve(".") } },
    define: { "process.env.NODE_ENV": '"development"' },
    css: { postcss: { plugins: [] } },
    cacheDir: "node_modules/.vite-photo-placement-acceptance",
    optimizeDeps: { include: ["react", "react-dom/client", "react/jsx-dev-runtime", "next/link", "zod", "jszip"] },
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
    plugins: [{ name: "photo-placement", configureServer(vite) {
      vite.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith("/fixture")) return next();
        res.setHeader("Content-Type", "text/html");
        res.end(await vite.transformIndexHtml(req.url, '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>.relative{position:relative}.shrink-0{flex-shrink:0}.min-h-full{min-height:100%}.w-full{width:100%}[data-photo-placement]{position:absolute;inset:0;z-index:100}.fixed{position:fixed;bottom:0;z-index:110}</style><div id="root"></div><script type="module" src="/tests/create/photo-placement-fixture.tsx"></script>'));
      });
    } }],
  });
  await server.listen();
  try {
    const address = server.httpServer!.address();
    if (!address || typeof address === "string") throw new Error("Fixture is not listening");
    const browser = await chromium.launch({ executablePath, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"] });
    try {
      const page = await browser.newPage({ hasTouch: true, viewport: { width: 820, height: 700 } });
      const errors: string[] = [];
      page.on("pageerror", e => errors.push(e.message));
      page.setDefaultTimeout(15000);
      await page.route("**/api/projects/demo/assets**", route => route.fulfill({ json: { assets: [{ id: "1", kind: "image", url: "/photo.png", file_name: "Photo" }] } }));
      await page.goto(`http://127.0.0.1:${address.port}/fixture?tall=1`);
      await page.getByText("Place on canvas", { exact: true }).first().tap();
      const section = page.locator('[data-section-id="kd-home"]').first();
      await section.evaluate((element) => element.scrollIntoView({ block: "center" }));
      await page.waitForTimeout(100);
      const overlay = await page.locator("[data-photo-placement]").boundingBox();
      if (!overlay) throw new Error("Placement overlay missing");
      expect(overlay.height).toBeGreaterThan(700);
      const box = await section.boundingBox();
      if (!box) throw new Error("Canvas missing");
      const x = Math.round(box.x + box.width * 0.35);
      const y = Math.round(Math.min(Math.max(box.y + 40, 80), box.y + box.height * 0.4, 640));
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(700);
      await page.touchscreen.tap(x, y);
      await page.locator("[data-photo-placement]").waitFor({ state: "detached" });
      const photos = JSON.parse((await page.getByTestId("placed-photos").textContent()) ?? "");
      expect(errors).toEqual([]);
      expect(photos).toHaveLength(1);
      const leftPct = Math.max(2, Math.min(90, 100 * (x - box.x) / box.width));
      const topPct = Math.max(2, Math.min(90, 100 * (y - box.y) / box.height));
      expect(photos[0].leftPct).toBeCloseTo(leftPct, 1);
      expect(photos[0].topPct).toBeCloseTo(topPct, 1);
    } finally { await browser.close(); }
  } finally { await server.close(); }
}, 60000);
