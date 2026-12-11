import type { NextRequest } from "next/server";
import { currentUser } from "@/lib/auth/guard";
import { createUser, emailExists, listAll, listByManager } from "@/lib/db/users";
import { sendInviteEmail } from "@/lib/email/sendgrid";
import type { Role } from "@/lib/auth/types";
import { getWorkspaceConfig } from "@/lib/config";
import { initWorkspace, insertMember, listRoster } from "@/lib/db/workspace";
import { emptyState } from "@/lib/seed/seed";
import { uid } from "@/lib/utils";
import { defaultRoleGroup } from "@/lib/repo/ops";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROLES: Role[] = ["Admin", "Manager", "Member"];

/** GET — Admin: all users; Manager: own employees. */
export async function GET() {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (me.role === "Admin") return Response.json(await listAll());
  if (me.role === "Manager") return Response.json(await listByManager(me.id));
  return Response.json({ error: "Forbidden" }, { status: 403 });
}

/** POST — create a user. They sign in with Google using this email (no password). */
export async function POST(req: NextRequest) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (me.role !== "Admin" && me.role !== "Manager") {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = (await req.json()) as {
    email?: string;
    name?: string;
    role?: string;
    managerId?: string | null;
    /** Workspace roster ("it" / "internal") to add the user to, so they can log their own work. */
    workspace?: string | null;
  };
  const email = String(body.email ?? "").trim().toLowerCase();
  const name = String(body.name ?? "").trim();
  if (!/^\S+@\S+\.\S+$/.test(email)) {
    return Response.json({ error: "A valid email is required." }, { status: 400 });
  }

  let role: Role;
  let managerId: string | null;
  if (me.role === "Admin") {
    role = ROLES.includes(body.role as Role) ? (body.role as Role) : "Member";
    managerId = role === "Member" ? (body.managerId ?? null) : null;
  } else {
    // Manager: may only create employees on their own team.
    role = "Member";
    managerId = me.id;
  }

  if (await emailExists(email)) {
    return Response.json({ error: "A user with this email already exists." }, { status: 409 });
  }

  const user = await createUser({ email, name, role, managerId });

  // Put them on the chosen workspace's roster, linked by email.
  const wsConfig = body.workspace ? getWorkspaceConfig(body.workspace) : null;
  let rostered = false;
  if (wsConfig) {
    await initWorkspace(wsConfig.id, emptyState(wsConfig));
    const roster = await listRoster(wsConfig.id);
    const memberName = name || email.split("@")[0];
    const sameName = roster.find((m) => m.name.trim().toLowerCase() === memberName.toLowerCase());
    if (!sameName && !roster.some((m) => (m.email ?? "").toLowerCase() === email)) {
      await insertMember(wsConfig.id, {
        id: uid("m"),
        name: memberName,
        email,
        title: "",
        roleGroup: defaultRoleGroup(wsConfig),
      });
      rostered = true;
    }
  }
  const emailResult = await sendInviteEmail({ to: email, name, role });

  return Response.json({
    user,
    rostered,
    emailed: emailResult.sent,
    emailError: emailResult.sent ? undefined : emailResult.reason,
  });
}
