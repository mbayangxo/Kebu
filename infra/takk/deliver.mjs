import {ledger} from './usage.mjs'

const [stage,file]=process.argv.slice(2)
const {TAKK_STAGE,TAKK_ALERT_URL,MEDIA_DATABASE,MEDIA_LIMIT}=process.env
if(!TAKK_ALERT_URL || !MEDIA_DATABASE || stage!==TAKK_STAGE)
  throw Error('Check notification endpoint, media database and stage')
const month=new Date().toISOString().slice(0,7)
const meter=ledger(file,stage,'media',month,Number(MEDIA_LIMIT))
try {
  // Old warnings must retry even if the current month has no readings.
  try {
    console.log(JSON.stringify(meter.media(MEDIA_DATABASE)))
  } finally {
    try { console.log(JSON.stringify({delivered:await meter.flush(TAKK_ALERT_URL)})) }
    catch { throw Error('Delivery failed. Pending alerts retained for next run') }
  }
} finally { meter.close() }
