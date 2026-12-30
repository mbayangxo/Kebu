import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/create/registrations/route";

let account = "";
let confirmed = true;
const send = vi.hoisted(() => vi.fn());
vi.mock("@/lib/email/send-campaign", () => ({sendCampaignEmail:send}));
vi.mock("@/lib/create/auth", () => ({
  requireUser: async () => account ? { user: { id: account }, supabase:{auth:{
    getUser:async () => ({data:{user:{id:account,email:"member@example.test",email_confirmed_at:confirmed ? "verified" : null}}}),
  }} } : { error: new Response(null, { status: 401 }) },
}));
const fixture = spawn(process.execPath, ["scripts/local-registration-fixture.mjs"], {
  env: { NODE_ENV: "test", PATH: process.env.PATH, KEBU_LOCAL_PGLITE_ROOT: resolve("node_modules/@electric-sql/pglite"), REGISTRATION_FIXTURE_PORT: "0" },
  stdio: ["ignore", "pipe", "inherit"],
});
beforeAll(async () => {
  const port = await new Promise<string>((resolve, reject) => {
    fixture.once("error", reject);
    fixture.once("exit", () => reject(new Error("Database fixture exited")));
    fixture.stdout.on("data", chunk => {
      const match = /Listening on (\d+)/.exec(String(chunk));
      if (match) resolve(match[1]);
    });
  });
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:" + port);
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-private-key");
}, 60000);
afterAll(() => { fixture.kill(); vi.unstubAllEnvs(); });
const endpoint = "http://localhost/api/create/registrations";
const post = (fields: object) => POST(new Request(endpoint, { method:"POST",
  headers:{ Host:"localhost", Origin:"http://localhost", "Content-Type":"application/json" },
  body: JSON.stringify({ event:"kd001", ...fields }) }));
const verify = (id: string) => GET(new Request(endpoint + "?event=kd001&verify=" + id));
const answers = { name: "Aïssatou" };

it("keeps guest read access private while supporting an independent public scan", async () => {
  const receipt = crypto.randomUUID();
  const response = await post({ receipt, answers });
  expect(response.status).toBe(200);
  const id = response.headers.get("X-Kebu-Verification")!;
  expect(id).toBeTruthy();
  expect(id).not.toBe(receipt);
  expect((await post({receipt})).headers.get("X-Kebu-Verification")).toBe(id);
  expect((await post({receipt:id})).status).toBe(404);
  const scanned = await verify(id);
  expect(scanned.status).toBe(200);
  expect(await scanned.text()).not.toContain(answers.name);
  expect((await verify(receipt)).status).toBe(404);
  expect((await verify("bad")).status).toBe(400);
});

it("deduplicates concurrent requests per account without treating identical names as identity", async () => {
  account = "";
  expect((await post({account:true})).status).toBe(401);
  account = crypto.randomUUID();
  const responses = await Promise.all([post({account:true,answers}),post({account:true,answers})]);
  const id = responses[0].headers.get("X-Kebu-Verification");
  expect(id).toBeTruthy();
  expect(responses[1].headers.get("X-Kebu-Verification")).toBe(id);
  expect((await post({account:true, answers:{name:"Other"}})).status).toBe(409);
  expect((await post({receipt:account})).status).toBe(404);
  expect(await (await post({account:true})).json()).toEqual(answers);
  account = crypto.randomUUID();
  expect((await post({account:true})).status).toBe(404);
  const other = await post({account:true,answers});
  expect(other.status).toBe(200);
  expect(other.headers.get("X-Kebu-Verification")).not.toBe(id);
});

it("only requests mail for a separately confirmed account and its own saved pass", async () => {
  account = crypto.randomUUID();
  const pass = await post({account:true,answers});
  const id = pass.headers.get("X-Kebu-Verification");
  expect(id).toBeTruthy();
  const request = {account:true,emailConfirmation:id};
  expect((await post({...request,answers})).status).toBe(400);
  expect((await post({...request,to:"other@example.test"})).status).toBe(400);
  expect((await post({receipt:crypto.randomUUID(),emailConfirmation:id})).status).toBe(400);
  confirmed = false;
  expect((await post(request)).status).toBe(403);
  confirmed = true;
  expect((await post({...request,emailConfirmation:crypto.randomUUID()})).status).toBe(409);
  vi.stubEnv("RESEND_API_KEY","");
  expect((await post(request)).status).toBe(503);
  expect(send).not.toHaveBeenCalled();
  vi.stubEnv("RESEND_FROM_EMAIL","team@example.test");
  vi.stubEnv("NEXT_PUBLIC_APP_URL","https://site.example.test");
  vi.stubEnv("RESEND_API_KEY","test-no-network");
  send.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(true);
  expect((await post(request)).status).toBe(503);
  expect((await post(request)).status).toBe(202);
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[0][0]).toEqual(send.mock.calls[1][0]);
  expect(send.mock.calls[1][0]).toMatchObject({to:"member@example.test",idempotencyKey:"registration-"+id,
    text:expect.stringContaining("https://site.example.test/api/create/registrations?event=kd001&verify="+id)});
  expect(await (await post({account:true})).json()).toEqual(answers);
});
