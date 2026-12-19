import {createInterface} from "node:readline";
import {pathToFileURL} from "node:url";

// Read only normalized, non-overlapping counts from the trusted ingress for ONE billing window.
// Do not forward cookies, tokens, query strings or identifying visitor data.
export function business(host,path){
  const name=host.toLowerCase().split(":")[0];
  const route=path.split(/[?#]/)[0];
  if(name==="www.maylecor.com"||name==="maylecor.com")
    return route==="/templates/maylecor/for-the-mayjor-good.html"?"Mayjor":"May";
  if(name==="www.k-direction.com"||name==="k-direction.com")return "K Direction";
  if(name==="alkebulan-platform.vercel.app"){
    if(/^\/ndaoan-house(\/|$)/.test(route))return "NDAOAN";
    if(/^\/dklns-studio(\/|$)/.test(route))return "DKLNS";
    return "Platform / shared";
  }
  return "Unattributed";
}

export function budget(limit){
  if(!Number.isSafeInteger(limit)||limit<=0)throw Error("A positive request allowance is required");
  let total=0;
  const groups=new Map();
  return {
    add({host,path,environment,count=1}){
      if(typeof host!=="string"||!host||typeof path!=="string"||!path.startsWith("/")||
         !["production","preview","qa","unknown"].includes(environment)||
         !Number.isSafeInteger(count)||count<1||!Number.isSafeInteger(total+count))throw Error("Invalid usage row");
      const key=environment+" · "+business(host,path);
      groups.set(key,(groups.get(key)||0)+count);
      total+=count;
    },
    report(){
      if(!total)throw Error("No usage data received");
      return {total,limit,remaining:Math.max(0,limit-total),percent:Number((100*total/limit).toFixed(2)),
        thresholds:[50,70,85,95,100].filter(n=>BigInt(total)*100n>=BigInt(limit)*BigInt(n)),
        groups:Object.fromEntries([...groups].sort((a,b)=>b[1]-a[1]))};
    }
  };
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const meter=budget(Number(process.env.REQUEST_LIMIT));
  let lineNumber=0;
  for await(const line of createInterface({input:process.stdin})){
    lineNumber++;
    if(!line.trim())continue;
    try{meter.add(JSON.parse(line))}catch{throw Error("Invalid usage row "+lineNumber)}
  }
  const result=meter.report();
  console.log(JSON.stringify(result,null,2));
  if(result.thresholds.length){
    console.error("Request allowance threshold reached: "+result.thresholds.at(-1)+"%");
    process.exitCode=2;
  }
}
