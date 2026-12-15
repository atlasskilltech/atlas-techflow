import { claudeUser, httpUrl, oneOf, str } from "@/lib/claude/access";
import { MANAGED_MODES, PROJECT_KINDS, deleteProject, projectDetail, updateProject, type ProjectPatch } from "@/lib/claude/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** GET — one project's summary. */
export async function GET(_req: Request, ctx: Ctx) {
  const me = await claudeUser("read");
  if (me instanceof Response) return me;
  const { id } = await ctx.params;
  const detail = await projectDetail(decodeURIComponent(id));
  if (!detail) return Response.json({ error: "Project not found" }, { status: 404 });
  return Response.json(detail);
}

/** PUT — edit what people own: name shown, type, Claude/Manual, links, notes, hidden. */
export async function PUT(req: Request, ctx: Ctx) {
  const me = await claudeUser("projects");
  if (me instanceof Response) return me;
  const { id } = await ctx.params;
  const pid = decodeURIComponent(id);
  if (!(await projectDetail(pid))) return Response.json({ error: "Project not found" }, { status: 404 });
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const patch: ProjectPatch = {};
  if ("displayName" in b) patch.displayName = str(b.displayName, 255);
  if ("kind" in b) patch.kind = oneOf(b.kind, PROJECT_KINDS, "repo");
  if ("managedMode" in b) patch.managedMode = oneOf(b.managedMode, MANAGED_MODES, "auto");
  if ("homepage" in b) patch.homepage = httpUrl(b.homepage);
  if ("url" in b) patch.url = httpUrl(b.url);
  if ("description" in b) patch.description = str(b.description, 2000);
  if ("notes" in b) patch.notes = str(b.notes, 4000);
  if ("hidden" in b) patch.hidden = Boolean(b.hidden);
  await updateProject(pid, patch);
  return Response.json({ ok: true });
}

/** DELETE — remove a project added by hand (synced projects are hidden instead, or they come back on the next sync). */
export async function DELETE(_req: Request, ctx: Ctx) {
  const me = await claudeUser("projects");
  if (me instanceof Response) return me;
  const { id } = await ctx.params;
  const pid = decodeURIComponent(id);
  const p = await projectDetail(pid);
  if (!p) return Response.json({ error: "Project not found" }, { status: 404 });
  if (p.source !== "manual")
    return Response.json({ error: "A synced project comes back on the next sync — hide it instead." }, { status: 400 });
  await deleteProject(pid);
  return Response.json({ ok: true });
}
