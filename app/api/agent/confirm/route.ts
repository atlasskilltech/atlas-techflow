/**
 * POST /api/agent/confirm — the person pressed Confirm on a card TARA
 * prepared. Body: { token, chatId } — the token is checked (signed, theirs, not
 * expired), the card must be in the person's own chat and not already saved or
 * cancelled (a card is used once), then the change is sent through
 * POST /api/workspace/[id] — the same route the forms use — so every role rule
 * is enforced again here, and its outcome is saved in the chat (lib/agent/cards.ts).
 */
import { NextRequest } from "next/server";
import { currentUser } from "@/lib/auth/guard";
import { confirmCard } from "@/lib/agent/cards";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status });

export async function POST(req: NextRequest) {
  const me = await currentUser();
  if (!me) return json({ error: "Unauthorized" }, 401);
  const body = (await req.json().catch(() => ({}))) as { token?: unknown; chatId?: unknown; via?: unknown };
  const chatId = typeof body.chatId === "string" ? body.chatId : "";
  const out = await confirmCard(req, me, chatId, String(body.token ?? ""), body.via === "voice" ? "voice" : "text");
  if (!out.ok) return json({ error: out.error }, out.status);
  const { ok, kind, id, workspace, logKey, logLabel, note } = out;
  return json({ ok, kind, id, workspace, logKey, logLabel, note });
}
