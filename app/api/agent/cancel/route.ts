/** POST /api/agent/cancel — { chatId, token }: the person pressed Cancel on a card. Nothing is changed in the logs (lib/agent/cards.ts). */
import type { NextRequest } from "next/server";
import { currentUser } from "@/lib/auth/guard";
import { cancelCard } from "@/lib/agent/cards";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { chatId?: unknown; token?: unknown; via?: unknown };
  const out = await cancelCard(me, String(body.chatId ?? ""), String(body.token ?? ""), body.via === "voice" ? "voice" : "text");
  if (!out.ok) return Response.json({ error: out.error }, { status: out.status });
  return Response.json({ ok: true });
}
