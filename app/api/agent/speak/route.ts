/** POST /api/agent/speak — { text }: Vincenzo's voice (mp3) for a reply. Signed-in users only. */
import type { NextRequest } from "next/server";
import { currentUser } from "@/lib/auth/guard";
import { AiError, speak } from "@/lib/agent/openai";
import { speakable } from "@/lib/agent/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { text?: unknown };
  const text = speakable(String(body.text ?? "")).slice(0, 2000);
  if (!text) return Response.json({ error: "Nothing to say." }, { status: 400 });
  try {
    const audio = await speak(text);
    return new Response(audio, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof AiError) return Response.json({ error: err.message }, { status: err.status });
    console.error("[agent:speak]", err);
    return Response.json({ error: "Could not make the voice." }, { status: 500 });
  }
}
