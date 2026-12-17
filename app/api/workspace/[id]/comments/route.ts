/**
 * Work Item comments.
 *   GET  /api/workspace/[id]/comments?recordId=…  the thread of one entry
 *   GET  /api/workspace/[id]/comments?counts=1    how many comments each entry has
 *   POST /api/workspace/[id]/comments  { recordId, body }  add one (as the signed-in person)
 * A comment on a Procurement work item is sent to the Procurement ticket (lib/procurement/sync.ts).
 */
import type { NextRequest } from "next/server";
import { canOpenWorkspace, currentUser } from "@/lib/auth/guard";
import { resolveConfig } from "@/lib/db/team-types";
import { getRecord, writeRecord } from "@/lib/db/workspace";
import { MAX_COMMENT, addComment, countsByRecord, listComments } from "@/lib/procurement/comments";
import { pushInBackground, shouldPush } from "@/lib/procurement/sync";
import { pushInBackground as pushToPortals, shouldPushPortal } from "@/lib/portalsync/sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status });

async function gate(id: string) {
  if (!(await resolveConfig(id))) return { error: json({ error: "Unknown team type" }, 404) };
  const me = await currentUser();
  if (!me) return { error: json({ error: "Unauthorized" }, 401) };
  if (!canOpenWorkspace(me, id)) return { error: json({ error: "You can only open your own team's data." }, 403) };
  return { me };
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const g = await gate(id);
  if (g.error) return g.error;
  try {
    const sp = req.nextUrl.searchParams;
    if (sp.get("counts")) return json({ counts: await countsByRecord(id) });
    const recordId = (sp.get("recordId") ?? "").trim();
    if (!recordId) return json({ error: "recordId is required" }, 400);
    return json({ comments: await listComments(id, recordId) });
  } catch (err) {
    console.error(`[comments:GET:${id}]`, err);
    return json({ error: "Could not load the comments." }, 500);
  }
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const g = await gate(id);
  if (g.error) return g.error;
  const me = g.me;
  let input: { recordId?: unknown; body?: unknown };
  try {
    input = (await req.json()) as typeof input;
  } catch {
    return json({ error: "Invalid request" }, 400);
  }
  const recordId = String(input.recordId ?? "").trim();
  const body = String(input.body ?? "").trim();
  if (!recordId) return json({ error: "recordId is required" }, 400);
  if (!body) return json({ error: "Write a comment first." }, 400);
  if (body.length > MAX_COMMENT) return json({ error: `A comment can be at most ${MAX_COMMENT} characters.` }, 400);
  try {
    const found = await getRecord(id, recordId);
    if (!found) return json({ error: "Entry not found" }, 404);
    const commentId = await addComment({ workspace: id, recordId, authorName: me.name, authorEmail: me.email, body });
    if (shouldPush(found.logKey, found.record)) pushInBackground(id, recordId);
    if (await shouldPushPortal(id, found.logKey, found.record)) {
      // a comment is a change too: newer than the portal's copy, so the portal applies it
      await writeRecord(id, { ...found.record, syncChangedAt: new Date().toISOString() });
      pushToPortals(id, recordId, { name: me.name, email: me.email });
    }
    return json({ ok: true, id: commentId, comments: await listComments(id, recordId) }, 201);
  } catch (err) {
    console.error(`[comments:POST:${id}]`, err);
    return json({ error: "Could not save the comment." }, 500);
  }
}
