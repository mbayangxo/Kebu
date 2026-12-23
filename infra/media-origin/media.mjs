import {DatabaseSync} from 'node:sqlite'
import {createServer} from 'node:http'
import {open, readFile, realpath} from 'node:fs/promises'
import {join, dirname, sep} from 'node:path'
import {pipeline} from 'node:stream/promises'
import {pathToFileURL} from 'node:url'

const types = {mp4:'video/mp4',webm:'video/webm',m3u8:'application/vnd.apple.mpegurl',ts:'video/mp2t',m4s:'video/iso.segment'}
const id = /^[a-zA-Z0-9_-]{1,80}$/
function interval(header,size){
  if(!header)return [0,size-1]
  const m=/^bytes=(\d*)-(\d*)$/.exec(header)
  if(!m||(!m[1]&&!m[2]))return
  const start=m[1]?Number(m[1]):Math.max(0,size-Number(m[2]))
  const end=m[1]&&m[2]?Math.min(Number(m[2]),size-1):size-1
  if(start<=end)return [start,end]
}

export async function serve(config,stage,emit=console.log){
  const {environment,root,database,limit,assets}=config
  if(!['qa','production'].includes(stage)||stage!==environment||
    !Number.isSafeInteger(limit)||limit<1)throw Error('Invalid stage or budget')
  const dir=await realpath(root)
  const dbDir=await realpath(dirname(database))
  if((dbDir+sep).startsWith(dir+sep))throw Error('Private state must be outside media')
  const files=new Map()
  for(const {business,file} of assets){
    const ext=file.split('.').at(-1)
    if(!id.test(business)||typeof business!=='string'||!/^[\w-][\w.-]*$/.test(file)||!Object.hasOwn(types,ext))
      throw Error('Invalid public asset')
    const key='/'+business+'/'+file
    const path=join(dir,business,file)
    if(files.has(key)||await realpath(path)!==path)throw Error('Duplicate or linked asset')
    files.set(key,{business,path,type:types[ext]})
  }
  const db=new DatabaseSync(database)
  db.exec('CREATE TABLE IF NOT EXISTS stage(name TEXT PRIMARY KEY); CREATE TABLE IF NOT EXISTS usage(month TEXT, business TEXT, status INTEGER, requests INTEGER, bytes INTEGER, PRIMARY KEY(month,business,status))')
  db.prepare('INSERT INTO stage SELECT ? WHERE NOT EXISTS (SELECT 1 FROM stage)').run(stage)
  if(db.prepare('SELECT name FROM stage').get().name!==stage){
    db.close()
    throw Error('State belongs to another stage')
  }
  const add=db.prepare('INSERT INTO usage VALUES(?,?,?,1,?) ON CONFLICT(month,business,status) DO UPDATE SET requests=requests+1,bytes=bytes+excluded.bytes')
  const sum=db.prepare('SELECT sum(requests) AS n FROM usage WHERE month=?')
  function record(business,status,bytes){
    const month=new Date().toISOString().slice(0,7)
    let total
    db.exec('BEGIN IMMEDIATE')
    try{
      add.run(month,business,status,bytes)
      total=sum.get(month).n
      db.exec('COMMIT')
    }catch(e){db.exec('ROLLBACK');throw e}
    for(const percent of [50,70,85,95,100]){
      if(BigInt(total)===(BigInt(limit)*BigInt(percent)+99n)/100n)
        emit(JSON.stringify({event:'media-budget',stage,month,total,limit,percent}))
    }
  }
  const server=createServer(async(req,res)=>{
    const asset=files.get(req.url.split('?')[0])
    let length=0
    res.once('close',()=>{
      try{record(asset?.business??'@unknown',res.writableFinished?res.statusCode:499,res.writableFinished?length:0)}
      catch{console.error('Media metering failed')}
    })
    const end=code=>res.writeHead(code).end()
    if(!asset)return end(404)
    res.setHeader('Access-Control-Allow-Origin','*')
    res.setHeader('X-Content-Type-Options','nosniff')
    if(!['GET','HEAD'].includes(req.method)){
      res.setHeader('Allow','GET, HEAD')
      return end(405)
    }
    let handle
    try{
      handle=await open(asset.path,'r')
      const stat=await handle.stat()
      if(!stat.isFile()||!stat.size)return end(404)
      const size=stat.size
      const range=req.method==='GET'&&req.headers.range
      const span=interval(range,size)
      res.setHeader('Accept-Ranges','bytes')
      if(!span){
        res.setHeader('Content-Range','bytes */'+size)
        return end(416)
      }
      const [start,last]=span
      res.setHeader('Content-Type',asset.type)
      res.setHeader('Cache-Control','public, max-age=3600')
      res.setHeader('Content-Length',last-start+1)
      if(range)res.setHeader('Content-Range','bytes '+start+'-'+last+'/'+size)
      if(req.method==='HEAD')return end(200)
      length=last-start+1
      res.writeHead(range?206:200)
      await pipeline(handle.createReadStream({start,end:last}),res)
    }catch{
      if(res.headersSent)res.destroy()
      else end(500)
    }finally{await handle?.close()}
  })
  server.once('close',()=>db.close())
  return server
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const stage=process.env.TAKK_STAGE
  const config=JSON.parse(await readFile(process.argv[2],'utf8'))
  const server=await serve(config,stage)
  server.listen(stage==='qa'?8311:8310,'127.0.0.1')
}
