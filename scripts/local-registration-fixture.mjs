// Loopback Supabase REST adapter for registration tests. No hosted credentials.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
const root = process.env.KEBU_LOCAL_PGLITE_ROOT;
const { PGlite } = await import(pathToFileURL(resolve(root, "dist/index.js")).href);
const { pgcrypto } = await import(pathToFileURL(resolve(root, "dist/contrib/pgcrypto.js")).href);
const db = new PGlite({ extensions: { pgcrypto } });
await db.exec("create extension pgcrypto; create role anon; create role authenticated; create role service_role bypassrls;");
for (const file of [
  "20261226130000_complimentary_registrations.sql",
  "20261226140000_registration_identity_dedup.sql",
  "20261229010002_registration_public_verification.sql",
]) await db.exec(readFileSync("supabase/migrations/" + file, "utf8"));
await db.exec("set role service_role");

const registrations = "/rest/v1/complimentary_registrations";
const receipts = "/rest/v1/complimentary_registration_receipts";
createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    const isReceipt = url.pathname === receipts;
    if ((!isReceipt && url.pathname !== registrations) || req.headers.apikey !== "test-private-key") {
      res.writeHead(404).end();
      return;
    }
    let result;
    if (req.method === "POST") {
      let raw = "";
      for await (const chunk of req) raw += chunk;
      const input = JSON.parse(raw);
      if (isReceipt) {
        result = await db.query(
          "insert into complimentary_registration_receipts(event_key,receipt_digest,registration_id) values ($1,$2,$3) on conflict do nothing",
          [input.event_key, input.receipt_digest, input.registration_id],
        );
      } else {
        result = await db.query(
          "insert into complimentary_registrations(event_key,identity_digest,answers) values ($1,$2,$3) on conflict do nothing returning id,answers,verification_id,revoked_at",
          [input.event_key, input.identity_digest, JSON.stringify(input.answers)],
        );
      }
      res.statusCode = 201;
    } else {
      const field = isReceipt ? "receipt_digest" : ["verification_id", "id", "identity_digest"].find(key => url.searchParams.has(key));
      if (!field) { res.writeHead(400).end(); return; }
      const values = ["event_key", field].map(key => url.searchParams.get(key)?.slice(3));
      if (isReceipt) {
        result = await db.query("select registration_id from complimentary_registration_receipts where event_key=$1 and receipt_digest=$2", values);
      } else {
        const projection = field === "verification_id" ? "verification_id" : "id,answers,verification_id,revoked_at";
        const active = field === "verification_id" ? " and revoked_at is null" : "";
        result = await db.query(`select ${projection} from complimentary_registrations where event_key=$1 and ${field}=$2${active}`, values);
      }
    }
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(result.rows));
  } catch (error) {
    console.error(error);
    res.writeHead(500).end();
  }
}).listen(Number(process.env.REGISTRATION_FIXTURE_PORT ?? 38417), "127.0.0.1", function () {
  console.log("Listening on " + this.address().port);
});
