import {rankNiches,authorizeCost} from './core.mjs';
import {readFile,writeFile} from 'node:fs/promises';
export async function research(queries,key,fetcher=fetch){
 authorizeCost(0);
 if(!key) throw Error('YouTube API key required; use approved free quota only');
 if(!Array.isArray(queries)||queries.length>10||queries.some(q=>typeof q!=='string'||!q.trim())) throw Error('Maximum ten nonempty queries per run');
 async function get(resource,params){
  const url=new URL('https://www.googleapis.com/youtube/v3/'+resource);
  for(const [k,v] of Object.entries({...params,key})) url.searchParams.set(k,v);
  const r=await fetcher(url,{signal:AbortSignal.timeout(30000)});
  if(!r.ok) throw Error('YouTube API status '+r.status);
  return r.json();
 }
 const results=[];
 for(const name of queries){
  const search=await get('search',{part:'snippet',q:name,type:'video',maxResults:'50',order:'relevance',publishedAfter:new Date(Date.now()-90*86400000).toISOString()});
  const ids=[...new Set((search.items??[]).map(x=>x.id?.videoId).filter(Boolean))];
  const data=ids.length?await get('videos',{part:'snippet,statistics,contentDetails',id:ids.join(',')}):{items:[]};
  results.push({name,samples:(data.items??[]).filter(x=>x.statistics?.viewCount!=null).map(x=>({videoId:x.id,channelId:x.snippet.channelId,source:'https://www.youtube.com/watch?v='+x.id,views:Number(x.statistics.viewCount),ageDays:Math.max(1,(Date.now()-Date.parse(x.snippet.publishedAt))/86400000),title:x.snippet.title,observedAt:new Date().toISOString()}))});
 }
 return {observedAt:new Date().toISOString(),method:'90-day relevance search; nonrandom sample; not a revenue forecast',results,ranking:rankNiches(results)};
}
if(process.argv[1] && import.meta.url===new URL('file://'+process.argv[1]).href){
 const queries=JSON.parse(await readFile(process.argv[2],'utf8'));
 await writeFile(process.argv[3],JSON.stringify(await research(queries,process.env.YOUTUBE_API_KEY),null,2),{mode:0o600});
}
