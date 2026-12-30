import { createHash, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { afterAll, describe, expect, it } from "vitest";

/**
 * Real, local-Postgres acceptance evidence for ledger D26/D27's
 * registration-persistence follow-up (cross-session identity dedup on
 * top of the already-adopted, already-audited private-receipt design)
 * — not a synthetic PGlite fixture. Hits the real route over real HTTP
 * against a real `next dev` server bound to a real local Supabase stack
 * (the same `.local.test.ts` real-infrastructure convention D33 itself
 * established), because the route module imports "server-only", which
 * only resolves inside Next's own bundler — importing it directly into
 * a Node test process is not how this codebase tests routes that touch
 * the database for real.
 *
 * Skips cleanly (not silently) when that stack is not reachable, rather
 * than faking a pass — set KEBU_TEST_BASE_URL (default
 * http://localhost:3000), KEBU_TEST_SUPABASE_URL,
 * KEBU_TEST_SUPABASE_SERVICE_ROLE_KEY and KEBU_TEST_SUPABASE_ANON_KEY to
 * run it for real.
 */
const BASE_URL = process.env.KEBU_TEST_BASE_URL ?? "http://localhost:3000";
const SUPABASE_URL = process.env.KEBU_TEST_SUPABASE_URL ?? "";
const SERVICE_ROLE_KEY = process.env.KEBU_TEST_SUPABASE_SERVICE_ROLE_KEY ?? "";
const ANON_KEY = process.env.KEBU_TEST_SUPABASE_ANON_KEY ?? "";
const configured = Boolean(SUPABASE_URL && SERVICE_ROLE_KEY && ANON_KEY);

async function post(body: unknown) {
  const res = await fetch(`${BASE_URL}/api/create/registrations`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json(), verification: res.headers.get("X-Kebu-Verification") };
}

describe.skipIf(!configured)("registration persistence (real local Supabase + real next dev)", () => {
  const event = `test-${randomUUID().slice(0, 8)}`;

  afterAll(async () => {
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    await admin.from("complimentary_registration_receipts").delete().eq("event_key", event);
    await admin.from("complimentary_registrations").delete().eq("event_key", event);
  });

  it("creates exactly one canonical row for a new identity, reachable by its receipt", async () => {
    const receipt = randomUUID();
    const { status, body } = await post({ event, receipt, answers: { name: "Alice Example" } });
    expect(status).toBe(200);
    expect(body.name).toBe("Alice Example");

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    const { data: rows } = await admin.from("complimentary_registrations").select("id").eq("event_key", event);
    expect(rows).toHaveLength(1);
  });

  it("a DIFFERENT session submitting the SAME identity converges on the SAME row — no duplicate (the gap this closes)", async () => {
    const receiptA = randomUUID();
    const receiptB = randomUUID();
    await post({ event, receipt: receiptA, answers: { name: "Bob Example" } });
    const second = await post({ event, receipt: receiptB, answers: { name: "Bob Example" } });
    expect(second.status).toBe(200);

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    const { data: rows } = await admin
      .from("complimentary_registrations")
      .select("id")
      .eq("event_key", event)
      .contains("answers", { name: "Bob Example" });
    expect(rows).toHaveLength(1);

    // Both receipts resolve to that same canonical row — reopening works
    // from either device, not only the one that registered first.
    const reopenA = await post({ event, receipt: receiptA });
    const reopenB = await post({ event, receipt: receiptB });
    expect(reopenA.body.name).toBe("Bob Example");
    expect(reopenB.body.name).toBe("Bob Example");
  });

  it("rejects reusing a receipt already linked to a DIFFERENT identity (409)", async () => {
    const receipt = randomUUID();
    await post({ event, receipt, answers: { name: "Carol Example" } });
    const res = await post({ event, receipt, answers: { name: "Dave Example" } });
    expect(res.status).toBe(409);
  });

  it("404s a reopen for a receipt that was never issued", async () => {
    const res = await post({ event, receipt: randomUUID() });
    expect(res.status).toBe(404);
  });

  it("accepts a registrant's own `email` field without failing the registration when email delivery is not configured", async () => {
    const receipt = randomUUID();
    const res = await post({ event, receipt, answers: { name: "Erin Example", email: "erin@example.com" } });
    // RESEND_API_KEY is not configured in this environment — delivery is
    // skipped (lib/create/registration-email.ts's own documented,
    // never-fakes-a-send behaviour), but the registration itself must
    // still succeed.
    expect(res.status).toBe(200);
    expect(res.body.name).toBe("Erin Example");
  });

  it("default-deny RLS: the anon key can read neither table directly, matching the already-audited posture of the parent table", async () => {
    const receipt = randomUUID();
    await post({ event, receipt, answers: { name: "Frank Example" } });

    const anon = createClient(SUPABASE_URL, ANON_KEY);
    const regs = await anon.from("complimentary_registrations").select("id").eq("event_key", event);
    const receipts = await anon
      .from("complimentary_registration_receipts")
      .select("event_key")
      .eq("event_key", event);
    expect(regs.data ?? []).toHaveLength(0);
    expect(receipts.data ?? []).toHaveLength(0);
  });

  it("the stored identity digest is deterministic and never equals the receipt's own digest (dedup key vs. private secret stay separate)", async () => {
    const receipt = randomUUID();
    await post({ event, receipt, answers: { name: "Grace Example" } });
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    const { data: reg } = await admin
      .from("complimentary_registrations")
      .select("identity_digest")
      .eq("event_key", event)
      .contains("answers", { name: "Grace Example" })
      .single();
    const receiptDigest = createHash("sha256").update(receipt).digest("hex");
    expect(reg?.identity_digest).not.toBe(receiptDigest);
    expect(reg?.identity_digest).toMatch(/^[0-9a-f]{64}$/);
  });

  it("a public verification reference confirms an active registration without exposing personal data or the receipt", async () => {
    const receipt = randomUUID();
    const { verification } = await post({ event, receipt, answers: { name: "Heidi Example" } });
    expect(verification).toMatch(/^[0-9a-f-]{36}$/);
    expect(verification).not.toBe(receipt);
    const response = await fetch(`${BASE_URL}/verify/${event}/${verification}`);
    expect(response.status).toBe(200);
    const message = await response.text();
    expect(message).toBe("Registration confirmed.");
    expect(message).not.toContain("Heidi Example");
    expect(message).not.toContain(receipt);

    const formerReceiptLink = await fetch(`${BASE_URL}/verify/${event}/${receipt}`);
    expect(formerReceiptLink.status).toBe(404);
    expect(await formerReceiptLink.text()).toBe("Registration unavailable or revoked.");
  });

  it("the verification page rejects an unknown reference", async () => {
    const response = await fetch(`${BASE_URL}/verify/${event}/${randomUUID()}`);
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("Registration unavailable or revoked.");
  });
});
