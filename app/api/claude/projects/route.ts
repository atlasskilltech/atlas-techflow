import { claudeUser, httpUrl, oneOf, str } from "@/lib/claude/access";
import { repoFullName } from "@/lib/claude/detect";
import {
  MANAGED_MODES,
  PROJECT_KINDS,
  accountView,
  createManualProject,
  listAccounts,
  listProjects,
  usageTotals,
} from "@/lib/claude/store";
import { loadConnections } from "@/lib/sync/connections";
import { isAdmin } from "@/lib/auth/roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET — every project with its stats, the accounts (no secrets) and Claude Code usage (30 days). */
export async function GET() {
  const me = await claudeUser("read");
  if (me instanceof Response) return me;
  try {
    const [projects, accounts, usage, conns] = await Promise.all([
      listProjects(),
      listAccounts(),
      usageTotals(30),
      loadConnections().catch(() => new Map()),
    ]);
    const shared = Boolean(conns.get("github")?.secret || process.env.SYNC_GITHUB_TOKEN || process.env.GITHUB_TOKEN);
    return Response.json({
      projects,
      accounts: accounts.map((a) => accountView(a, shared)),
      usage,
      sharedGithub: shared,
      canManageAccounts: isAdmin(me.role),
    });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Could not load projects" }, { status: 500 });
  }
}

/** POST — add a project by hand (a portal, an app not on GitHub, …). */
export async function POST(req: Request) {
  const me = await claudeUser("projects");
  if (me instanceof Response) return me;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const name = str(b.name, 255);
  if (!name) return Response.json({ error: "Give the project a name." }, { status: 400 });
  const url = httpUrl(b.url);
  const id = await createManualProject({
    name,
    kind: oneOf(b.kind, PROJECT_KINDS, "portal"),
    managedMode: oneOf(b.managedMode, MANAGED_MODES, "manual"),
    url,
    homepage: httpUrl(b.homepage),
    description: str(b.description, 2000),
    notes: str(b.notes, 4000),
    fullName: repoFullName(url),
  });
  return Response.json({ id });
}
