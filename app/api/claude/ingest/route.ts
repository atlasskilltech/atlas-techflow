import { str } from "@/lib/claude/access";
import { repoFullName, repoProjectId, sessionIdsOf } from "@/lib/claude/detect";
import { accountByPushKey, saveEvents, upsertSyncedProject } from "@/lib/claude/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST — a push account reports Claude work (no login; header `x-claude-key: ccp_…`).
 * Body (one item, or { items: [...] } up to 100):
 *   { repo?: "owner/repo" or a GitHub URL, project?: "Portal name",
 *     session?: "https://claude.ai/code/session_…" or "session_…",
 *     title?, actor?, at?: ISO time, url? }
 * A repo lands on the same project as a GitHub sync of it; a name makes its own project.
 */
export async function POST(req: Request) {
  const account = await accountByPushKey(req.headers.get("x-claude-key") ?? "");
  if (!account) return Response.json({ error: "Unknown or disabled push key" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return Response.json({ error: "Send JSON" }, { status: 400 });
  const items = (Array.isArray(body.items) ? body.items : [body]).slice(0, 100) as Record<string, unknown>[];
  let saved = 0;
  const refused: string[] = [];
  for (const it of items) {
    const full = repoFullName(str(it.repo, 300));
    const name = str(it.project, 200);
    if (!full && !name) {
      refused.push("needs repo or project");
      continue;
    }
    const slug = (full ?? name).toLowerCase().replace(/[^a-z0-9/._-]+/g, "-");
    const projectId = full ? repoProjectId(full) : `push:${slug}`;
    await upsertSyncedProject({
      id: projectId,
      accountId: account.id,
      source: "push",
      fullName: full ?? name,
      name: full ? full.split("/")[1] : name,
      url: full ? `https://github.com/${full}` : null,
    });
    const rawSession = str(it.session, 300);
    const sessions = sessionIdsOf(rawSession).concat(/^session_[A-Za-z0-9_-]+$/.test(rawSession) ? [rawSession] : []);
    const at = str(it.at, 40);
    const when = at && !isNaN(Date.parse(at)) ? new Date(at).toISOString() : new Date().toISOString();
    const title = str(it.title, 300) || "Claude Code session";
    await saveEvents([
      {
        id: `${projectId}~${sessions[0] ?? `${when}:${title}`}`.slice(0, 255),
        projectId,
        kind: "session",
        title,
        author: str(it.actor, 200),
        at: when,
        url: str(it.url, 1000) || null,
        claude: true,
        sessions,
      },
    ]);
    saved++;
  }
  return Response.json({ saved, refused });
}
