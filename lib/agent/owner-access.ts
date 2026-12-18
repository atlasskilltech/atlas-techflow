/**
 * Who manages TARA's autonomy, missions and the proposals waiting for her owner:
 * the owner, the backup or a Super Admin. SERVER-ONLY.
 */
import { currentUser } from "@/lib/auth/guard";
import { isSuperAdmin } from "@/lib/auth/roles";
import type { User } from "@/lib/auth/types";
import { getAgentOwner } from "./owner-store";

export const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function ownerOrSuperAdmin(): Promise<{ me: User; as: "owner" | "backup" | "super_admin" } | { response: Response }> {
  const me = await currentUser();
  if (!me) return { response: json({ error: "Unauthorized" }, 401) };
  if (isSuperAdmin(me.role)) return { me, as: "super_admin" };
  const s = await getAgentOwner();
  if (s.owner?.userId === me.id) return { me, as: "owner" };
  if (s.backup?.userId === me.id) return { me, as: "backup" };
  return { response: json({ error: "Only TARA's owner, the backup or a Super Admin can do this." }, 403) };
}
