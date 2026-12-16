/**
 * POST /api/agent/confirm — the person pressed Confirm on a card Vincenzo
 * prepared. Body: { token }. The token is checked (signed, theirs, not
 * expired), then the change is sent through POST /api/workspace/[id] — the
 * same route the forms use — so every role rule is enforced again here.
 * Body: { token, chatId } — the card must be in the person's own chat and not
 * already saved or cancelled (a card is used once), and its outcome is saved there.
 */
import { NextRequest } from "next/server";
import { currentUser } from "@/lib/auth/guard";
import { verifyAction, type AgentAction } from "@/lib/agent/action-token";
import type { User } from "@/lib/auth/types";
import { stampFor } from "@/lib/agent/record";
import { resolveConfig } from "@/lib/db/team-types";
import { getRecord } from "@/lib/db/workspace";
import { uid } from "@/lib/utils";
import type { WorkspaceOp } from "@/lib/repo/ops";
import type { LogRecord } from "@/lib/types";
import { POST as workspacePOST } from "@/app/api/workspace/[id]/route";
import { appendMessage, findCard, setCardState } from "@/lib/agent/chats";

/** Cards being saved right now (a double click must not save twice). */
const inFlight = new Set<string>();

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status });

export async function POST(req: NextRequest) {
  const me = await currentUser();
  if (!me) return json({ error: "Unauthorized" }, 401);
  const body = (await req.json().catch(() => ({}))) as { token?: unknown; chatId?: unknown; via?: unknown };
  const chatId = typeof body.chatId === "string" ? body.chatId : "";
  const token = String(body.token ?? "");
  const checked = verifyAction(token, me.id);
  if ("error" in checked) return json({ error: checked.error }, 400);
  const a = checked.action;
  const card = chatId ? await findCard(me.id, chatId, token) : null;
  if (!card) return json({ error: "This card is not in your chat any more." }, 404);
  if (card.state === "done") return json({ error: "Already saved." }, 409);
  if (card.state === "cancelled") return json({ error: "This card was cancelled. Ask Vincenzo again." }, 409);
  if (inFlight.has(token)) return json({ error: "Already saving." }, 409);
  inFlight.add(token);
  try {
    return await save(req, me, a, chatId, token, body.via === "voice" ? "voice" : "text");
  } finally {
    inFlight.delete(token);
  }
}

async function save(req: NextRequest, me: User, a: AgentAction, chatId: string, token: string, via: "text" | "voice") {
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
  if (!res.ok) {
    const error = out.error ?? "Could not save.";
    await setCardState(me.id, chatId, token, { state: "error", note: error }).catch(() => false);
    return json({ error }, res.status);
  }
  const verb = a.kind === "add" ? "Created" : a.kind === "update" ? "Updated" : "Deleted";
  const note = `✅ ${verb} in ${log.label}.`;
  if ((await setCardState(me.id, chatId, token, { state: "done", logKey: log.key }).catch(() => false))) {
    await appendMessage(chatId, { role: "assistant", content: note, via }).catch(() => undefined);
  }
  return json({ ok: true, kind: a.kind, id, workspace: cfg.id, logKey: log.key, logLabel: log.label, note });
}
