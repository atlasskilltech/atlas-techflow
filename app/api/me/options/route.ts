import type { NextRequest } from "next/server";
import { currentUser, canOpenWorkspace } from "@/lib/auth/guard";
import { resolveConfig } from "@/lib/db/team-types";
import { addUserOption, listUserOptions, removeUserOption, renameUserOption } from "@/lib/db/user-options";
import { cleanOther } from "@/lib/log/other";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** List keys of this team type whose dropdowns offer "Other". */
async function otherLists(workspace: string): Promise<Set<string> | null> {
  const cfg = await resolveConfig(workspace);
  if (!cfg) return null;
  const keys = new Set<string>();
  for (const log of cfg.logs) for (const f of log.fields) if (f.allowOther && f.listKey) keys.add(f.listKey);
  return keys;
}

/** GET ?workspace= — the signed-in user's own dropdown choices. */
export async function GET(req: NextRequest) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const workspace = req.nextUrl.searchParams.get("workspace") ?? "";
  if (!canOpenWorkspace(me, workspace)) return Response.json({ error: "Forbidden" }, { status: 403 });
  return Response.json({ lists: await listUserOptions(me.id, workspace) });
}

async function parse(req: NextRequest) {
  const me = await currentUser();
  if (!me) return { error: Response.json({ error: "Unauthorized" }, { status: 401 }) };
  const body = (await req.json().catch(() => ({}))) as { workspace?: string; listKey?: string; value?: string; newValue?: string };
  const workspace = String(body.workspace ?? "");
  const listKey = String(body.listKey ?? "");
  const value = cleanOther(String(body.value ?? ""));
  if (!canOpenWorkspace(me, workspace)) return { error: Response.json({ error: "Forbidden" }, { status: 403 }) };
  const keys = await otherLists(workspace);
  if (!keys?.has(listKey)) return { error: Response.json({ error: "This list can't have your own choices." }, { status: 400 }) };
  if (!value) return { error: Response.json({ error: "Type a value." }, { status: 400 }) };
  return { me, workspace, listKey, value, newValue: cleanOther(String(body.newValue ?? "")) };
}

/** POST {workspace, listKey, value} — add one of my own choices. */
export async function POST(req: NextRequest) {
  const p = await parse(req);
  if ("error" in p) return p.error;
  if (!(await addUserOption(p.me.id, p.workspace, p.listKey, p.value))) {
    return Response.json({ error: "You have added the most choices allowed for this list." }, { status: 409 });
  }
  return Response.json({ value: p.value, lists: await listUserOptions(p.me.id, p.workspace) });
}

/** PUT {workspace, listKey, value, newValue} — rename one of my own choices. */
export async function PUT(req: NextRequest) {
  const p = await parse(req);
  if ("error" in p) return p.error;
  if (!p.newValue) return Response.json({ error: "Type the new name." }, { status: 400 });
  const mine = (await listUserOptions(p.me.id, p.workspace))[p.listKey] ?? [];
  if (!mine.includes(p.value)) return Response.json({ error: "Only your own choices can be changed." }, { status: 404 });
  await renameUserOption(p.me.id, p.workspace, p.listKey, p.value, p.newValue);
  return Response.json({ value: p.newValue, lists: await listUserOptions(p.me.id, p.workspace) });
}

/** DELETE {workspace, listKey, value} — remove one of my own choices. */
export async function DELETE(req: NextRequest) {
  const p = await parse(req);
  if ("error" in p) return p.error;
  await removeUserOption(p.me.id, p.workspace, p.listKey, p.value);
  return Response.json({ lists: await listUserOptions(p.me.id, p.workspace) });
}
