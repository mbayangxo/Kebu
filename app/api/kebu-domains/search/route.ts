import { NextResponse } from "next/server";
import { z } from "zod";
import { builderRateLimit } from "@/lib/api-guard";
import { normalizeHostname, validateCustomHostname } from "@/lib/create/dns-target";

export const dynamic = "force-dynamic";

const input = z.object({ hostname: z.string().trim().min(3).max(253) });
const registrarResponse = z.object({
  results: z.array(z.object({
    domain: z.string(),
    available: z.boolean(),
    years: z.number().int().positive().optional(),
    price: z.number().finite().nonnegative().optional(),
    renewalPrice: z.number().finite().nonnegative().optional(),
  })),
});

export async function POST(request: Request) {
  const limited = builderRateLimit(request);
  if (limited) return limited;
  const body = input.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ message: "Enter a valid domain name." }, { status: 400 });

  const hostname = normalizeHostname(body.data.hostname);
  const validation = validateCustomHostname(hostname);
  if (!validation.ok) return NextResponse.json({ hostname, message: validation.error }, { status: 400 });

  try {
    const response = await fetch("https://api.vercel.com/v1/registrar/domains/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ domains: [hostname] }),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (response.ok) {
      const result = registrarResponse.safeParse(await response.json());
      const match = result.success && result.data.results.find(item => item.domain.toLowerCase() === hostname);
      if (match) return NextResponse.json({
        hostname,
        available: match.available,
        price: match.available ? match.price : undefined,
        renewalPrice: match.available ? match.renewalPrice : undefined,
        years: match.available ? match.years : undefined,
        message: match.available ? "Available through the registrar." : "Unavailable through this registrar. If you own it, you can connect it.",
      });
    }
  } catch {
    // A failed lookup cannot establish whether a name is available.
  }
  return NextResponse.json({
    hostname, available: null, message: "The registrar could not confirm availability. Try again in a moment.",
  }, { status: 503 });
}
