/** Local real Next previews + native SQL acceptance. Never connects to hosted services. */
import {spawn,spawnSync} from "node:child_process";
import {createWriteStream,existsSync,mkdirSync} from "node:fs";
import {resolve} from "node:path";
const root=process.cwd(),output=process.env.KEBU_GENERATION_OUTPUT_DIR??resolve(".test-output/generation");mkdirSync(output,{recursive:true});
if(!process.env.KEBU_CHROMIUM_EXECUTABLE_PATH||!process.env.KEBU_LOCAL_PGLITE_ROOT)throw Error("Local Chromium and SQL runtime are required.");
const production=process.env.KEBU_GENERATION_PRODUCTION==="1";
if(production&&[".env",".env.local",".env.production",".env.production.local"].some(file=>existsSync(resolve(file)))) {
  throw Error("Use a checkout without application dotenv files for production-mode generation verification.");
}
const forwarded=[
  "PATH","HOME","HTTP_PROXY","HTTPS_PROXY","NO_PROXY","ALL_PROXY",
  "http_proxy","https_proxy","no_proxy","all_proxy","SSL_CERT_FILE","NODE_EXTRA_CA_CERTS","NODE_USE_ENV_PROXY",
  "KEBU_CHROMIUM_EXECUTABLE_PATH","KEBU_LOCAL_PGLITE_ROOT",
];
const inherited=production?Object.fromEntries(forwarded.filter(name=>process.env[name]!==undefined).map(name=>[name,process.env[name]])):process.env;
// The middleware permits plain HTTP on localhost for a disposable production build.
const listenHost=production?"localhost":"127.0.0.1";
const env={...inherited,NEXT_TELEMETRY_DISABLED:"1",NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:38429",NEXT_PUBLIC_SUPABASE_ANON_KEY:"isolated-local-fixture",NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:"",SUPABASE_SERVICE_ROLE_KEY:"isolated-local-service-fixture",SUPABASE_SECRET_KEY:"",SUPABASE_URL:"",DATABASE_URL:"",ANTHROPIC_API_KEY:"",VERCEL_ENV:"",CREATIVE_PREVIEW_SECRET:"isolated-preview-signing-secret-123456789",NODE_OPTIONS:"--max-old-space-size=6144",KEBU_GENERATION_PREVIEW_ORIGIN:`http://${listenHost}:38426`,KEBU_GENERATION_OUTPUT_DIR:output};
const next=resolve("node_modules/next/dist/bin/next");
if(production){
  // Next embeds public Supabase settings at build time. Build with the disposable fixture URL.
  const {status}=spawnSync(process.execPath,[next,"build"],{cwd:root,env,stdio:"inherit"});
  if(status!==0)throw Error("Disposable generation build failed.");
}
const serverMode=production?["start"]:["dev","--webpack"];
const log=createWriteStream(resolve(output,"server.log"));const server=spawn(process.execPath,[next,...serverMode,"--hostname",listenHost,"--port","38426"],{cwd:root,env,stdio:["ignore","pipe","pipe"]});server.stdout.pipe(log);server.stderr.pipe(log);
let tests;
async function stop(child){if(!child||child.exitCode!==null||child.signalCode!==null)return;await new Promise(done=>{const timer=setTimeout(()=>child.kill("SIGKILL"),5000);child.once("close",()=>{clearTimeout(timer);done();});child.kill();});}
try{await new Promise((done,fail)=>{const timer=setTimeout(()=>fail(Error("Local Next startup timeout")),30000);server.stdout.on("data",data=>{if(data.toString().includes("Ready")){clearTimeout(timer);done();}});server.once("exit",code=>{clearTimeout(timer);fail(Error("Local Next exited "+code));});});
 // Compile routes before browser budgets start. No project writes are involved.
 for (const [path, status] of [
   ["/api/generation/preview/invalid", 404],
   ["/generation/builder/" + crypto.randomUUID(), 200],
   ["/generation/preview/" + crypto.randomUUID(), 200],
 ]) {
   const response = await fetch(env.KEBU_GENERATION_PREVIEW_ORIGIN + path, {
     redirect: "manual", signal: AbortSignal.timeout(120000),
   });
   await response.arrayBuffer();
   if (response.status !== status) throw Error("Unexpected local route status " + response.status + " for " + path);
 }
 tests=spawn(process.execPath,[resolve("node_modules/vitest/vitest.mjs"),"run","tests/generation","--reporter=default","--reporter=json",`--outputFile=${resolve(output,"results.json")}`],{cwd:root,env,stdio:"inherit"});const code=await new Promise(done=>tests.on("exit",done));if(code!==0)throw Error("Generation gate failed");
 const {readFileSync}=await import("node:fs");const result=JSON.parse(readFileSync(resolve(output,"results.json"),"utf8"));if(result.numPendingTests||result.numFailedTests||result.numPassedTests<68)throw Error("Incomplete generation acceptance");console.log("GENERATION_LOCAL_RESULT",JSON.stringify({passed:result.numPassedTests,failed:result.numFailedTests,skipped:result.numPendingTests}));
}finally{await stop(tests);await stop(server);log.end();console.log("GENERATION_LOCAL_CLEANUP",JSON.stringify({serverStopped:server.exitCode!==null||server.signalCode!==null,testsStopped:!tests||tests.exitCode!==null||tests.signalCode!==null}));}
