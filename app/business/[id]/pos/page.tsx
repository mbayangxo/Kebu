import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { AppShell } from "@/app/components/app-shell";
import { requireUser } from "@/lib/create/auth";
import { posDeviceCookieName, posDeviceFingerprint } from "@/lib/pos/device";

const route = (id: string) => `/business/${id}/pos`;

async function adminDb(id: string) {
  if (!z.uuid().safeParse(id).success) notFound();
  const auth = await requireUser();
  if ("error" in auth) {
    if (auth.error.status === 401) redirect(`/login?next=${route(id)}`);
    throw new Error("POS authentication is unavailable.");
  }
  const { data, error } = await auth.supabase
    .from("business_members")
    .select("role")
    .eq("business_id", id)
    .eq("user_id", auth.user.id)
    .eq("status", "active")
    .maybeSingle();
  if (error) throw new Error("Could not check POS permissions.");
  if (data?.role !== "founder" && data?.role !== "administrator") notFound();
  return auth.supabase;
}

type Member = { user_id: string; email: string | null; role: string };
const assignmentInput = z.object({ project_id: z.uuid(), user_id: z.uuid() });

async function assign(id: string, form: FormData) {
  "use server";
  const db = await adminDb(id);
  const input = assignmentInput.safeParse(Object.fromEntries(form));
  if (!input.success) redirect(`${route(id)}?result=invalid`);
  const { data: members, error: rosterError } = await db.rpc("pos_staff_roster", { p_business: id });
  if (rosterError || !(members as Member[] | null)?.some((member) => member.user_id === input.data.user_id)) {
    redirect(`${route(id)}?result=invalid`);
  }
  const { error } = await db
    .from("pos_staff_assignments")
    .insert({ business_id: id, project_id: input.data.project_id, user_id: input.data.user_id, capability: "register" });
  redirect(`${route(id)}?result=${error && error.code !== "23505" ? "failed" : "assigned"}`);
}

async function removeAssignment(id: string, form: FormData) {
  "use server";
  const db = await adminDb(id);
  const input = assignmentInput.safeParse(Object.fromEntries(form));
  if (!input.success) redirect(`${route(id)}?result=invalid`);
  const { error } = await db
    .from("pos_staff_assignments")
    .delete()
    .eq("business_id", id)
    .eq("project_id", input.data.project_id)
    .eq("user_id", input.data.user_id)
    .eq("capability", "register");
  redirect(`${route(id)}?result=${error ? "failed" : "removed"}`);
}

