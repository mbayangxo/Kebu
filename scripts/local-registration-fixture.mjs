// Loopback-only Supabase REST adapter for the KD001 Playwright suite. No hosted credentials.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const { PGlite } = await import(pathToFileURL(resolve(process.env.KEBU_LOCAL_PGLITE_ROOT, "dist/index.js")).href);
const db = new PGlite();
await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
await db.exec(readFileSync('supabase/migrations/20261226130000_complimentary_registrations.sql','utf8'));
for (const file of ['20261226140000_registration_identity_dedup.sql', '20261229010002_registration_public_verification.sql']) {
  await db.exec(readFileSync('supabase/migrations/' + file,'utf8'));
}
await db.exec("set role service_role");
createServer(async (req,res) => {
  try {
    const url = new URL(req.url,'http://localhost');
    if (url.pathname !== '/rest/v1/complimentary_registrations' || req.headers.apikey !== 'test-private-key') {
      res.writeHead(404).end();
      return;
    }
    if (req.method === 'POST') {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const {event_key,receipt_digest,answers} = JSON.parse(raw);
      await db.query("insert into complimentary_registrations(event_key,receipt_digest,answers) values ($1,$2,$3) on conflict do nothing",
        [event_key,receipt_digest,JSON.stringify(answers)]);
      res.writeHead(201).end();
      return;
    }
    const verify = url.searchParams.has("verification_id");
    const {rows} = verify ? await db.query("select verification_id from complimentary_registrations where event_key=$1 and verification_id=$2 and revoked_at is null",
      ["event_key","verification_id"].map(k => url.searchParams.get(k).slice(3))) :
      await db.query("select answers,verification_id,revoked_at from complimentary_registrations where event_key=$1 and receipt_digest=$2",
      ['event_key','receipt_digest'].map(k => url.searchParams.get(k).slice(3)));
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify(rows));
  } catch (e) {
    console.error(e);
    res.writeHead(500).end();
  }
}).listen(Number(process.env.REGISTRATION_FIXTURE_PORT ?? 38417),'127.0.0.1',function(){ console.log('Listening on '+this.address().port); });
