import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
const dir=process.argv[2]||'/tmp/portfolio';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/tmp/chromium'});
try{
for(const width of [390,820,1366]){
 const page=await browser.newPage({viewport:{width,height:width===390?844:860}});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 for(const file of readdirSync(dir).filter(x=>x.endsWith('.html'))){
 await page.goto('file://'+dir+'/'+file);
 await page.waitForSelector('section',{timeout:3000});
 if(process.env.TEST_FONTS){
 for(const [name,path] of [['Georgia','DejaVuSerif'],['Arial','DejaVuSans'],['TestMono','DejaVuSansMono']]){
 await page.evaluate(async ([family,src])=>{
 const face=new FontFace(family,"url(data:font/ttf;base64,"+src+")");
 document.fonts.add(await face.load());
 },[name,readFileSync('/usr/share/fonts/truetype/dejavu/'+path+'.ttf','base64')]);
 }
 await page.addStyleTag({content:'small,button,input,select,code{font-family:TestMono!important}body{font-family:Arial}'});
 }
 assert.ok(await page.evaluate(()=>document.body.innerText.trim().length>5),'no visible text');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),file+width);
 const snap=async n=>page.screenshot({path:'/tmp/'+file+width+n+'.jpg'});
 await snap(0);
 if(file==='May-Lecor.html'){
 for(const i of [1,2,3,0]){
 await page.evaluate(n=>scrollTo(0,(document.documentElement.scrollHeight-innerHeight)*[0,.12,.25,1][n]),i);
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>r())))));
 assert.equal(await page.locator('section:not([inert])').getAttribute('class'),['ml-cover','ml-cover','ml-bio','ml-finale'][i]);
 await snap(i);
 }
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.waitForSelector('.ml-bio:not([inert])',{timeout:2000});
 await page.emulateMedia({reducedMotion:'no-preference'});
 }
 const click=s=>page.locator(s).click({timeout:2000});
 if(file==='Museum.html'){
 await page.fill('input','ceebu');assert.equal(await page.locator('article').count(),1);
 await click('article button');await click('#save');await click('#next');assert.equal(await page.textContent('h3'),'Xooy');
 await page.keyboard.press('Escape');await page.fill('input','');await click('nav button:last-child');
 assert.equal(await page.locator('article').count(),1);
 }
 if(file==='K-Direction.html'){
 await click('#departures button');assert.ok(await page.locator('#ticket a').isVisible());await page.locator("#ticket").evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));await snap(1);await page.keyboard.press('Escape');assert.ok(await page.locator('#start button').isVisible());
 }
 if(file==='NDAOAN.html'){
 await click('#dial');assert.equal(await page.textContent('h1'),'Shutters');await click('#cinema');assert.ok(await page.locator('body.cinema').count());await page.keyboard.press('Escape');assert.equal(await page.locator('body.cinema').count(),0);await click('#play');assert.equal(await page.textContent('#play'),'Play');
 assert.ok(await page.locator('canvas').isHidden());await page.keyboard.press('ArrowLeft');assert.equal(await page.textContent('h1'),'Eclipse');
 }
 if(file==='DKLNS.html'){
 await click('nav button:nth-child(3)');await click('.single:visible');assert.ok(await page.locator('dialog').isVisible());await page.keyboard.press('Escape');await click('#reset');
 const c=page.locator('.card').first();const box=await c.boundingBox();
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+box.width/2+50,box.y+box.height/2+40,{steps:5});await page.mouse.up();
 assert.ok((await c.boundingBox()).x>box.x+20);assert.ok(!await page.locator('dialog').isVisible());
 await c.focus();const x=await c.evaluate(e=>e.offsetLeft);await page.keyboard.press('ArrowRight');assert.ok(await c.evaluate(e=>e.offsetLeft)>x);await page.keyboard.press('Enter');assert.ok(await page.locator('dialog').isVisible());await page.keyboard.press('Escape');
 }
 if(file==='OUEST.html'){await click('footer button:last-child');assert.equal(await page.textContent('h2'),'At the loom.');await page.keyboard.press('ArrowLeft')}
 if(file==='Mayjor-Good.html'){await click('details:last-child summary');assert.ok(await page.locator('details:last-child p').isVisible())}
 console.log(file,width,'ok');
 }
 assert.deepEqual(errors,[]);
 await page.close();
}
}finally{await browser.close()}
