import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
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
  let hits=0;
  const upstreamPort=await listen(createServer((req,res)=>{
    hits++;res.end(req.headers.cookie+' '+req.headers['x-forwarded-proto']);
  }));
  const ca=read('ca.pem');
  const port=await listen(privateGateway({origin:'https://localhost',ca,key:read('server.key'),cert:read('server.pem'),upstreamPort}));
  const call=options=>new Promise((done,fail)=>{
    get({hostname:'127.0.0.1',servername:'localhost',port,ca,agent:false,headers:{host:'localhost',cookie:'fixture=1'},...options},r=>{
      let data='';r.on('data',b=>data+=b);r.on('end',()=>done([r.statusCode,data]));
    }).on('error',fail);
  });
  await assert.rejects(call({}));
  assert.equal(hits,0);
  assert.deepEqual(await call({cert:read('client.pem'),key:read('client.key')}),[200,'fixture=1 https']);
});
