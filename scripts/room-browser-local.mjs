import {connect as netConnect} from "node:net";
import { createServer, request } from "node:http";
import assert from "node:assert/strict";
import { chromium, expect } from "playwright/test";
import { createServerClient } from "@supabase/ssr";

// Route Supabase client prefixes to actual disposable services.
export async function checkRoomBrowser(project, account, section) {
  assert.equal(process.env.KEBU_ROOM_DISPOSABLE, "1");
  const base = "http://127.0.0.1:39004";
  const proxy = await localSupabaseGateway();
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.KEBU_CHROMIUM_EXECUTABLE_PATH,
      args: ["--disable-dev-shm-usage", "--enable-unsafe-swiftshader"] });
    const sessions = new Set();
    let verification;
    for (const edit of [true, false]) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, serviceWorkers: "block" });
      await context.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
      const client = createServerClient("http://127.0.0.1:39003", "local-anon", { cookies: {
        getAll: () => context.cookies(base),
        setAll: values => context.addCookies(values.map(({ name, value }) => ({ name, value, url: base }))),
      }});
      const { data, error } = await client.auth.signInWithPassword(account);
      if (error) throw error;
      sessions.add(data.session.access_token);
      const page = await context.newPage();
      page.setDefaultTimeout(45000);
      const failures = [];
      page.on("pageerror", err => failures.push(err.message.slice(0,180)));
      page.on("response", r => { if (r.status() >= 500) failures.push([r.status(), new URL(r.url()).pathname]); });
      try {
        const response = await context.request.get(base+"/api/projects/"+project.id, { timeout: 120000 });
        assert.equal(response.status(), 200);
        const saved = (await response.json()).sections.find(s => s.id === section.id);
        assert.equal(saved.props.space.time, edit ? "night" : "day");
        await page.goto(base+"/create/"+project.id, { waitUntil: "domcontentloaded", timeout: 150000 });
        const layers = page.getByRole("button", { name: "Layers", exact: true });
        await layers.waitFor({timeout:90000});
        const dial = page.getByRole("button", { name: "Close menu", exact: true });
        if (await dial.isVisible()) await dial.click();
        await expect(dial).toHaveCount(0);
        await layers.click({timeout:10000});
        await page.getByText("gallery", { exact: true }).first().dblclick({timeout:12000});
        const time = page.getByTestId("space-inspector").getByLabel("Time of day");
        await expect(time).toHaveValue(edit ? "night" : "day", { timeout: 20000 });
        if (edit) {
          const save = page.waitForResponse(r => r.request().method() === "PATCH" && r.url().endsWith("/sections"));
          await time.selectOption("day");
          assert.ok((await save).ok());
        }
        verification = await checkRegistration(context, base, edit, verification);
        assert.deepEqual(failures, []);
      } catch (err) {
        console.log(failures, (await page.locator("body").innerText({timeout:2000}).catch(()=>"")).slice(-750));
        throw err;
      } finally { await context.close(); }
    }
    assert.equal(sessions.size, 2);
    console.log("PASS signed-in KD001 deduplication, public verification and returning passenger");
    console.log("PASS Builder room edit and reopen with two independent sign-ins");
  } finally {
    await browser?.close();
    proxy.closeAllConnections();
    proxy.close();
  }
}
async function checkRegistration(context, base, edit, previous) {
  const url = base+"/api/create/registrations";
  const register = data => context.request.post(url, {
    headers: { Origin: base }, data: { event: "kd001", account: true, ...data },
    timeout: 90000,
  });
  const passenger = { name: "Aïssatou" };
  if (edit) {
    const replies = await Promise.all([register({ answers: passenger }), register({ answers: passenger })]);
    for (const result of replies) {
      assert.equal(result.status(), 200);
      assert.deepEqual(await result.json(), passenger);
    }
    previous = replies[0].headers()["x-kebu-verification"];
    assert.match(previous, /^[0-9a-f-]{36}$/);
    assert.equal(replies[1].headers()["x-kebu-verification"], previous);
  }
  const returned = await register({});
  assert.equal(returned.status(), 200);
  assert.deepEqual(await returned.json(), passenger);
  assert.equal(returned.headers()["x-kebu-verification"], previous);
  const publicCheck = await fetch(url + "?event=kd001&verify=" + previous, { redirect: "error" });
  assert.equal(publicCheck.status, 200);
  const text = await publicCheck.text();
  assert.match(text, /registration confirmed/);
  assert.ok(!text.includes(passenger.name));
  return previous;
}

export async function localSupabaseGateway(serveApp=false, serveStorage=false) {
  const routes = [["/auth/v1", 39001], ["/rest/v1", 39002]];
  if (serveStorage) routes.push(["/storage/v1", 39005]);
  const proxy = createServer((req, res) => {
    const [part, port] = routes.find(([prefix]) => req.url.startsWith(prefix + "/")) ?? [null, 39004];
    if (!part && (!serveApp || !req.url.startsWith("/") || req.url.startsWith("//"))) return res.writeHead(404).end();
    const upstream = request({ hostname: "127.0.0.1", port,
      method: req.method, path: part ? req.url.slice(part.length) : req.url, headers: part ? req.headers : { ...req.headers, host: "localhost:39003" } }, response => {
      res.writeHead(response.statusCode, response.headers);
      response.pipe(res);
    });
    upstream.on("error", () => res.writeHead(502).end());
    req.pipe(upstream);
  });
  await new Promise((done, fail) => proxy.once("error", fail).listen(39003, "127.0.0.1", done));
  if (serveApp) proxy.on("upgrade", (req, clientSocket, head) => {
  const upstream = netConnect(39004, "127.0.0.1", () => {
    upstream.write(`${req.method} ${req.url} HTTP/1.1\r\n` + Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`).join("\r\n") + "\r\n\r\n");
    upstream.write(head); upstream.pipe(clientSocket); clientSocket.pipe(upstream);
  });
  upstream.on("error", () => clientSocket.destroy());
  clientSocket.on("error", () => upstream.destroy());
});
  return proxy;
}
