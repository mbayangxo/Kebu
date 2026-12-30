import {localSupabaseGateway} from "./room-browser-local.mjs";
import {chromium,expect} from "playwright/test";
import {randomUUID} from "node:crypto";
import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
assert.equal(process.env.KEBU_ROOM_DISPOSABLE,"1");
const origin="http://127.0.0.1:39003";
const checkArchive=process.env.KEBU_STUDIO_ARCHIVE_CHECK==="1";
const proxy=await localSupabaseGateway(true,checkArchive);
const b=await chromium.launch({executablePath:process.env.KEBU_CHROMIUM_EXECUTABLE_PATH});
const suffix=randomUUID().slice(0,8),email="studio-"+suffix+"@example.org",pw=randomUUID()+"Z1!";
const business="Local Studio "+suffix,slug="studio"+suffix;
async function fresh(){
  const page=await b.newPage({baseURL:origin,viewport:{width:1440,height:950},serviceWorkers:"block"});
  page.setDefaultTimeout(15000);
  await page.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  page.on("response",res=>{if(res.status()>=400)console.log(res.status(),new URL(res.url()).pathname)});
  return page;
}
let p=await fresh();
const btn=name=>p.getByRole("button",{name,exact:true}).first().click();
const fill=(selector,value)=>p.locator(selector).first().fill(value);
async function submit(path,action,method="POST"){
  const [response]=await Promise.all([p.waitForResponse(r=>new URL(r.url()).pathname===path&&r.request().method()===method),action()]);
  assert.ok(response.ok(),path+" failed with "+response.status());
  return response.json();
}
let design,site;
async function register(){
  await p.goto("/signup");
  await p.getByRole("button",{name:/from the continent/}).click();
  await btn("Continue →");
  await fill('input[placeholder="Your name"]',"Local Studio QA");
  await fill("input[type=email]",email);
  for(const input of await p.locator("input[type=password]").all())await input.fill(pw);
  await submit("/auth/v1/signup",()=>btn("Create account"));
  await expect(p.getByText("Thanks for creating your account")).toBeVisible();
  await p.goto("/business/register");
  await fill("form input[required]",business);
  await p.locator("form select").nth(1).selectOption({index:1});
  await fill("form textarea","Professional design and photography studio");
  await fill("form input[type=email]",email);
  await fill('input[placeholder^="+221"]',"+221770000001");
  await btn("Continue");
  await btn("Choose");
  await btn("Continue");
  await fill("form input","Local Founder");
  await fill("form input[type=email]",email);
  await btn("Continue");
  const created=await submit("/api/businesses",()=>btn("Create draft business"));
  await p.waitForURL("**/business/"+created.business.id);
  console.log("PASS account and draft business");
  await p.goto("/account");
  await submit("/api/me/workspace",()=>p.getByRole("button",{name:new RegExp(business)}).first().click(),"PATCH");
}
async function asset(){
  await p.goto("/studio/new");
  const saved=await submit("/api/create/designs",()=>p.locator("main button").filter({hasText:"Social square"}).first().click());
  design="/studio/"+saved.design.id;
  await p.waitForURL("**"+design);
  await p.locator("button").filter({hasText:/^TText$/}).first().click();
  await fill("textarea","Studio original");
  await fill("input[type=color]","#de7843");
  await submit("/api/create/designs/"+saved.design.id,()=>btn("Save draft"),"PATCH");
  await p.reload();
  await expect(p.getByText("Studio original",{exact:true}).first()).toBeVisible();
  console.log("PASS Studio editing, save and reopen");
}
async function website(){
  await p.goto("/create/new");
  await p.locator("button").filter({hasText:"Blank canvas"}).first().click();
  await p.locator("select").first().selectOption({label:business});
  await fill("input[required]","Local Studio Website");
  await fill("input[placeholder=maylecor]",slug);
  await fill("textarea","Studio photography and design portfolio");
  await submit("/api/projects/create-website",()=>btn("Create & open editor →"));
  await p.waitForURL(/\/create\/[a-f0-9-]{36}/);
  site=new URL(p.url()).pathname;
  console.log("PASS website creation");
}
async function edit(before,after){
  await p.getByText("Text: "+before,{exact:true}).click();
  const text=p.getByLabel("Text",{exact:true}).and(p.locator("textarea"));
  await expect(text).toHaveValue(before);
  await submit(site.replace("/create/","/api/projects/")+"/operations",async()=>{
    await text.fill(after);
    await text.blur();
  });
  await p.reload();
  await expect(p.getByText("Text: "+after,{exact:true})).toBeVisible({timeout:15000});
}
async function visitor(expected,absent){
  const v=await fresh();
  try {
    const response=await v.goto("/sites/"+slug);
    assert.equal(response.status(),200);
    await expect(v.getByText(expected,{exact:true}).first()).toBeVisible();
    await expect(v.getByText(absent,{exact:true})).toHaveCount(0);
  } finally { await v.context().close() }
}
async function signIn(page, email, password){
  await page.goto("/login");
  await page.locator("input[type=email]").fill(email);
  await page.locator("input[type=password]").fill(password);
  await page.locator("form button[type=submit]").click();
  await page.waitForURL(url=>url.pathname!=="/login");
}

