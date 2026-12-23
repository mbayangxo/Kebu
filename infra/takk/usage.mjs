import { DatabaseSync } from 'node:sqlite'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'
import { budget } from '../../scripts/request-budget.mjs'

// One private ledger per environment and source. Never sum edge and origin.
export function ledger(file, stage, source, period, limit) {
  if (!['production','qa'].includes(stage) || !['media','edge'].includes(source) ||
      !/^[a-zA-Z0-9_-]{1,64}$/.test(period) || !Number.isSafeInteger(limit) || limit < 1)
    throw Error('Invalid meter configuration')
  const db = new DatabaseSync(file)
  const sql = query => db.prepare(query)
  db.exec(`PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS scope(id INTEGER PRIMARY KEY, stage TEXT, source TEXT);
    CREATE TABLE IF NOT EXISTS snapshots(period TEXT PRIMARY KEY, allowance INTEGER, groupsJson TEXT);
    CREATE TABLE IF NOT EXISTS queue(period TEXT, threshold INTEGER, total INTEGER, sent INTEGER DEFAULT 0,
      PRIMARY KEY(period,threshold));`)
  sql('INSERT OR IGNORE INTO scope VALUES(1,?,?)').run(stage,source)
  const scope = sql('SELECT * FROM scope WHERE id=1').get()
  if (scope.stage !== stage || scope.source !== source) {
    db.close()
    throw Error('Wrong ledger scope')
  }

  function report() {
    const row = sql('SELECT * FROM snapshots WHERE period=?').get(period)
    if (!row) throw Error('No snapshot for this period')
    if (row.allowance !== limit) throw Error('Allowance changed within period')
    const groups = JSON.parse(row.groupsJson)
    return {stage,source,period,limit,groups,total:Object.values(groups).reduce((a,b)=>a+b,0)}
  }

  function save(groups) {
    const counts = Object.values(groups)
    const total = counts.reduce((a,b)=>a+b,0)
    if (!counts.length || counts.some(n=>!Number.isSafeInteger(n)||n<1) || !Number.isSafeInteger(total))
      throw Error('Missing or invalid counts')
    db.exec('BEGIN IMMEDIATE')
    try {
      if (sql('SELECT 1 FROM snapshots WHERE period=?').get(period)) {
        for (const [name,n] of Object.entries(report().groups))
          if (!Object.hasOwn(groups,name) || groups[name]<n) throw Error('Incomplete or older snapshot')
      }
      sql('INSERT OR REPLACE INTO snapshots VALUES(?,?,?)').run(period,limit,JSON.stringify(groups))
      for (const percent of [50,70,85,95,100])
        if (100n*BigInt(total)>=BigInt(limit)*BigInt(percent))
          sql('INSERT OR IGNORE INTO queue(period,threshold,total) VALUES(?,?,?)').run(period,percent,total)
      db.exec('COMMIT')
    } catch (error) { db.exec('ROLLBACK'); throw error }
    return report()
  }

  async function edge(rows) {
    if (source!=='edge') throw Error('Wrong source')
    const meter = budget(limit)
    for await (const row of rows) {
      if (row.environment!==stage || row.period!==period) throw Error('Wrong stage or period')
      meter.add(row)
    }
    return save(meter.report().groups)
  }

  function media(path) {
    if (source!=='media') throw Error('Wrong source')
    const origin = new DatabaseSync(path,{readOnly:true})
    try {
      if (origin.prepare('SELECT name FROM stage').get()?.name!==stage) throw Error('Wrong media stage')
      const rows = origin.prepare('SELECT business,sum(requests) n FROM usage WHERE month=? GROUP BY business').all(period)
      return save(Object.fromEntries(rows.map(r=>[r.business,r.n])))
    } finally { origin.close() }
  }

  async function flush(url) {
    const endpoint = new URL(url)
    if (endpoint.protocol!=='https:' && !(endpoint.protocol==='http:' && endpoint.hostname==='127.0.0.1'))
      throw Error('HTTPS required')
    const events = sql(`SELECT period,threshold,total,allowance FROM queue JOIN snapshots USING(period)
      WHERE sent=0 ORDER BY period,threshold`).all()
    for (const event of events) {
      const key = [stage,source,event.period,event.threshold].join(':')
      const response = await fetch(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
        headers:{'content-type':'application/json','idempotency-key':key},
        body:JSON.stringify({stage,source,...event})})
      await response.body?.cancel()
      if (!response.ok) throw Error('Alert rejected')
      sql('UPDATE queue SET sent=1 WHERE period=? AND threshold=?').run(event.period,event.threshold)
    }
    return events.length
  }
  return {edge,media,report,flush,close:()=>db.close()}
}

async function* input() {
  for await (const line of createInterface({input:process.stdin})) {
    if (!line.trim()) continue
    try { yield JSON.parse(line) } catch { throw Error('Invalid input line') }
  }
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  process.umask(0o077)
  const [file,stage,source,period,limit,action,path] = process.argv.slice(2)
  const meter = ledger(file,stage,source,period,Number(limit))
  try {
    if (action==='sync') console.log(JSON.stringify(source==='media'?meter.media(path):await meter.edge(input())))
    else if (action==='report') console.log(JSON.stringify(meter.report()))
    else if (action!=='flush') throw Error('Expected sync, report or flush')
    if (action==='flush'||(action==='sync'&&process.env.TAKK_ALERT_URL)) {
      try { console.log(JSON.stringify({delivered:await meter.flush(process.env.TAKK_ALERT_URL)})) }
      catch { throw Error('Delivery failed. Check receiver and retry flush') }
    }
  } finally { meter.close() }
}
