/** DELETE /api/intos-keys/:id — revoke an IntelligenceOS key at once. Super Admin only. */
import { currentUser } from "@/lib/auth/guard";
import { isSuperAdmin } from "@/lib/auth/roles";
import { revokeKey } from "@/lib/intos/keys";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!isSuperAdmin(me.role)) return Response.json({ error: "Only a Super Admin manages IntelligenceOS keys." }, { status: 403 });
  const { id } = await ctx.params;
  const ok = await revokeKey(id);
  return Response.json(ok ? { ok: true } : { error: "No such key, or it is already revoked." }, { status: ok ? 200 : 404 });
}
