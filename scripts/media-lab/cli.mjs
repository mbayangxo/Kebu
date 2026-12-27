import {readFile,writeFile} from 'node:fs/promises';
import {research} from './research.mjs';
import {render} from './render.mjs';
import {uploadPrivate} from './publish.mjs';
import {analytics,recommend} from './analytics.mjs';
import {digest,publicationGate} from './core.mjs';
const read=async p=>JSON.parse(await readFile(p,'utf8'));
const save=(p,v)=>writeFile(p,JSON.stringify(v,null,2)+'\n',{mode:0o600,flag:'wx'});
const [cmd,...args]=process.argv.slice(2);
try{
 switch(cmd){
 case 'research': await save(args[1],await research(await read(args[0]),process.env.YOUTUBE_API_KEY));break;
 case 'render': await save(args[2],await render(await read(args[0]),args[1]));break;
 case 'review-hash': console.log(digest(await read(args[0])));break;
 case 'verify': publicationGate(await read(args[0]),await read(args[1]));console.log('Manifest gate passed; editorial claims still require human verification');break;
 case 'upload-private': {const result=await uploadPrivate(args[0],await read(args[1]),await read(args[2]),process.env.YOUTUBE_ACCESS_TOKEN);console.log(JSON.stringify(result));await save(args[3],result);break;}
 case 'analytics': {const report=await analytics({...await read(args[0]),token:process.env.YOUTUBE_ACCESS_TOKEN});await save(args[1],{report,recommendation:recommend(report)});break;}
 default: throw Error('Commands: research queries.json result.json | render project.json video.mp4 render.json | review-hash manifest.json | verify manifest.json approval.json | upload-private video.mp4 manifest.json approval.json receipt.json | analytics request.json report.json');
 }
}catch(e){console.error(e.message);process.exitCode=1;}
