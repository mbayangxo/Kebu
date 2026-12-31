// Real component and browser file encoding. The upload callback stays in memory.
// SQL persistence and the publication boundary run in kcd-publish-sql.local.test.ts.
import { createServer } from "vite";
import { chromium } from "playwright";
import assert from "node:assert/strict";
const executablePath = process.env.KEBU_CHROMIUM_EXECUTABLE_PATH;
if (!executablePath) throw Error("Supply local Chromium");
const server = await createServer({configFile:false, resolve:{alias:{"@":process.cwd()}},
  server:{host:"127.0.0.1",port:0},define:{"process.env":"{}"},
  css:{postcss:{plugins:[]}},plugins:[{name:"cutout-check",configureServer(vite){
    vite.middlewares.use(async (req,res,next)=>{
      if(req.url!=="/cutout-check")return next();
      res.setHeader("Content-Type","text/html");
      res.end(await vite.transformIndexHtml(req.url,`<!doctype html><meta name="viewport" content="width=device-width"><div id="editor"></div>
<script type="module">
import React from "react";
import {createRoot} from "react-dom/client";
import {CutoutStudio} from "/app/components/create/cutout-studio.tsx";
const original=location.origin+"/demo/studio/red-160x90.png";
createRoot(document.querySelector("#editor")).render(React.createElement(CutoutStudio,{
  src:original,layerSource:original,singleOutput:true,
  savedSelection:JSON.parse(sessionStorage.getItem("selection")||"null"),
  upload:async file=>{if(file.type!=="image/png"||!file.size)throw Error("No PNG");return {ok:true,url:location.origin+"/output.png"}},
  onSaved:(_,value)=>sessionStorage.setItem("selection",JSON.stringify(value)),onClose:()=>{}
}));
</script>`));
    });
  }}],optimizeDeps:{include:["react","react-dom/client","react/jsx-runtime","react/jsx-dev-runtime","zod"]}});
let browser;
try {
  await server.listen();
  browser=await chromium.launch({executablePath,headless:true});
  for(const width of [390,820,1440]){
    const page=await browser.newPage({viewport:{width,height:900},hasTouch:width<1000});
    page.on("pageerror",error=>console.error(error.message));
    page.setDefaultTimeout(15000);
    await page.goto(server.resolvedUrls.local[0]+"cutout-check");
    const canvas=page.locator("canvas");
    const alpha=()=>canvas.evaluate(el=>el.getContext("2d").getImageData(80,45,1,1).data[3]);
    const paint=async()=>{
      await page.getByRole("slider",{name:/Brush size/}).press("End");
      await canvas.evaluate(el=>el.scrollIntoView({block:"center",inline:"center"}));
      const box=await canvas.boundingBox();
      const x=box.x+box.width/2, y=box.y+box.height/2;
      if(width<1000) await page.touchscreen.tap(x,y);
      else await page.mouse.click(x,y);
    };
    await canvas.waitFor();
    assert.equal(await alpha(),255);
    await paint();
    await page.waitForFunction(()=>document.querySelector("canvas")?.getContext("2d").getImageData(80,45,1,1).data[3]===0);
    const undo = page.getByRole("button", {name:"Undo", exact:true});
    const redo = page.getByRole("button", {name:"Redo", exact:true});
    const waitForAlpha = value => page.waitForFunction(expected =>
      document.querySelector("canvas")?.getContext("2d").getImageData(80,45,1,1).data[3] === expected, value);
    await undo.click();
    await waitForAlpha(255);
    await page.getByRole("button", {name:/Add subject/}).click();
    assert.equal(await redo.isDisabled(), true);
    await page.getByRole("button", {name:"Subject 1", exact:true}).click();
    await redo.click();
    await waitForAlpha(0);
    await page.evaluate(() => {
      window.addEventListener("keydown", event => {
        if (event.ctrlKey && event.key.toLowerCase() === "z") document.body.dataset.parentUndo = "true";
      });
    });
    await page.keyboard.press("Control+z");
    await waitForAlpha(255);
    await page.keyboard.press("Control+Shift+z");
    assert.equal(await page.locator("body").getAttribute("data-parent-undo"), null);
    await waitForAlpha(0);
    await undo.click();
    await waitForAlpha(255);
    await paint();
    await waitForAlpha(0);
    assert.equal(await redo.isDisabled(), true);
    await page.getByRole("button",{name:"Save cutout",exact:true}).click();
    await page.waitForFunction(()=>sessionStorage.getItem("selection"));
    await page.reload();
    await canvas.waitFor();
    assert.equal(await alpha(),0);
    assert.equal(await undo.isDisabled(), true);
    assert.equal(await redo.isDisabled(), true);
    await page.getByRole("button",{name:"Restore",exact:true}).click();
    await paint();
    await page.waitForFunction(()=>document.querySelector("canvas")?.getContext("2d").getImageData(80,45,1,1).data[3]===255);
    await page.close();
    console.log("Cutout reopen and restore passed",width);
  }
} finally {await browser?.close();await server.close()}
