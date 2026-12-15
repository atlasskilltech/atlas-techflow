/** Who may use Claude Projects. SERVER-ONLY. Admin: everything. Manager: read, sync, edit projects. */
import { currentUser } from "@/lib/auth/guard";
import type { User } from "@/lib/auth/types";
import { isAdmin } from "@/lib/auth/roles";

export async function claudeUser(need: "read" | "projects" | "accounts"): Promise<User | Response> {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (isAdmin(me.role)) return me;
  if (me.role === "Manager" && need !== "accounts") return me;
  return Response.json({ error: "Only an Admin can do this." }, { status: 403 });
}

export const str = (v: unknown, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");
export const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T =>
  list.includes(v as T) ? (v as T) : fallback;
export const httpUrl = (v: unknown): string => {
  const s = str(v, 1000);
  if (!s) return "";
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : "";
  } catch {
    return "";
  }
};