async function verifyArchive(){
  const headers={Origin:origin};
  const boards="/api/studio/creative-director/boards";
  const title="Local reference archive";
  const direction="Use warm side lighting and a dark background";
  const created=await p.request.post(boards,{headers,data:{title,items:[{kind:"note",text:direction}]}});
  assert.equal(created.status(),201);
  const {board}=await created.json();
  const archive="/api/studio/creative-director/references?board="+board.id;
  const original=Buffer.from([0,255,128,13,10,20,0,88,204]);
  const saved=await p.request.post(archive,{headers,multipart:{
    kind:"original",notes:"Original source retained",
    file:{name:"source.bin",mimeType:"application/octet-stream",buffer:original},
  }});
  assert.equal(saved.status(),201);
  const {id}=await saved.json();
  const download=archive+"&id="+id;
  const frame=await readFile(new URL("../tests/fixtures/segmentation/skyline-architecture.png",import.meta.url));
  const frameRecord=await p.request.post(archive,{headers,multipart:{
    kind:"frame",notes:"Extracted skyline reference frame",
    file:{name:"skyline-frame.png",mimeType:"image/png",buffer:frame},
  }});
  assert.equal(frameRecord.status(),201);
  const {id:frameId}=await frameRecord.json();
  const decision="Approved warm lighting for campaign production";
  const rejected="Rejected the flat front-lighting direction";
  for (const [kind,notes] of [["decision",decision],["rejected",rejected]]) {
    const entry=await p.request.post(archive,{headers,multipart:{kind,notes}});
    assert.equal(entry.status(),201);
  }
  const newBoard=await p.request.post(boards,{headers,data:{title:"A later reference board"}});
  assert.equal(newBoard.status(),201);
  const reopened=await fresh();
  const stranger=await fresh();
  try {
    await signIn(reopened,email,pw);
    const listing=await reopened.request.get(archive);
    assert.equal(listing.status(),200);
    assert.ok((await listing.json()).items.some(item=>item.id===id));
    const file=await reopened.request.get(download);
    assert.equal(file.status(),200);
    assert.deepEqual(await file.body(),original);

    await reopened.goto("/studio/director?board="+board.id);
    await expect(reopened.getByRole("heading",{name:title,level:2,exact:true})).toBeVisible();
    const [createdCampaign, openedCampaign]=await Promise.all([
      reopened.waitForResponse(res=>new URL(res.url()).pathname==="/api/studio/campaigns" && res.request().method()==="POST"),
      reopened.waitForResponse(res=>/^\/api\/studio\/campaigns\/[a-f0-9-]{36}$/.test(new URL(res.url()).pathname) && res.request().method()==="GET"),
      reopened.getByRole("button",{name:"Create campaign draft",exact:true}).click(),
    ]);
    assert.equal(createdCampaign.status(),200);
    assert.equal(openedCampaign.status(),200);
    const {campaign:draft}=await createdCampaign.json();
    const {campaign:loaded}=await openedCampaign.json();
    assert.equal(loaded.id,draft.id);
    assert.equal(loaded.brief,direction);
    assert.equal(loaded.meta.creativeDirectorBoardId,board.id);
    await reopened.waitForURL("/studio/campaigns/"+draft.id);
    await expect(reopened.getByText(direction,{exact:true})).toBeVisible();
    const campaignApi="/api/studio/campaigns/"+draft.id;
    const [restoredCampaign]=await Promise.all([
      reopened.waitForResponse(res=>new URL(res.url()).pathname===campaignApi && res.request().method()==="GET"),
      reopened.reload(),
    ]);
    assert.equal(restoredCampaign.status(),200);
    assert.equal((await restoredCampaign.json()).campaign.brief,direction);
    await expect(reopened.getByRole("main").getByRole("heading",{name:title,exact:true})).toBeVisible();
    await expect(reopened.getByText(direction,{exact:true})).toBeVisible();

    const [generation]=await Promise.all([
      reopened.waitForResponse(res=>new URL(res.url()).pathname===campaignApi+"/generate-ads" && res.request().method()==="POST"),
      reopened.getByRole("button",{name:"Generate static concepts",exact:true}).click(),
    ]);
    assert.equal(generation.status(),200);
    const generated=await generation.json();
    assert.equal(generated.usedAi,false);
    assert.ok(generated.designs.length>1);
    await expect(reopened.getByRole("heading",{name:"Compare variants",exact:true})).toBeVisible();
    const variant=reopened.getByRole("listitem")
      .filter({has:reopened.getByText(generated.designs[0].title,{exact:true})})
      .filter({has:reopened.getByPlaceholder("Impressions",{exact:true})});
    await variant.getByPlaceholder("Impressions",{exact:true}).fill("1000");
    await variant.getByPlaceholder("Clicks",{exact:true}).fill("40");
    const [savedMetrics]=await Promise.all([
      reopened.waitForResponse(res=>new URL(res.url()).pathname===campaignApi+"/ad-variants" && res.request().method()==="PATCH"),
      variant.getByRole("button",{name:"Save",exact:true}).click(),
    ]);
    assert.equal(savedMetrics.status(),200);

    const reviewApi="/api/create/designs/"+generated.designs[0].id+"/review-items";
    const review=reopened.locator("section")
      .filter({has:reopened.getByRole("heading",{name:"Creative Review",exact:true})})
      .getByRole("listitem").filter({has:reopened.getByText(generated.designs[0].title,{exact:true})});
    const approvalNote="Keep the clearest headline and spacing";
    await review.getByPlaceholder(/^Why/).fill(approvalNote);
    const [approved]=await Promise.all([
      reopened.waitForResponse(res=>new URL(res.url()).pathname.startsWith(reviewApi+"/") && res.request().method()==="PATCH"),
      review.getByRole("button",{name:"Approve",exact:true}).click(),
    ]);
    assert.equal(approved.status(),200);
    const {item: approvedItem}=await approved.json();

    const [reloadedReview]=await Promise.all([
      reopened.waitForResponse(res=>new URL(res.url()).pathname===campaignApi && res.request().method()==="GET"),
      reopened.reload(),
    ]);
    assert.equal(reloadedReview.status(),200);
    const {reviewItemsByDesign}=await reloadedReview.json();
    const persistedReview=reviewItemsByDesign[generated.designs[0].id].find(item=>item.id===approvedItem.id);
    assert.equal(persistedReview?.decision,"approved");
    assert.equal(persistedReview?.decision_note,approvalNote);
    await expect(review.getByText("approved",{exact:true})).toBeVisible();
    await expect(review.getByText(approvalNote)).toBeVisible();
    await expect(variant.getByPlaceholder("Impressions",{exact:true})).toHaveValue("1000");
    await expect(variant.getByPlaceholder("Clicks",{exact:true})).toHaveValue("40");

    await reopened.getByRole("link",{name:"Open source board and reference archive",exact:true}).click();
    await reopened.waitForURL(url=>url.pathname==="/studio/director" && url.searchParams.get("board")===board.id);
    await expect(reopened.getByRole("heading",{name:title,level:2,exact:true})).toBeVisible();
    const linkedFile=await reopened.request.get(download);
    assert.equal(linkedFile.status(),200);
    assert.deepEqual(await linkedFile.body(),original);
    const archivePanel=reopened.locator("details").filter({hasText:"Reference archive"});
    await archivePanel.locator("summary").click();
    await expect(archivePanel.getByText(decision,{exact:true})).toBeVisible();
    await expect(archivePanel.getByText(rejected,{exact:true})).toBeVisible();
    const frameLink=archivePanel.getByRole("link",{name:"skyline-frame.png",exact:true});
    await expect(frameLink).toHaveAttribute("href",archive+"&id="+frameId);
    const frameDownload=await reopened.request.get(archive+"&id="+frameId);
    assert.equal(frameDownload.status(),200);
    assert.deepEqual(await frameDownload.body(),frame);
    await archivePanel.getByLabel("Show records").selectOption("rejected");
    await expect(archivePanel.getByText(rejected,{exact:true})).toBeVisible();
    await expect(archivePanel.getByText(decision,{exact:true})).toHaveCount(0);

    const outsider="stranger-"+suffix+"@example.org";
    const signup=await stranger.request.post("/auth/v1/signup",{data:{email:outsider,password:pw}});
    assert.ok(signup.ok());
    await signIn(stranger,outsider,pw);
    assert.equal((await stranger.request.get(download)).status(),404);
    assert.equal((await stranger.request.get(archive+"&id="+frameId)).status(),404);
    assert.equal((await stranger.request.get(archive)).status(),404);
    assert.equal((await stranger.request.get(boards+"?id="+board.id)).status(),404);
    const denied=await stranger.request.post("/api/studio/campaigns",{headers,data:{sourceBoardId:board.id}});
    assert.equal(denied.status(),404);
    assert.equal((await stranger.request.get(campaignApi+"/ad-variants")).status(),404);
    const hiddenReviews=await stranger.request.get(reviewApi);
    assert.equal(hiddenReviews.status(),200);
    assert.deepEqual((await hiddenReviews.json()).items,[]);
    const contributionEmail="contributor-"+suffix+"@example.org";
    const contributor=await fresh();
    try {
      assert.ok((await contributor.request.post("/auth/v1/signup",{data:{email:contributionEmail,password:pw}})).ok());
      await signIn(contributor,contributionEmail,pw);
      await reopened.goto(campaignApi.slice(4));
      await reopened.getByRole("textbox",{name:"Contributor email"}).fill(contributionEmail);
      await reopened.getByRole("button",{name:"Create invitation",exact:true}).click();
      const inviteLink=reopened.getByRole("textbox",{name:"Invitation link"});
      await expect(inviteLink).toBeVisible();
      const inviteUrl=new URL(await inviteLink.inputValue());
      const upload=campaignApi+"/ugc-submissions/upload";
      const multipart={
        invite:inviteUrl.searchParams.get("invite"),
        name:"Local contributor",
        file:{name:"reference.png",mimeType:"image/png",buffer:frame},
      };
      const wrongAccount=await stranger.request.post(upload,{headers,multipart:{...multipart,consent:"yes"}});
      assert.equal(wrongAccount.status(),404,(await wrongAccount.json()).error);
      assert.equal((await contributor.request.post(upload,{headers,multipart})).status(),400);

      await contributor.goto(inviteUrl.href);
      await contributor.getByLabel("Your name").fill(multipart.name);
      await contributor.locator("input[type=file]").setInputFiles({
        name:"reference.png", mimeType:"image/png", buffer:frame,
      });
      await contributor.getByRole("checkbox").check();
      const [submission]=await Promise.all([
        contributor.waitForResponse(res=>new URL(res.url()).pathname===upload && res.request().method()==="POST"),
        contributor.getByRole("button",{name:"Submit",exact:true}).click(),
      ]);
      const submissionResult=await submission.json();
      assert.equal(submission.status(),201,submissionResult.error);
      const {id:submissionId}=submissionResult;
      await expect(contributor.getByRole("heading",{name:"Thank you!"})).toBeVisible();
      assert.equal((await contributor.request.post(upload,{headers,multipart:{...multipart,consent:"yes"}})).status(),404);

      const media=campaignApi+"/ugc-submissions/"+submissionId+"/media";
      for (const page of [reopened,contributor]) {
        const saved=await page.request.get(media);
        assert.equal(saved.status(),200);
        assert.deepEqual(await saved.body(),frame);
      }
      assert.equal((await stranger.request.get(media)).status(),404);
      const intake=campaignApi+"/ugc-submissions";
      const waitForIntake=()=>reopened.waitForResponse(res=>new URL(res.url()).pathname===intake && res.request().method()==="GET");
      const [queue]=await Promise.all([waitForIntake(),reopened.reload()]);
      assert.equal(queue.status(),200);
      assert.ok((await queue.json()).items.some(item=>item.id===submissionId && item.status==="pending"));
      const entry=reopened.getByRole("listitem").filter({has:reopened.getByText(multipart.name,{exact:true})});
      await expect(entry).toBeVisible();
      const adImages={format:"ugc",platform:"instagram_feed",conceptCount:1,productImageUrl:new URL(media,origin).href};
      assert.equal((await reopened.request.post(campaignApi+"/generate-ads",{headers,data:adImages})).status(),403);
      const [approval,updatedQueue]=await Promise.all([
        reopened.waitForResponse(res=>new URL(res.url()).pathname===intake+"/"+submissionId && res.request().method()==="PATCH"),
        waitForIntake(),
        entry.getByRole("button",{name:"Approve",exact:true}).click(),
      ]);
      assert.equal(approval.status(),200);
      assert.equal(updatedQueue.status(),200);
      assert.ok((await updatedQueue.json()).items.some(item=>item.id===submissionId && item.status==="approved"));
      await expect(entry.getByText("approved",{exact:true})).toBeVisible();
      await entry.getByRole("button",{name:"Use as product photo",exact:true}).click();
      const adSection=reopened.getByRole("region",{name:"Advertising & Campaign Studio"});
      await adSection.getByRole("combobox",{name:"Format",exact:true}).selectOption("ugc");
      await adSection.getByRole("combobox",{name:"Platform",exact:true}).selectOption("instagram_feed");
      await adSection.getByRole("spinbutton",{name:"Concepts"}).fill("1");
      await expect(adSection.getByRole("checkbox",{name:"Use Yandé for concept copy"})).not.toBeChecked();
      const [reused]=await Promise.all([
        reopened.waitForResponse(res=>new URL(res.url()).pathname===campaignApi+"/generate-ads"),
        adSection.getByRole("button",{name:"Generate ugc-style concepts",exact:true}).click(),
      ]);
      const reuseResult=await reused.json();
      assert.equal(reused.status(),200,reuseResult.error);
      assert.equal(reused.request().postDataJSON().useAi,false);
      assert.equal(reuseResult.usedAi,false);
      console.log("PASS scoped UGC invitation, explicit consent, private readback and manual approved-image reuse");
    } finally {
      await contributor.context().close();
    }
    console.log("PASS campaign creative review, approval note persisted and cross-account isolation");
    console.log("PASS campaign variant comparison, persisted edits and account isolation without AI");
    console.log("PASS Creative Director to Campaign draft, source link, reopen and cross-account denial");
    console.log("PASS original and frame bytes, preserved decisions, fresh sign-in and account isolation through real Supabase Storage");
  } finally {
    await reopened.context().close();
    await stranger.context().close();
  }
}

