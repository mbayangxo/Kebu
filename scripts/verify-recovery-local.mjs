import {connect as netConnect} from "node:net";
// Run against Next dev on port 3119 with NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:3118 and a dummy key.
import { chromium } from "playwright";
import {createServer, request} from "node:http";
import assert from "node:assert/strict";
const origin = "http://127.0.0.1:3118";
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const edge = createServer((req,res) => {
  if (req.url === "/auth/v1/user" && req.headers.authorization === "Bearer dummy") {
    res.setHeader("content-type","application/json");
    return res.end(JSON.stringify({id:"test-only",email:"qa@example.invalid",app_metadata:{},user_metadata:{}}));
  }
  const upstream = request({hostname:"127.0.0.1",port:3119,path:req.url,method:req.method,headers:req.headers}, response => {
    res.writeHead(response.statusCode,response.headers);
    response.pipe(res);
  });
  upstream.on("error",()=>res.destroy());
  req.pipe(upstream);
});
edge.on("upgrade", (req, clientSocket, head) => {
  const upstream = netConnect(3119, "127.0.0.1", () => {
    upstream.write(
      `${req.method} ${req.url} HTTP/1.1\r\n` +
        Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`).join("\r\n") +
        "\r\n\r\n",
    );
    upstream.write(head);
    upstream.pipe(clientSocket);
    clientSocket.pipe(upstream);
  });
  upstream.on("error", () => clientSocket.destroy());
  clientSocket.on("error", () => upstream.destroy());
});

try {
  await new Promise(resolve=>edge.listen(3118,"127.0.0.1",resolve));
  const page = await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(15000);
  const email = "qa@example.invalid";
  const user = { id:"test-only", email, app_metadata:{}, user_metadata:{} };
  let requested = false, updated = false;
  await page.route("http://127.0.0.1:3118/auth/v1/**", async route => {
    const req = route.request();
    const {pathname,searchParams} = new URL(req.url());
    const body = req.postDataJSON();
    if (pathname.endsWith("/recover")) {
      assert.equal(body.email,email);
      assert.equal(searchParams.get("redirect_to"),origin+"/auth/callback?next=%2Freset-password");
      requested = true;
      return route.fulfill({json:{}});
    }
    if (pathname.endsWith("/verify")) {
      assert.equal(body.type,"recovery");
      assert.equal(body.email,email);
      if (body.token !== "01234567") return route.fulfill({status:403,json:{message:"invalid"}});
      return route.fulfill({json:{access_token:"dummy",refresh_token:"dummy",expires_in:3600,token_type:"bearer",user}});
    }
    if (pathname.endsWith("/user")) {
      if(req.method()==="PUT") updated = Boolean(body.password);
      return route.fulfill({json:user});
    }
    return route.abort();
  });
  await page.goto(origin+"/forgot-password",{timeout:60000});
  await page.waitForFunction(() => Object.keys(document.querySelector("form") ?? {}).some(key => key.startsWith("__reactProps")));
  await page.getByLabel("Email",{exact:true}).fill(email);
  await page.getByText("Send reset email").click();
  await page.getByLabel("Email code").waitFor();
  assert.ok(requested);
  await page.context().clearCookies();
  await page.goto(origin+"/forgot-password");
  await page.waitForFunction(() => Object.keys(document.querySelector("form") ?? {}).some(key => key.startsWith("__reactProps")));
  await page.getByText("I already have a code").click();
  await page.getByLabel("Email",{exact:true}).fill(email);
  await page.getByLabel("Email code").fill("999999");
  await page.getByText("Verify code").click();
  await page.getByText(/couldn’t verify that code/).waitFor();
  await page.getByLabel("Email code").fill("01234567");
  await page.getByText("Verify code").click();
  await page.getByLabel("New password",{exact:true}).fill("synthetic-test");
  await page.getByLabel("Confirm password").fill("synthetic-test");
  await page.getByText("Save new password").click();
  await page.getByText(/Password updated/).waitFor();
  assert.ok(updated);
  console.log("PASS: request, missing cookies, retry, verification, password update (mock Auth)");
} finally { edge.close(); await browser.close(); }
