// Dedicated QA host only. Loopback upstream; no public webhook exceptions.
import {createServer} from 'node:https';
import {request} from 'node:http';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

export function privateGateway({origin, cert, key, ca, upstreamPort}) {
  const target = new URL(origin);
  if (target.protocol !== 'https:' || target.origin !== origin || !ca || !key || !cert)
    throw Error('Expected a bare HTTPS origin, server certificate, key and private client CA');
  if (!Number.isInteger(upstreamPort) || upstreamPort < 1 || upstreamPort > 65535)
    throw Error('Invalid loopback port');
  return createServer({cert,key,ca,requestCert:true,rejectUnauthorized:true,minVersion:'TLSv1.2'}, (req,res)=>{
    if (req.headers.host !== target.host || !req.url.startsWith('/') || req.url.startsWith('//')) {
      res.writeHead(400).end(); return;
    }
    const headers = {...req.headers};
    for (const name of Object.keys(headers)) {
      if (/^(forwarded$|x-forwarded-|x-real-ip$|x-vercel-|proxy-|connection$|upgrade$)/i.test(name)) delete headers[name];
    }
    headers['x-forwarded-proto']='https';
    headers['x-forwarded-host']=target.host;
    headers['x-forwarded-for']=req.socket.remoteAddress;
    const upstream = request({hostname:'127.0.0.1',port:upstreamPort,method:req.method,path:req.url,headers},response=>{
      res.writeHead(response.statusCode, {...response.headers,'cache-control':'private, no-store'});
      response.on('error',()=>res.destroy());
      response.pipe(res);
    });
    upstream.on('error',()=>{if(!res.headersSent)res.writeHead(502).end();else res.destroy();});
    upstream.setTimeout(90000,()=>upstream.destroy());
    res.on('close',()=>upstream.destroy());
    req.pipe(upstream);
  });
}
if (process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const env=process.env;
  const server=privateGateway({origin:env.TAKK_PRIVATE_ORIGIN,cert:readFileSync(env.TAKK_TLS_CERT),
    key:readFileSync(env.TAKK_TLS_KEY),ca:readFileSync(env.TAKK_CLIENT_CA),upstreamPort:Number(env.TAKK_UPSTREAM_PORT)});
  server.listen(Number(env.TAKK_HTTPS_PORT || 8443),env.TAKK_BIND_ADDRESS || '127.0.0.1');
}
