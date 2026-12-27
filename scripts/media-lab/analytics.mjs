import {authorizeCost} from './core.mjs';
export async function analytics({channelId,startDate,endDate,token},fetcher=fetch){
 authorizeCost(0);
 if(!token||!channelId||!/^\d{4}-\d{2}-\d{2}$/.test(startDate)||!/^\d{4}-\d{2}-\d{2}$/.test(endDate)||startDate>endDate)throw Error('Invalid analytics request');
 const headers={Authorization:'Bearer '+token};
 const identity=await fetcher('https://www.googleapis.com/youtube/v3/channels?part=id&mine=true',{headers});
 if(!identity.ok||!(await identity.json()).items?.some(x=>x.id===channelId))throw Error('Channel identity not verified');
 const url=new URL('https://youtubeanalytics.googleapis.com/v2/reports');
 for(const [k,v] of Object.entries({ids:'channel=='+channelId,startDate,endDate,metrics:'views,estimatedMinutesWatched,averageViewDuration,subscribersGained',dimensions:'video',sort:'-views',maxResults:'200'}))url.searchParams.set(k,v);
 const res=await fetcher(url,{headers,signal:AbortSignal.timeout(30000)});
 if(!res.ok)throw Error('Analytics unavailable: '+res.status);
 const data=await res.json();
 const columns=data.columnHeaders?.map(x=>x.name)??[];
 const rows=(data.rows??[]).map(row=>Object.fromEntries(columns.map((c,i)=>[c,row[i]])));
 return {channelId,startDate,endDate,observedAt:new Date().toISOString(),rows,complete:rows.length<200};
}
export function recommend(report){
 const eligible=report.rows.filter(r=>Number(r.views)>=1000&&Number.isFinite(Number(r.averageViewDuration)));
 if(eligible.length<5)return {status:'insufficient-data',action:'Continue collecting observations; do not abandon the channel.'};
 return {status:'observational',action:'Review high and low watch-duration videos with comparable lengths and traffic sources before testing a single creative change.',videoIds:eligible.sort((a,b)=>b.averageViewDuration-a.averageViewDuration).slice(0,3).map(r=>r.video)};
}
