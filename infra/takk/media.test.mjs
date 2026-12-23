import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {once} from 'node:events'
import {serve} from './media.mjs'

test('media ranges, tenant attribution, thresholds and stage isolation',async t=>{
  const dir=await mkdtemp(tmpdir()+'/media-')
  const root=dir+'/public',database=dir+'/usage.sqlite'
  t.after(()=>rm(dir,{recursive:true,force:true}))
  const assets=[]
  for(const business of ['may','house']){
    await mkdir(root+'/'+business,{recursive:true})
    await writeFile(root+'/'+business+'/a.mp4','0123456789')
    assets.push({business,file:'a.mp4'})
  }
  const config={environment:'qa',database,root,limit:20,assets}
  await assert.rejects(serve(config,'production'),/stage/)
  await assert.rejects(serve({...config,assets:[{business:'may',file:'../a.mp4'}]},'qa'),/asset/)
  const warnings=[]
  for(let i=0;i<2;i++){
    const server=await serve(config,'qa',line=>warnings.push(JSON.parse(line).percent))
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    try{
      const get=(path,range,method='GET')=>fetch('http://127.0.0.1:'+server.address().port+path,{method,headers:range?{range}:{}})
      const a='/may/a.mp4'
      const r=await get(a+'?private=test','bytes=1-3')
      assert.equal(r.status,206)
      assert.equal(r.headers.get('content-range'),'bytes 1-3/10')
      assert.equal(await r.text(),'123')
      assert.equal(await (await get(a,'bytes=-2')).text(),'89')
      assert.equal(await (await get(a,'bytes=8-')).text(),'89')
      assert.equal((await get(a,'bytes=10-')).status,416)
      assert.equal((await get(a,'bytes=1-2,4-5')).status,416)
      assert.equal((await get(a,null,'POST')).status,405)
      assert.equal((await get('/may/private.mp4')).status,404)
      assert.equal((await get(a,null,'HEAD')).headers.get('content-length'),'10')
      for(let j=0;j<2;j++)assert.equal(await (await get('/house/a.mp4')).text(),'0123456789')
    }finally{await new Promise(resolve=>server.close(resolve))}
  }
  assert.deepEqual(warnings,[50,70,85,95,100])
  await assert.rejects(serve({...config,environment:'production'},'production'),/another stage/)
  const db=new DatabaseSync(database,{readOnly:true})
  assert.deepEqual(db.prepare('SELECT business,sum(requests),sum(bytes) FROM usage GROUP BY business ORDER BY business').all().map(Object.values),[['@unknown',2,0],['house',4,40],['may',14,14]])
  db.close()
})