// Closed-form curves keep scrubbing deterministic in either direction.
export function physicalMotion(kind:"settle"|"bounce", progress:number){
  const t=Number.isFinite(progress)?Math.min(1,Math.max(0,progress)):0;
  if(t===0||t===1)return t;
  if(kind==="settle"){
    // Critically damped unit step, normalized to reach the authored endpoint.
    return (1-(1+8*t)*Math.exp(-8*t))/(1-9*Math.exp(-8));
  }
  // Constant gravity, coefficient of restitution 0.5, three rebounds.
  const time=t*2.75;
  if(time<=1)return time*time;
  let start=1;
  for(const duration of [1,.5,.25]){
    const elapsed=time-start;
    if(elapsed<=duration)return 1-elapsed*(duration-elapsed);
    start+=duration;
  }
  return 1;
}
