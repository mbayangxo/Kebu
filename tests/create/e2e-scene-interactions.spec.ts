import {test,expect} from "playwright/test";

const base = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
for(const width of [320,390,768,1024,1440]){
  test("sticker reveal and reset at "+width,async({browser})=>{
    const page=await browser.newPage({viewport:{width,height:850},hasTouch:width<800,reducedMotion:width<400?"reduce":"no-preference"});
    try {
      await page.goto(base+"/create/demo/track-fixture");
      await page.getByText(/Layer timeline/).click();
      await page.getByText("Animated stickers").click();
      await page.getByLabel("Add 🎀").click();
      await page.getByText("Pause preview").click();
      await page.getByText("+ text",{exact:true}).click();
      await page.getByLabel("Interaction").selectOption("click");
      const button=page.locator(".ks-trigger");
      const at=(x:number)=>expect(page.locator(".ks-layer:not(.ks-trigger)")).toHaveAttribute("style",new RegExp("left: *"+x+"%"));
      await at(30);
      if(width<800)await button.tap();else await button.click();
      await at(46);
      await button.press("Escape");await at(30);
      await button.press("Enter");await at(46);
      await button.press("Space");await at(30);
      await page.getByLabel("Interaction").selectOption("hover");
      await page.mouse.move(1,1);
      await button.hover();await at(46);
      await page.mouse.move(1,1);await at(30);
      await expect(page.locator("[data-tracks]")).toContainText('"on":"hover"');
    } finally {await page.close()}
  });
}

test("readiness can recover from access errors and recheck a saved draft",async({page})=>{
  let calls=0;
  await page.route("**/api/projects/fixture-project/marketplace-ready",route=>{
    calls++;
    if(calls===1)return route.fulfill({status:403});
    const issues=calls===2?[{id:"a",message:"Broken link",severity:"blocker",category:"links",pageSlug:"home",fix:"Choose a page"}]:[];
    return route.fulfill({json:{report:{totals:{blockers:issues.length,warnings:0},issues}}});
  });
  await page.goto(base+"/create/demo/track-fixture");
  const panel=page.getByRole("region",{name:"Marketplace Ready"});
  await panel.getByText("Check saved draft").click();
  await expect(panel.getByRole("status")).toContainText("Sign in with access");
  await panel.getByText("Check saved draft").click();
  await panel.getByText(/Broken link/).click();
  await expect(panel.getByText("Choose a page")).toBeVisible();
  await panel.getByText("Check again",{exact:true}).click();
  await expect(panel.getByText(/No issues found/)).toBeVisible();
  await expect(panel.getByText(/Broken link/)).toHaveCount(0);
});

test("a creator can bend a path and scrub it in both directions", async ({page}) => {
  await page.goto(base + "/create/demo/track-fixture");
  await page.getByText(/Layer timeline ·/).click();
  await page.getByRole("button", {name:"+ text",exact:true}).click();
  const timeline = page.getByLabel(/Scene progress/);
  await timeline.fill("100");
  await page.getByLabel(/Across/).fill("90");
  await timeline.fill("0");
  await page.getByLabel("Path bend").fill("20");
  for (const [at,y] of [[50,60],[100,40],[50,60],[0,40]]) {
    await timeline.fill(String(at));
    await expect(page.locator(".ks-layer").first()).toHaveAttribute("style",new RegExp("top: *"+y+"%"));
  }
  await expect(page.locator("[data-tracks]")).toContainText('"bend":20');
});
