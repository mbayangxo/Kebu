import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {ledger} from './usage.mjs'
import {serve} from './media.mjs'

async function setup(t,server) {
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  return 'http://127.0.0.1:'+server.address().port
}
async function temp(t) {
  const dir=await mkdtemp(tmpdir()+'/meter-')
  t.after(()=>rm(dir,{recursive:true,force:true}))
  return dir
}
test('replay, crash recovery, scope isolation, rejected receiver, rollover',async t=>{
  const file=(await temp(t))+'/db'
  const open=(period='dec')=>ledger(file,'production','edge',period,100)
  const row={period:'dec',environment:'production',host:'maylecor.com',path:'/press?secret=hidden',count:50}
  let meter=open()
  assert.throws(()=>meter.report())
  await assert.rejects(meter.edge([row,{...row,environment:'qa'}]))
  assert.throws(()=>meter.report())
  const rows=[row,{...row,path:'/templates/maylecor/for-the-mayjor-good.html',count:46}]
  await meter.edge(rows)
  assert.equal((await meter.edge(rows)).total,96)
  await assert.rejects(meter.edge([row]),/older/)
  assert.deepEqual(Object.values(meter.report().groups),[50,46])
  meter.close()
  assert.throws(()=>ledger(file,'qa','edge','dec',100))
  assert.throws(()=>ledger(file,'production','media','dec',100))
  const calls=[]
  const url=await setup(t,createServer(async(req,res)=>{
    let body=''
    for await(const chunk of req)body+=chunk
    calls.push([req.headers['idempotency-key'],JSON.parse(body)])
    res.writeHead(calls.length===2?503:204).end()
  }))
  meter=open()
  await assert.rejects(meter.flush(url),/rejected/)
  meter.close()
  meter=open('jan')
  assert.throws(()=>meter.report())
  await meter.edge([{...row,period:'jan',count:100}])
  assert.equal(await meter.flush(url),8)
  assert.equal(await meter.flush(url),0)
  assert.deepEqual(calls.map(c=>c[1].threshold),[50,70,70,85,95,50,70,85,95,100])
  assert.equal(calls[1][0],calls[2][0])
  assert.doesNotMatch(JSON.stringify(calls),/hidden|press|maylecor/i)
  meter.close()
})
test('loopback origin traffic is counted once per request',async t=>{
  const dir=await temp(t)
  const root=dir+'/public',database=dir+'/origin'
  await mkdir(root+'/may',{recursive:true})
  await writeFile(root+'/may/a.mp4','abcdefgh')
  const url=await setup(t,await serve({root,database,environment:'qa',assets:[{business:'may',file:'a.mp4'}],limit:100},'qa'))
  const month=new Date().toISOString().slice(0,7)
  const meter=ledger(dir+'/ledger','qa','media',month,100)
  const prod=ledger(dir+'/prod','production','media',month,100)
  assert.throws(()=>prod.media(database),/stage/)
  prod.close()
  for(const n of [1,2]){
    assert.equal(await (await fetch(url+'/may/a.mp4')).text(),'abcdefgh')
    assert.equal(meter.media(database).total,n)
    assert.equal(meter.media(database).groups.may,n)
  }
  meter.close()
})
