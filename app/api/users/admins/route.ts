import { currentUser } from "@/lib/auth/guard";
import { ensureAdmin, listAll } from "@/lib/db/users";
import { isAdmin } from "@/lib/auth/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET — who can change roles: every Super Admin and Admin, by name and role
 * only (no e-mail), for any signed-in user, so a Manager or Standard User
 * knows whom to ask.
 */
export async function GET() {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  await ensureAdmin().catch(() => undefined); // existing Admins become Super Admins if there is none yet
  const admins = (await listAll())
    .filter((u) => isAdmin(u.role))
    .map((u) => ({ name: u.name || "Unnamed", role: u.role }))
    .sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === "Super Admin" ? -1 : 1));
  return Response.json(admins);
}
