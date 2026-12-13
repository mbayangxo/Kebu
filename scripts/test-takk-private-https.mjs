import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {createServer} from 'node:http';
import {get} from 'node:https';
import {privateGateway} from './takk-private-https.mjs';

test('QA gateway requires client certificates and preserves application sessions',async t=>{
  const cwd=mkdtempSync(join(tmpdir(),'gateway-'));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const ssl=(...args)=>execFileSync('openssl',args,{cwd,stdio:'pipe'});
  const read=name=>readFileSync(join(cwd,name));
  ssl('req','-new','-x509','-nodes','-newkey','rsa:2048','-days','1','-subj','/CN=TestCA','-keyout','ca.key','-out','ca.pem');
  for(const name of ['client','server']){
    ssl('req','-new','-nodes','-newkey','rsa:2048','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost','-keyout',name+'.key','-out',name+'.csr');
    ssl('x509','-req','-days','1','-CA','ca.pem','-CAkey','ca.key','-CAcreateserial','-copy_extensions','copy','-in',name+'.csr','-out',name+'.pem');
  }
  const listen=async server=>{
    await new Promise(done=>server.listen(0,'127.0.0.1',done));
    t.after(()=>server.close());
    return server.address().port;
  };
  const ca=read('ca.pem');
  const auth={cert:read('client.pem'),key:read('client.key')};
  const gateway=upstreamPort=>listen(privateGateway({origin:'https://localhost',ca,key:read('server.key'),cert:read('server.pem'),upstreamPort}));
  let hits=0;
  const upstreamPort=await listen(createServer((req,res)=>{
    hits++;res.end(req.headers.cookie+' '+req.headers['x-forwarded-proto']);
  }));
  const port=await gateway(upstreamPort);
  const call=options=>new Promise((done,fail)=>{
    get({hostname:'127.0.0.1',servername:'localhost',port,ca,agent:false,headers:{host:'localhost',cookie:'fixture=1'},...options},r=>{
      let data='';r.on('data',b=>data+=b);r.on('end',()=>done([r.statusCode,data]));
    }).on('error',fail);
  });
  await assert.rejects(call({}));
  assert.equal(hits,0);
  assert.deepEqual(await call(auth),[200,'fixture=1 https']);

  // Set this only to a trusted QA standalone directory. No account keys inherited.
  if(process.env.KEBU_TEST_STANDALONE){
    const server=createServer();
    await new Promise(done=>server.listen(0,'127.0.0.1',done));
    const backend=server.address().port;
    await new Promise(done=>server.close(done));
    const child=spawn(process.execPath,['server.js'],{
      cwd:resolve(process.env.KEBU_TEST_STANDALONE),
      env:{PATH:process.env.PATH,HOSTNAME:'127.0.0.1',PORT:String(backend),NODE_ENV:'production',
        NEXT_PUBLIC_SUPABASE_URL:'http://127.0.0.1:54321',NEXT_PUBLIC_SUPABASE_ANON_KEY:'qa-unconnected'},
      stdio:['ignore','pipe','inherit']
    });
    t.after(()=>child.kill());
    await new Promise((done,fail)=>{
      const timer=setTimeout(()=>fail(Error('Standalone startup timed out')),20000);
      child.on('exit',()=>{clearTimeout(timer);fail(Error('Standalone exited'));});
      child.on('error',fail);
      child.stdout.on('data',chunk=>{if(chunk.toString().includes('Ready')){clearTimeout(timer);done();}});
    });
    const appPort=await gateway(backend);
    await assert.rejects(call({port:appPort,path:'/login'}));
    const page=path=>call({...auth,port:appPort,path});
    const [code,html]=await page('/login');
    assert.equal(code,200);
    assert.ok(html.includes('login-email'));
    const asset=html.match(/src="(\/_next\/static\/[^"]+\.js[^"]*)"/)?.[1];
    assert.ok(asset);
    assert.equal((await page(asset))[0],200);
    const [editor]=await page('/create/11111111-1111-4111-8111-111111111111');
    assert.ok([302,303,307,308].includes(editor));
    t.diagnostic('Standalone: private TLS, login HTML, JS and anonymous editor redirect passed');
  }
});
