/**
 * POST /api/portal-sync/check { platform } — before a new Work Item is saved: for every
 * connected portal its Platform names, does the signed-in person have an account there?
 * The ticket is raised on the portal in their name, so a missing account stops the save.
 */
import { currentUser } from "@/lib/auth/guard";
import { checkAccounts } from "@/lib/portalsync/sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { platform?: unknown };
  const platform = Array.isArray(body.platform) ? body.platform.map(String).join("; ") : String(body.platform ?? "");
  try {
    const missing = await checkAccounts(platform, me.email);
    return Response.json({ ok: missing.length === 0, missing });
  } catch (err) {
    console.error("[portal-sync:check]", err);
    return Response.json({ ok: true, missing: [] });
  }
}
