/**
 * POST /api/agent/confirm — the person pressed Confirm on a card Vincenzo
 * prepared. Body: { token }. The token is checked (signed, theirs, not
 * expired), then the change is sent through POST /api/workspace/[id] — the
 * same route the forms use — so every role rule is enforced again here.
 */
import { NextRequest } from "next/server";
import { currentUser } from "@/lib/auth/guard";
import { verifyAction } from "@/lib/agent/action-token";
import { stampFor } from "@/lib/agent/record";
import { resolveConfig } from "@/lib/db/team-types";
import { getRecord } from "@/lib/db/workspace";
import { uid } from "@/lib/utils";
import type { WorkspaceOp } from "@/lib/repo/ops";
import type { LogRecord } from "@/lib/types";
import { POST as workspacePOST } from "@/app/api/workspace/[id]/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status });

export async function POST(req: NextRequest) {
  const me = await currentUser();
  if (!me) return json({ error: "Unauthorized" }, 401);
  const body = (await req.json().catch(() => ({}))) as { token?: unknown };
  const checked = verifyAction(String(body.token ?? ""), me.id);
  if ("error" in checked) return json({ error: checked.error }, 400);
  const a = checked.action;

  const cfg = await resolveConfig(a.workspace);
  const log = cfg?.logs.find((l) => l.key === a.logKey);
  if (!cfg || !log) return json({ error: "That log no longer exists." }, 404);

  let op: WorkspaceOp;
  let id: string;
  if (a.kind === "add") {
    id = uid(log.key);
    const record = { source: "manual", ...a.values, id } as LogRecord;
    Object.assign(record, stampFor(log, undefined, a.values, me.name));
    op = { op: "record.add", logKey: log.key, record };
  } else {
    const found = await getRecord(cfg.id, a.id);
    if (!found) return json({ error: "That entry no longer exists." }, 404);
    id = found.record.id;
    if (a.kind === "delete") {
      op = { op: "record.delete", id };
    } else {
      const patch = { ...a.values, ...stampFor(log, found.record, a.values, me.name) };
      op = { op: "record.update", id, patch };
    }
  }

  const inner = new NextRequest(new URL(`/api/workspace/${encodeURIComponent(cfg.id)}`, req.url), {
    method: "POST",
    headers: { "content-type": "application/json", cookie: req.headers.get("cookie") ?? "" },
    body: JSON.stringify(op),
  });
  const res = await workspacePOST(inner, { params: Promise.resolve({ id: cfg.id }) });
  const out = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) return json({ error: out.error ?? "Could not save." }, res.status);
  return json({ ok: true, kind: a.kind, id, workspace: cfg.id, logKey: log.key, logLabel: log.label });
}
