import { claudeUser, oneOf, str } from "@/lib/claude/access";
import { ACCOUNT_KINDS, createAccount } from "@/lib/claude/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST — connect a Claude account (Admin).
 *   github:    { name, owner, repos?, secret? (token; blank = Portal Activity's GitHub connection) }
 *   anthropic: { name, secret (Admin API key) }
 *   push:      { name } → answers { pushKey } ONCE.
 */
export async function POST(req: Request) {
  const me = await claudeUser("accounts");
  if (me instanceof Response) return me;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const kind = oneOf(b.kind, ACCOUNT_KINDS, "github");
  const name = str(b.name, 255);
  if (!name) return Response.json({ error: "Give the account a name." }, { status: 400 });
  const owner = str(b.owner, 255).replace(/^https?:\/\/github\.com\//i, "").replace(/\/.*$/, "");
  const secret = str(b.secret, 1000);
  if (kind === "github" && !owner) return Response.json({ error: "Enter the GitHub user or organisation." }, { status: 400 });
  if (kind === "anthropic" && !secret.startsWith("sk-ant-admin"))
    return Response.json({ error: "Paste an Admin API key (it starts with sk-ant-admin)." }, { status: 400 });
  const out = await createAccount({ name, kind, owner, repos: str(b.repos, 2000), secret });
  return Response.json(out);
}
