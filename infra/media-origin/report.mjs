import {DatabaseSync} from 'node:sqlite'
const [file,month=new Date().toISOString().slice(0,7)]=process.argv.slice(2)
if(!/^\d{4}-(0[1-9]|1[012])$/.test(month))throw Error('Expected YYYY-MM')
const db=new DatabaseSync(file,{readOnly:true})
const stage=db.prepare('SELECT name FROM stage').get().name
const businesses=db.prepare(`SELECT business,sum(requests) requests,sum(bytes) completedBodyBytes,
  sum(CASE WHEN status>=400 THEN requests ELSE 0 END) failed
  FROM usage WHERE month=? GROUP BY business ORDER BY requests DESC`).all(month)
db.close()
console.log(JSON.stringify({stage,month,businesses},null,2))
