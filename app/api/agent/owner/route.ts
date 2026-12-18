/**
 * TARA's owner and backup (ATLAS Agent Owner Standard v1). SUPER ADMIN ONLY —
 * set on the IntelligenceOS page.
 *   GET — { owner, backup, candidates: [{ id, name, email, role }] } (active users only)
 *   PUT — { ownerId, backupId? } (ownerId empty = no owner: everything works as before)
 * Every change is written to TARA's activity log.
 */
import type { NextRequest } from "next/server";
import { currentUser } from "@/lib/auth/guard";
import { isSuperAdmin } from "@/lib/auth/roles";
import { listAll } from "@/lib/db/users";
import { candidateError } from "@/lib/agent/owner";
import { getAgentOwner, saveAgentOwner } from "@/lib/agent/owner-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function superAdmin() {
  const me = await currentUser();
  if (!me) return { response: json({ error: "Unauthorized" }, 401) };
  if (!isSuperAdmin(me.role)) return { response: json({ error: "Only a Super Admin sets TARA's owner." }, 403) };
  return { me };
}

export async function GET() {
  const g = await superAdmin();
  if ("response" in g) return g.response;
  const [setting, users] = await Promise.all([getAgentOwner(), listAll()]);
  const candidates = users
    .filter((u) => !candidateError(u, "owner"))
    .map((u) => ({ id: u.id, name: u.name || u.email, email: u.email, role: u.role }));
  return json({ ...setting, candidates });
}

export async function PUT(req: NextRequest) {
  const g = await superAdmin();
  if ("response" in g) return g.response;
  const body = (await req.json().catch(() => ({}))) as { ownerId?: unknown; backupId?: unknown };
  const out = await saveAgentOwner({ ownerId: typeof body.ownerId === "string" ? body.ownerId : null, backupId: typeof body.backupId === "string" ? body.backupId : null }, g.me);
  if (!out.ok) return json({ error: out.error }, 400);
  return json(out.setting);
}
