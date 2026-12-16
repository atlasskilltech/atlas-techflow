/**
 * POST /api/agent/transcribe — multipart { audio, language? }: speech → text,
 * for browsers without built-in speech recognition. Signed-in users only.
 * Nothing is stored.
 */
import type { NextRequest } from "next/server";
import { currentUser } from "@/lib/auth/guard";
import { AiError, transcribe } from "@/lib/agent/openai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BYTES = 15 * 1024 * 1024;

export async function POST(req: NextRequest) {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const form = await req.formData().catch(() => null);
  const audio = form?.get("audio");
  if (!(audio instanceof Blob) || !audio.size) return Response.json({ error: "No recording." }, { status: 400 });
  if (audio.size > MAX_BYTES) return Response.json({ error: "That recording is too long." }, { status: 413 });
  const lang = String(form?.get("language") ?? "").toLowerCase();
  try {
    const ext = /mp4|m4a|aac/.test(audio.type) ? "m4a" : /ogg/.test(audio.type) ? "ogg" : "webm";
    const text = await transcribe(audio, `speech.${ext}`, /^(hi|en)$/.test(lang) ? lang : "");
    return Response.json({ text });
  } catch (err) {
    if (err instanceof AiError) return Response.json({ error: err.message }, { status: err.status });
    console.error("[agent:transcribe]", err);
    return Response.json({ error: "Could not understand the recording." }, { status: 500 });
  }
}
