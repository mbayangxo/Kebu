import { redirect } from "next/navigation";
import { z } from "zod";
import { notFound } from "next/navigation";
import { createClient as createServerSupabase } from "@/lib/supabase/server";
import { PosApp } from "./pos-app";

type Params = { params: Promise<{ businessId: string }> };

export default async function PosRegisterPage({ params }: Params) {
  const { businessId: raw } = await params;
  const parsed = z.uuid().safeParse(raw);
  if (!parsed.success) notFound();

  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect(`/login?next=/pos/${raw}`);

  return <PosApp businessId={parsed.data} />;
}
