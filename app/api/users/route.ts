import type { NextRequest } from "next/server";
import { currentUser } from "@/lib/auth/guard";
import { createUser, emailExists, listAll, listByManager } from "@/lib/db/users";
import { generatePassword, hashPassword } from "@/lib/auth/password";
import { sendCredentialsEmail } from "@/lib/email/sendgrid";
import type { Role } from "@/lib/auth/types";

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

/** POST — create a user; password is generated and emailed. */
export async function POST(req: NextRequest) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (me.role !== "Admin" && me.role !== "Manager") {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = (await req.json()) as { email?: string; name?: string; role?: string; managerId?: string | null };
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

  const password = generatePassword();
  const user = await createUser({ email, name, role, managerId, passwordHash: hashPassword(password) });
  const emailResult = await sendCredentialsEmail({ to: email, name, password, role });

  return Response.json({
    user,
    emailed: emailResult.sent,
    emailError: emailResult.sent ? undefined : emailResult.reason,
  });
}
