/**
 * Who manages TARA's autonomy, missions and the proposals waiting for her owner:
 * the owner, the backup or a Super Admin. SERVER-ONLY.
 */
import { currentUser } from "@/lib/auth/guard";
import { isSuperAdmin } from "@/lib/auth/roles";
import type { User } from "@/lib/auth/types";
import { getAgentOwner } from "./owner-store";

export const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** As what this person manages TARA (owner, backup, Super Admin), or null when they don't. */
export async function managerAs(me: Pick<User, "id" | "role">): Promise<"owner" | "backup" | "super_admin" | null> {
  if (isSuperAdmin(me.role)) return "super_admin";
  const s = await getAgentOwner();
  if (s.owner?.userId === me.id) return "owner";
  if (s.backup?.userId === me.id) return "backup";
  return null;
}

export const NOT_MANAGER = "Only TARA's owner, the backup or a Super Admin can do this.";

export async function ownerOrSuperAdmin(): Promise<{ me: User; as: "owner" | "backup" | "super_admin" } | { response: Response }> {
  const me = await currentUser();
  if (!me) return { response: json({ error: "Unauthorized" }, 401) };
  const as = await managerAs(me);
  if (as) return { me, as };
  return { response: json({ error: NOT_MANAGER }, 403) };
}
