import { redirect } from "next/navigation";

export default async function VerifyRegistrationPage({ params }: {
  params: Promise<{ event: string; receipt: string }>;
}) {
  const { event, receipt: verification } = await params;
  const query = new URLSearchParams({ event, verify: verification });
  redirect(`/api/create/registrations?${query}`);
}
