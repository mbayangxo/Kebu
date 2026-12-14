import {build} from 'vite';
import {readFileSync as read,writeFileSync as write,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
const dir=process.argv[2]||'/tmp/portfolio';
mkdirSync(dir,{recursive:true});
const photo='data:image/jpeg;base64,'+read('public/templates/maylecor/portrait.jpg','base64');
const logo='data:image/png;base64,'+read('public/templates/maylecor/logo-stacked.png','base64');
const bundle=await build({configFile:false,publicDir:false,define:{'process.env.NODE_ENV':'"production"'},build:{write:false,lib:{entry:resolve('kebu-sites/collection/may.jsx'),name:'May',formats:['iife']}}});
const out=[bundle].flat()[0].output;
const css=out.find(x=>x.fileName.endsWith('.css')).source;
let js=out.find(x=>x.type==='chunk').code;
for(const file of ['press-photoshoot.png','yaw-laa-taan-cover.png','may-figure.png']){
 const path='/templates/maylecor/'+file;
 js=js.replaceAll(path,'data:image/png;base64,'+read('public'+path,'base64'));
}
write(dir+'/May-Lecor.html',`<!doctype html><html lang="en"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>May Lècor</title><style>body{margin:0}${css}</style><div id="root"></div><script>${js.replaceAll('PHOTO_ASSET',photo).replaceAll('LOGO_ASSET',logo)}</script></html>`);
for(const name of ['K-Direction','NDAOAN','DKLNS','Mayjor-Good']){
 const path=name==='Mayjor-Good'?'public/templates/maylecor/for-the-mayjor-good.html':'kebu-sites/collection/'+name+'.html';
 let html=read(path,'utf8');
 for(const file of ['press-photoshoot.png','yaw-laa-taan-cover.png']){
  const src='/templates/maylecor/'+file;
  if(html.includes(src))html=html.replaceAll(src,'data:image/png;base64,'+read('public'+src,'base64'));
 }
 write(dir+'/'+name+'.html',html.replaceAll('/templates/maylecor/portrait.jpg',photo));
}
