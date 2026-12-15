import { claudeUser, str } from "@/lib/claude/access";
import { deleteAccount, getAccount, rotatePushKey, updateAccount } from "@/lib/claude/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** PUT — edit an account (Admin). { rotateKey: true } issues a new push key, answered once. */
export async function PUT(req: Request, ctx: Ctx) {
  const me = await claudeUser("accounts");
  if (me instanceof Response) return me;
  const { id } = await ctx.params;
  const a = await getAccount(id);
  if (!a) return Response.json({ error: "Account not found" }, { status: 404 });
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (b.rotateKey) {
    if (a.kind !== "push") return Response.json({ error: "Only a push account has a key." }, { status: 400 });
    return Response.json({ pushKey: await rotatePushKey(id) });
  }
  const secret = str(b.secret, 1000);
  if (a.kind === "anthropic" && secret && !secret.startsWith("sk-ant-admin"))
    return Response.json({ error: "Paste an Admin API key (it starts with sk-ant-admin)." }, { status: 400 });
  await updateAccount(id, {
    name: "name" in b ? str(b.name, 255) || a.name : undefined,
    owner: "owner" in b ? str(b.owner, 255) : undefined,
    repos: "repos" in b ? str(b.repos, 2000) : undefined,
    secret,
    clearSecret: Boolean(b.clearSecret),
    enabled: "enabled" in b ? Boolean(b.enabled) : undefined,
  });
  return Response.json({ ok: true });
}

/** DELETE — remove an account with the projects and activity it synced (Admin). */
export async function DELETE(_req: Request, ctx: Ctx) {
  const me = await claudeUser("accounts");
  if (me instanceof Response) return me;
  const { id } = await ctx.params;
  await deleteAccount(id);
  return Response.json({ ok: true });
}
