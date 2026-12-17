/**
 * Save a change Vincenzo prepared. SERVER-ONLY. It goes through
 * POST /api/workspace/[id] — the same route the forms use — with the person's
 * own session cookie, so every role rule is enforced there again.
 * Used by Confirm (update / delete cards) and directly for a new ticket.
 */
import { NextRequest } from "next/server";
import type { User } from "@/lib/auth/types";
import type { AgentAction } from "./action-token";
import { stampFor } from "./record";
import { resolveConfig } from "@/lib/db/team-types";
import { getRecord } from "@/lib/db/workspace";
import { uid } from "@/lib/utils";
import type { WorkspaceOp } from "@/lib/repo/ops";
import type { LogRecord } from "@/lib/types";
import { POST as workspacePOST } from "@/app/api/workspace/[id]/route";

export type SaveResult =
  | { ok: true; id: string; workspace: string; logKey: string; logLabel: string }
  | { ok: false; error: string; status: number };

export async function executeAction(req: Request, me: User, a: AgentAction): Promise<SaveResult> {
  const cfg = await resolveConfig(a.workspace);
  const log = cfg?.logs.find((l) => l.key === a.logKey);
  if (!cfg || !log) return { ok: false, error: "That log no longer exists.", status: 404 };

  let op: WorkspaceOp;
  let id: string;
  if (a.kind === "add") {
    id = uid(log.key);
    const record = { source: "manual", ...a.values, id } as LogRecord;
    Object.assign(record, stampFor(log, undefined, a.values, me.name));
    op = { op: "record.add", logKey: log.key, record };
  } else {
    const found = await getRecord(cfg.id, a.id);
    if (!found) return { ok: false, error: "That entry no longer exists.", status: 404 };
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
  if (!res.ok) return { ok: false, error: out.error ?? "Could not save.", status: res.status };
  return { ok: true, id, workspace: cfg.id, logKey: log.key, logLabel: log.label };
}
