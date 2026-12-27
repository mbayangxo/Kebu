import { createHash } from 'node:crypto';
export const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function rankNiches(niches) {
  return niches.map(n => {
    const samples = n.samples ?? [];
    const unique = new Set(samples.map(s => s.videoId));
    if (unique.size !== samples.length || samples.length < 10 || new Set(samples.map(s=>s.channelId)).size < 3 || samples.some(s=>!s.videoId || !s.channelId || !s.source || !Number.isFinite(s.views) || s.views<0 || !Number.isFinite(s.ageDays) || s.ageDays<=0)) return {name:n.name,status:'insufficient-evidence',score:null};
    const rates = samples.map(s=>s.views/s.ageDays).sort((a,b)=>a-b);
    const median = rates[Math.floor(rates.length/2)];
    return {name:n.name,status:'sampled',medianDailyViews:median,score:Math.log1p(median),sampleCount:samples.length};
  }).sort((a,b)=>(b.score??-1)-(a.score??-1));
}
export function authorizeCost(cents) {
  if (!Number.isSafeInteger(cents) || cents !== 0) throw new Error('Zero additional spending: operation blocked');
}
export function publicationGate(manifest, approval) {
  const checks=['facts','originality','rights','audio','visuals','metadata','disclosure'];
  if (!manifest.videoSha256 || !manifest.channelId || !manifest.title || !manifest.description || !Array.isArray(manifest.sources) || !manifest.sources.length) throw new Error('Incomplete publication manifest');
  if (!checks.every(k=>manifest.review?.[k]===true)) throw new Error('Editorial review incomplete');
  if (!approval?.ownerApproved || approval.manifestHash!==digest(manifest)) throw new Error('Owner approval missing or stale');
  return true;
}
