/**
 * Unit coverage for lib/mail/business-mail.ts's assertMailboxSendAccess —
 * the JS mirror of public.can_send_mailbox() consulted by
 * app/api/mail/send/route.ts before RLS. Covers the new 'employee' branch
 * and regression-proves a real, pre-existing bug found while adding it:
 * this function never had a 'shared' branch at all, so every non-admin
 * mail_shared_access member's send request was rejected here with a 403
 * before ever reaching the database, even though can_send_mailbox() in
 * Postgres has allowed it since 20261027030000_kebu_mail_shared_access.sql.
 */
import { describe, expect, it } from "vitest";
import { assertMailboxSendAccess } from "@/lib/mail/business-mail";

const userId = "11111111-1111-4111-8111-111111111111";
const businessId = "22222222-2222-4222-8222-222222222222";
const mailboxId = "33333333-3333-4333-8333-333333333333";

type MailboxRow = {
  id: string;
  owner_user_id: string | null;
  business_id: string | null;
  mailbox_type: string;
  address: string;
  display_name: string | null;
  is_active: boolean;
  mail_domain_id: string | null;
};

function fakeSupabase(opts: {
  mailbox: MailboxRow | null;
  membership?: { role: string } | null;
  sharedAccess?: { user_id: string } | null;
}) {
  const calls: string[] = [];
  const from = (table: string) => {
    calls.push(table);
    if (table === "mailboxes") {
      return {
        select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: opts.mailbox, error: null }) }) }) }),
      };
    }
    if (table === "business_members") {
      return {
        select: () => ({ eq: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: opts.membership ?? null, error: null }) }) }) }) }),
      };
    }
    if (table === "mail_shared_access") {
      return {
        select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: opts.sharedAccess ?? null, error: null }) }) }) }),
      };
    }
    throw new Error("unexpected table " + table);
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { client: { from } as any, calls };
}

function mailbox(partial: Partial<MailboxRow>): MailboxRow {
  return {
    id: mailboxId,
    owner_user_id: null,
    business_id: null,
    mailbox_type: "personal",
    address: "a@b.test",
    display_name: "A",
    is_active: true,
    mail_domain_id: null,
    ...partial,
  };
}

describe("assertMailboxSendAccess", () => {
  it("returns null when the mailbox does not exist or is inactive", async () => {
    const { client } = fakeSupabase({ mailbox: null });
    expect(await assertMailboxSendAccess(client, userId, mailboxId)).toBeNull();
  });

  it("personal: the owner can send, anyone else cannot", async () => {
    const { client } = fakeSupabase({ mailbox: mailbox({ mailbox_type: "personal", owner_user_id: userId, business_id: null }) });
    expect(await assertMailboxSendAccess(client, userId, mailboxId)).not.toBeNull();

    const { client: other } = fakeSupabase({ mailbox: mailbox({ mailbox_type: "personal", owner_user_id: "someone-else", business_id: null }) });
    expect(await assertMailboxSendAccess(other, userId, mailboxId)).toBeNull();
  });

  it("business: an admin-tier role can send, a plain employee cannot", async () => {
    const { client: admin } = fakeSupabase({
      mailbox: mailbox({ mailbox_type: "business", business_id: businessId, owner_user_id: null }),
      membership: { role: "founder" },
    });
    expect(await assertMailboxSendAccess(admin, userId, mailboxId)).not.toBeNull();

    const { client: employee } = fakeSupabase({
      mailbox: mailbox({ mailbox_type: "business", business_id: businessId, owner_user_id: null }),
      membership: { role: "employee" },
    });
    expect(await assertMailboxSendAccess(employee, userId, mailboxId)).toBeNull();
  });

  it("shared: a plain mail_shared_access member can send (regression — this branch never existed before)", async () => {
    const { client } = fakeSupabase({
      mailbox: mailbox({ mailbox_type: "shared", business_id: businessId, owner_user_id: null }),
      membership: { role: "employee" },
      sharedAccess: { user_id: userId },
    });
    expect(await assertMailboxSendAccess(client, userId, mailboxId)).not.toBeNull();
  });

  it("shared: an active business member with no mail_shared_access row cannot send", async () => {
    const { client } = fakeSupabase({
      mailbox: mailbox({ mailbox_type: "shared", business_id: businessId, owner_user_id: null }),
      membership: { role: "employee" },
      sharedAccess: null,
    });
    expect(await assertMailboxSendAccess(client, userId, mailboxId)).toBeNull();
  });

  it("shared: a business mail admin can send without needing a mail_shared_access row", async () => {
    const { client } = fakeSupabase({
      mailbox: mailbox({ mailbox_type: "shared", business_id: businessId, owner_user_id: null }),
      membership: { role: "founder" },
      sharedAccess: null,
    });
    expect(await assertMailboxSendAccess(client, userId, mailboxId)).not.toBeNull();
  });

  it("employee: the owner can send while still an active member of the business", async () => {
    const { client } = fakeSupabase({
      mailbox: mailbox({ mailbox_type: "employee", business_id: businessId, owner_user_id: userId }),
      membership: { role: "employee" },
    });
    expect(await assertMailboxSendAccess(client, userId, mailboxId)).not.toBeNull();
  });

  it("employee: a different employee cannot send from a teammate's employee mailbox", async () => {
    const { client } = fakeSupabase({
      mailbox: mailbox({ mailbox_type: "employee", business_id: businessId, owner_user_id: "someone-else" }),
      membership: { role: "employee" },
    });
    expect(await assertMailboxSendAccess(client, userId, mailboxId)).toBeNull();
  });

  it("employee: the owner loses send access once no longer an active business member", async () => {
    const { client } = fakeSupabase({
      mailbox: mailbox({ mailbox_type: "employee", business_id: businessId, owner_user_id: userId }),
      membership: null, // removed/pending — eq('status','active') finds nothing
    });
    expect(await assertMailboxSendAccess(client, userId, mailboxId)).toBeNull();
  });

  it("employee: a business mail admin can send on behalf of the mailbox for oversight", async () => {
    const { client } = fakeSupabase({
      mailbox: mailbox({ mailbox_type: "employee", business_id: businessId, owner_user_id: "someone-else" }),
      membership: { role: "administrator" },
    });
    expect(await assertMailboxSendAccess(client, userId, mailboxId)).not.toBeNull();
  });
});
