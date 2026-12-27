import {spawn} from 'node:child_process';
import {mkdtemp,readFile,writeFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {authorizeCost} from './core.mjs';
function run(bin,args){return new Promise((ok,fail)=>{const p=spawn(bin,args,{stdio:['ignore','pipe','pipe']});let out='',err='';p.stdout.on('data',d=>out+=d);p.stderr.on('data',d=>err=(err+d).slice(-4000));p.on('error',fail);p.on('close',c=>c===0?ok(out):fail(Error(bin+' failed: '+err)));});}
export async function render(project,output){
 authorizeCost(0);
 if(!Array.isArray(project.scenes)||!project.scenes.length||project.scenes.length>100)throw Error('Invalid scene count');
 const dir=await mkdtemp(join(tmpdir(),'media-lab-'));
 try{
  const parts=[];
  for(const [i,s] of project.scenes.entries()){
   if(!s.visual||!s.narration||!s.rightsEvidence||!s.script||!s.sources?.length)throw Error('Incomplete scene '+i);
   const duration=Number(await run('ffprobe',['-v','error','-show_entries','format=duration','-of','default=noprint_wrappers=1:nokey=1',resolve(s.narration)]));
   if(!Number.isFinite(duration)||duration<=0||duration>600)throw Error('Invalid narration duration');
   const part=join(dir,i+'.mp4');
   const image=/\.(png|jpg|jpeg|webp)$/i.test(s.visual);
   await run('ffmpeg',['-nostdin','-y',...(image?['-loop','1']:['-stream_loop','-1']),'-i',resolve(s.visual),'-i',resolve(s.narration),'-map','0:v:0','-map','1:a:0','-vf','scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30','-af','loudnorm=I=-16:TP=-1.5:LRA=11','-t',String(duration),'-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-ar','48000','-ac','2',part]);
   parts.push(part);
  }
  const list=join(dir,'concat.txt');await writeFile(list,parts.map(p=>"file '"+p+"'").join('\n'));
  await run('ffmpeg',['-nostdin','-y','-f','concat','-safe','0','-i',list,'-c','copy','-movflags','+faststart',resolve(output)]);
  return {bytes:(await stat(output)).size,videoSha256:createHash('sha256').update(await readFile(output)).digest('hex')};
 }finally{await rm(dir,{recursive:true,force:true});}
}
