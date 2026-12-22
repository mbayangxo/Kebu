import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { assertShopProjectAccess } from "@/lib/shop/shop-project-access";
import {
  createLinkedPayoutAccount,
  listLinkedPayoutAccounts,
  LINKED_PAYOUT_ACCOUNT_METHODS,
} from "@/lib/shop/seller-payouts";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const postSchema = z.object({
  method: z.enum(LINKED_PAYOUT_ACCOUNT_METHODS),
  accountHolderName: z.string().trim().min(1).max(120),
  accountNumber: z.string().trim().min(4).max(34),
  providerLabel: z.string().trim().max(80).optional(),
  /** Paystack bank code — optional. Only required to enable the automated Paystack Transfers payout path for this account (see lib/shop/automated-payouts.ts); the manual mark-paid flow never reads it. */
  bankCode: z.string().trim().min(1).max(20).optional(),
});

/** This Shop's saved, reusable bank/mobile-money payout destinations. */
export async function GET(_req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { id: projectId } = await params;

  const access = await assertShopProjectAccess(auth.supabase, {
    userId: auth.user.id,
    email: auth.user.email,
    projectId,
    action: "shop-payouts",
  });
  if (!access) return NextResponse.json({ error: "Project not found." }, { status: 404 });

  const result = await listLinkedPayoutAccounts(access.db, projectId);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

  return NextResponse.json({
    items: result.items.map((a) => ({
      id: a.id,
      method: a.method,
      accountHolderName: a.account_holder_name,
      accountNumber: a.account_number,
      providerLabel: a.provider_label,
      bankCode: a.bank_code,
      createdAt: a.created_at,
    })),
  });
}

/** Save a real bank/mobile-money account once so it can be reused on future withdrawals. */
export async function POST(req: Request, { params }: Params) {
  const limited = builderRateLimit(req);
  if (limited) return limited;
  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { id: projectId } = await params;

  const access = await assertShopProjectAccess(auth.supabase, {
    userId: auth.user.id,
    email: auth.user.email,
    projectId,
    action: "shop-payouts",
  });
  if (!access) return NextResponse.json({ error: "Project not found." }, { status: 404 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = postSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter a valid account holder name and account/phone number." }, { status: 400 });
  }

  const result = await createLinkedPayoutAccount(access.db, {
    projectId,
    createdBy: auth.user.id,
    method: parsed.data.method,
    accountHolderName: parsed.data.accountHolderName,
    accountNumber: parsed.data.accountNumber,
    providerLabel: parsed.data.providerLabel,
    bankCode: parsed.data.bankCode,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

  return NextResponse.json(
    {
      account: {
        id: result.account.id,
        method: result.account.method,
        accountHolderName: result.account.account_holder_name,
        accountNumber: result.account.account_number,
        providerLabel: result.account.provider_label,
        bankCode: result.account.bank_code,
      },
    },
    { status: 201 },
  );
}
