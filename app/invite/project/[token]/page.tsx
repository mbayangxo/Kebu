import { ProjectInviteAcceptClient } from "./project-invite-accept-client";

export default async function ProjectInvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <ProjectInviteAcceptClient token={token} />;
}
