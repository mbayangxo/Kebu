import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {publicationGate,authorizeCost} from './core.mjs';
export async function uploadPrivate(file,manifest,approval,token,fetcher=fetch){
 authorizeCost(0);publicationGate(manifest,approval);
 if(!token)throw Error('Owner OAuth token required');
 const bytes=await readFile(file);
 if(createHash('sha256').update(bytes).digest('hex')!==manifest.videoSha256)throw Error('Video changed after approval');
 const headers={Authorization:'Bearer '+token};
 const identity=await fetcher('https://www.googleapis.com/youtube/v3/channels?part=id&mine=true',{headers});
 if(!identity.ok)throw Error('Channel verification failed');
 const channels=(await identity.json()).items??[];
 if(channels.length!==1||channels[0].id!==manifest.channelId)throw Error('Authorized channel mismatch');
 const init=await fetcher('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',{method:'POST',headers:{...headers,'Content-Type':'application/json','X-Upload-Content-Type':'video/mp4','X-Upload-Content-Length':String(bytes.length)},body:JSON.stringify({snippet:{title:manifest.title,description:manifest.description},status:{privacyStatus:'private',selfDeclaredMadeForKids:manifest.madeForKids===true,containsSyntheticMedia:manifest.syntheticMedia===true}})});
 if(!init.ok)throw Error('Upload initialization failed: '+init.status);
 const location=init.headers.get('location');
 if(!location||new URL(location).origin!=='https://www.googleapis.com')throw Error('Unexpected upload endpoint');
 const response=await fetcher(location,{method:'PUT',headers:{...headers,'Content-Type':'video/mp4'},body:bytes});
 if(!response.ok)throw Error('Upload not confirmed; inspect YouTube Studio before retrying');
 const result=await response.json();
 if(!result.id)throw Error('Missing video ID; inspect Studio before retrying');
 return {videoId:result.id,privacy:'private'};
}
