import type { NextRequest } from "next/server";
import { currentUser } from "@/lib/auth/guard";
import { createUser, emailExists, listAll, listByManager } from "@/lib/db/users";
import { sendInviteEmail } from "@/lib/email/sendgrid";
import type { Role } from "@/lib/auth/types";
import { isWorkspaceId } from "@/lib/config";
import { addToRoster } from "@/lib/db/roster-link";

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
    /** The team workspace ("it" / "internal") a Manager/Member works in; they're added to its roster. */
    workspace?: string | null;
  };
  const email = String(body.email ?? "").trim().toLowerCase();
  const name = String(body.name ?? "").trim();
  if (!/^\S+@\S+\.\S+$/.test(email)) {
    return Response.json({ error: "A valid email is required." }, { status: 400 });
  }

  let role: Role;
  let managerId: string | null;
  let workspace: "it" | "internal" | null;
  if (me.role === "Admin") {
    role = ROLES.includes(body.role as Role) ? (body.role as Role) : "Member";
    managerId = role === "Member" ? (body.managerId ?? null) : null;
    workspace = body.workspace && isWorkspaceId(body.workspace) ? body.workspace : null;
    if (role !== "Admin" && !workspace) {
      return Response.json({ error: "Choose the team workspace for this user." }, { status: 400 });
    }
  } else {
    // Manager: may only create employees on their own team, in their own workspace.
    role = "Member";
    managerId = me.id;
    workspace = me.workspace ?? null;
  }

  if (await emailExists(email)) {
    return Response.json({ error: "A user with this email already exists." }, { status: 409 });
  }

  const user = await createUser({ email, name, role, managerId, workspace });
  // On their workspace's roster, linked by email, so they can log their own work.
  const rostered = workspace ? await addToRoster(workspace, { name, email }) : false;
  const emailResult = await sendInviteEmail({ to: email, name, role });

  return Response.json({
    user,
    rostered,
    emailed: emailResult.sent,
    emailError: emailResult.sent ? undefined : emailResult.reason,
  });
}