async function enroll(id: string, form: FormData) {
  "use server";
  const db = await adminDb(id);
  const input = z
    .object({ project_id: z.uuid(), label: z.string().trim().min(1).max(80) })
    .safeParse(Object.fromEntries(form));
  if (!input.success) redirect(`${route(id)}?result=invalid`);
  const jar = await cookies();
  const cookieName = posDeviceCookieName(id);
  const prior = jar.get(cookieName)?.value;
  if (prior) {
    const { data, error } = await db.rpc("pos_device_is_active", { p_business: id, p_fingerprint: posDeviceFingerprint(prior) });
    if (error || data) redirect(`${route(id)}?result=${error ? "failed" : "already"}`);
  }
  const token = randomBytes(32).toString("hex");
  const { data: auth } = await db.auth.getUser();
  const { error } = await db.from("pos_devices").insert({
    business_id: id,
    project_id: input.data.project_id,
    label: input.data.label,
    credential_hash: posDeviceFingerprint(token),
    enrolled_by: auth.user?.id,
  });
  if (error) redirect(`${route(id)}?result=failed`);
  jar.set(cookieName, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  redirect(`${route(id)}?result=enrolled`);
}

async function revoke(id: string, form: FormData) {
  "use server";
  const db = await adminDb(id);
  const device = z.uuid().safeParse(form.get("device"));
  if (!device.success) redirect(`${route(id)}?result=invalid`);
  const { data, error } = await db
    .from("pos_devices")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", device.data)
    .eq("business_id", id)
    .is("revoked_at", null)
    .select("id")
    .maybeSingle();
  redirect(`${route(id)}?result=${error || !data ? "failed" : "revoked"}`);
}

const messages: Record<string, string> = {
  invalid: "Choose a valid Shop project and staff member.",
  failed: "The change could not be saved. Try again.",
  assigned: "Register access granted.",
  removed: "Register access removed.",
  enrolled: "This browser is enrolled as a POS register. Open the register and install it.",
  already: "This browser already has an active POS enrollment. Revoke it before enrolling again.",
  revoked: "Device access revoked.",
};
const field = "rounded-lg border bg-transparent p-2";
const button = "w-fit rounded-lg border px-4 py-2 font-semibold";

export default async function PosAdminPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ result?: string }>;
}) {
  const { id } = await params;
  const db = await adminDb(id);
  const { result } = await searchParams;
  const token = (await cookies()).get(posDeviceCookieName(id))?.value;

  const [projects, members, assignments, devices, enrollment] = await Promise.all([
    db.from("projects").select("id, title").eq("business_id", id).order("title"),
    db.rpc("pos_staff_roster", { p_business: id }),
    db.from("pos_staff_assignments").select("project_id, user_id").eq("business_id", id),
    db
      .from("pos_devices")
      .select("id, project_id, label, enrolled_at, revoked_at, last_seen_at")
      .eq("business_id", id)
      .order("enrolled_at", { ascending: false }),
    token
      ? db.rpc("pos_device_is_active", { p_business: id, p_fingerprint: posDeviceFingerprint(token) })
      : { data: false, error: null },
  ]);

  const failed = projects.error || members.error || assignments.error || devices.error || enrollment.error;
  const roster = (members.data ?? []) as Member[];
  const projectName = (projectId: string) => projects.data?.find((p) => p.id === projectId)?.title ?? "Unknown Shop project";
  const staffName = (userId: string) => roster.find((m) => m.user_id === userId)?.email ?? "Inactive or unnamed member";
  const options = (projects.data ?? []).map((p) => (
    <option key={p.id} value={p.id}>
      {p.title}
    </option>
  ));

  return (
    <AppShell title="Kebu POS">
      <section className="mx-auto max-w-4xl space-y-8 px-4 py-8" aria-labelledby="pos-admin-title">
        <header className="space-y-2">
          <Link href={`/business/${id}`} className="text-sm underline">
            Business dashboard
          </Link>
          <h2 id="pos-admin-title" className="text-3xl font-semibold tracking-tight">
            Kebu POS — registers and staff
          </h2>
          <p className="text-sm">
            Enroll the tablet or computer at your till as a register, then grant store staff access to use it. Sales ring
            up against your real Shop catalog and land in your real order history —{" "}
            <Link className="underline" href={`/pos/${id}`}>
              open the register app
            </Link>
            .
          </p>
        </header>
        {result && messages[result] && <p role="status">{messages[result]}</p>}
        {failed ? (
          <p role="alert">
            Could not load POS settings. <Link className="underline" href={route(id)}>Retry</Link>
          </p>
        ) : (
          <>
            <section className="space-y-3 rounded-xl border p-4">
              <h3 className="text-lg font-semibold">Register access</h3>
              <p className="text-sm">Founders and administrators can always use any register. Grant other staff access per Shop project.</p>
              <ul className="divide-y">
                {(assignments.data ?? []).map((entry) => (
                  <li key={`${entry.project_id}/${entry.user_id}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      {staffName(entry.user_id)} · {projectName(entry.project_id)}
                    </span>
                    <form action={removeAssignment.bind(null, id)}>
                      <input type="hidden" name="project_id" value={entry.project_id} />
                      <input type="hidden" name="user_id" value={entry.user_id} />
                      <button className={button}>Remove access</button>
                    </form>
                  </li>
                ))}
              </ul>
              {options.length && roster.length ? (
                <form className="grid gap-3 sm:grid-cols-3" action={assign.bind(null, id)}>
                  <label className="grid gap-1">
                    Staff member
                    <select required className={field} name="user_id">
                      {roster.map((member) => (
                        <option value={member.user_id} key={member.user_id}>
                          {member.email ?? member.role}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="grid gap-1">
                    Shop project
                    <select required className={field} name="project_id">
                      {options}
                    </select>
                  </label>
                  <button className={button}>Grant register access</button>
                </form>
              ) : (
                <p>Add a Shop project and an active team member to grant access.</p>
              )}
            </section>
            <section className="space-y-3 rounded-xl border p-4">
              <h3 className="text-lg font-semibold">Registers</h3>
              <p>{enrollment.data ? "This browser is enrolled as a register." : "Open this page on the device you want to enroll (the tablet or computer at your till)."}</p>
              {enrollment.data && (
                <Link className="underline" href={`/pos/${id}`}>
                  Open the register app
                </Link>
              )}
              <ul className="divide-y">
                {devices.data?.map((device) => (
                  <li key={device.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      {device.label} · {projectName(device.project_id)} · {device.revoked_at ? "Revoked" : "Enrolled"}
                    </span>
                    {!device.revoked_at && (
                      <form action={revoke.bind(null, id)}>
                        <input type="hidden" name="device" value={device.id} />
                        <button className={button}>Revoke device</button>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
              {options.length && !enrollment.data ? (
                <form className="grid gap-3 sm:grid-cols-3" action={enroll.bind(null, id)}>
                  <label className="grid gap-1">
                    Register name
                    <input required name="label" maxLength={80} className={field} placeholder="Front till" />
                  </label>
                  <label className="grid gap-1">
                    Shop project
                    <select required className={field} name="project_id">
                      {options}
                    </select>
                  </label>
                  <button className={button}>Enroll this browser</button>
                </form>
              ) : null}
            </section>
          </>
        )}
      </section>
    </AppShell>
  );
}