async function verifyJourney(){
  await register();
  await asset();
  await website();
  const path=site.replace("/create/","/api/projects/");
  await btn("Import from Studio");
  await p.getByRole("button",{name:/Review Untitled Social square/i}).click();
  await submit(path+"/operations",()=>btn("Add page as section"));
  await edit("Studio original","Edition one");
  await p.goto("/account");
  await p.getByTestId("account-sign-out").click();
  await p.waitForURL(origin+"/");
  await p.context().close();
  p=await fresh();
  await signIn(p,email,pw);
  await p.goto(site);
  await expect(p.getByText("Text: Edition one",{exact:true})).toBeVisible({timeout:15000});
  console.log("PASS native editable import and fresh sign-in");
  await submit(path+"/publish",()=>btn("Publish"));
  await visitor("Edition one","Edition two");
  await edit("Edition one","Edition two");
  await visitor("Edition one","Edition two");
  await submit(path+"/publish",()=>btn("Publish changes"));
  await visitor("Edition two","Edition one");
  console.log("PASS local publish, draft isolation and republish");
  await btn("History");
  p.once("dialog",d=>d.message().startsWith("Restore version 2 ")?d.accept():d.dismiss());
  await submit(path+"/versions/restore",()=>p.getByRole("button",{name:"Restore",exact:true}).nth(1).click());
  await p.reload();
  await expect(p.getByText("Text: Edition one",{exact:true})).toBeVisible({timeout:15000});
  await visitor("Edition two","Edition one");
  await p.goto(design);
  await expect(p.getByText("Studio original",{exact:true}).first()).toBeVisible();
  console.log("PASS restored draft, retained public version and original Studio document");
}
try {
  await verifyJourney();
  if(checkArchive) await verifyArchive();
} finally {
  await b.close();
  proxy.closeAllConnections();
  proxy.close();
}
