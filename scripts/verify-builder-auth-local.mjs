import { SignJWT } from "jose";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { localSupabaseGateway } from "./room-browser-local.mjs";

const db = process.env.LOCAL_DB ?? "";
const secret = process.env.LOCAL_SECRET ?? "";
if (!/^postgresql:\/\/postgres:[a-f0-9]{64}@127\.0\.0\.1:55492\/postgres$/.test(db) || !/^[a-f0-9]{64}$/.test(secret))
  throw Error("Run through the disposable room launcher");
const key = role => new SignJWT({role}).setProtectedHeader({alg:"HS256"})
  .setIssuedAt().setExpirationTime("15m").sign(Buffer.from(secret));
const [anonKey, serviceKey] = await Promise.all([key("anon"), key("service_role")]);
const credentials = [new URL(db).password, secret, anonKey, serviceKey];
const proxy = await localSupabaseGateway();
try {
  const child = spawn(process.execPath, ["node_modules/vitest/vitest.mjs","run","--maxWorkers=1",
    "tests/create/builder-qa-","tests/create/builder-sections-rls.db.test.ts"], {
    stdio:["ignore","pipe","pipe"],env:{
      PATH:process.env.PATH, HOME:process.env.HOME, DATABASE_URL:db, KEBU_KCD_LOCAL_CLUSTER:db,
      SUPABASE_QA_DB_URL:db, SUPABASE_QA_DESIGNATED:"true",
      SUPABASE_QA_URL:"http://127.0.0.1:39003", SUPABASE_QA_ANON_KEY:anonKey,
      SUPABASE_QA_SERVICE_ROLE_KEY:serviceKey
    }
  });
  for (const [input, output] of [[child.stdout,process.stdout],[child.stderr,process.stderr]]) {
    createInterface({input,crlfDelay:Infinity}).on("line", line => {
      const safe = credentials.reduce((text, credential) => text.replaceAll(credential, "[redacted]"), line);
      output.write(safe.replace(/(secretKey: )-?\d+/g, "$1[redacted]") + "\n");
    });
  }
  const [code] = await once(child,"close");
  process.exitCode = code ?? 1;
} finally {
  proxy.closeAllConnections();
  proxy.close();
}
