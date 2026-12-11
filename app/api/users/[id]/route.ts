import type { NextRequest } from "next/server";
import { currentUser } from "@/lib/auth/guard";
import { countAdmins, deleteUser, findByEmail, findById, updateUser, type UpdateUserInput } from "@/lib/db/users";
import type { Role } from "@/lib/auth/types";
import { WORKSPACE_IDS, WORKSPACES, isWorkspaceId } from "@/lib/config";
import { addToRoster } from "@/lib/db/roster-link";
import { listRoster, renameInRecords, writeMember } from "@/lib/db/workspace";
import { ownerFields } from "@/lib/repo/ops";

/** Keep roster entries linked to this user in step with their name / email. */
async function syncRoster(oldEmail: string, patch: UpdateUserInput) {
  if (patch.name === undefined && patch.email === undefined) return;
  for (const ws of WORKSPACE_IDS) {
    const roster = await listRoster(ws);
    const m = roster.find((x) => (x.email ?? "").toLowerCase() === oldEmail.toLowerCase());
    if (!m) continue;
    const name = patch.name && !roster.some((o) => o.id !== m.id && o.name.toLowerCase() === patch.name!.toLowerCase())
      ? patch.name
      : m.name;
    await writeMember(ws, { ...m, name, email: patch.email ?? m.email });
    await renameInRecords(ws, ownerFields(WORKSPACES[ws]), m.name, name);
  }
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ROLES: Role[] = ["Admin", "Manager", "Member"];

/** PUT — Admin edits anyone (name/email/role/manager); Manager edits own employee's name. */
export async function PUT(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const target = await findById(id);
  if (!target) return Response.json({ error: "User not found" }, { status: 404 });

  const body = (await req.json()) as {
    name?: string;
    email?: string;
    role?: string;
    managerId?: string | null;
    workspace?: string | null;
  };
  if (typeof body.name === "string") body.name = body.name.trim();

  if (me.role === "Admin") {
    const patch: UpdateUserInput = {};
    if (typeof body.name === "string") patch.name = body.name;
    if (typeof body.email === "string") {
      const email = body.email.trim().toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(email)) {
        return Response.json({ error: "A valid email is required." }, { status: 400 });
      }
      if (email !== target.email) {
        const other = await findByEmail(email);
        if (other && other.id !== id) {
          return Response.json({ error: "A user with this email already exists." }, { status: 409 });
        }
        patch.email = email;
      }
    }
    if (ROLES.includes(body.role as Role)) patch.role = body.role as Role;
    if (body.managerId !== undefined) patch.managerId = body.managerId ?? null;
    if (body.workspace !== undefined) {
      if (body.workspace !== null && !isWorkspaceId(body.workspace)) {
        return Response.json({ error: "Unknown workspace." }, { status: 400 });
      }
      patch.workspace = body.workspace;
    }
    if (patch.role && target.role === "Admin" && patch.role !== "Admin" && (await countAdmins()) <= 1) {
      return Response.json({ error: "Cannot change the role of the only admin." }, { status: 400 });
    }
    await updateUser(id, patch);
    await syncRoster(target.email, patch);
    if (patch.workspace && patch.workspace !== target.workspace) {
      await addToRoster(patch.workspace, { name: patch.name ?? target.name, email: patch.email ?? target.email });
    }
  } else if (me.role === "Manager") {
    if (target.managerId !== me.id) return Response.json({ error: "Forbidden" }, { status: 403 });
    const patch: UpdateUserInput = {};
    if (typeof body.name === "string") patch.name = body.name;
    await updateUser(id, patch);
    await syncRoster(target.email, patch);
  } else {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  return Response.json({ ok: true });
}

/** DELETE — Admin deletes anyone (manager delete cascades employees); Manager deletes own employee. */
export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  if (id === me.id) return Response.json({ error: "You cannot delete your own account." }, { status: 400 });
  const target = await findById(id);
  if (!target) return Response.json({ error: "User not found" }, { status: 404 });

  if (me.role === "Admin") {
    if (target.role === "Admin" && (await countAdmins()) <= 1) {
      return Response.json({ error: "Cannot delete the only admin." }, { status: 400 });
    }
    await deleteUser(id);
  } else if (me.role === "Manager") {
    if (target.managerId !== me.id) return Response.json({ error: "Forbidden" }, { status: 403 });
    await deleteUser(id);
  } else {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  return Response.json({ ok: true });
}
