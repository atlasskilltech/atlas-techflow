/** GET /agent-api/memory — tara_memory: TechTrack's structure as the named person can see it (no personal values). */
import type { NextRequest } from "next/server";
import { guard, json } from "@/lib/intos/api";
import { buildMemory } from "@/lib/intos/brain";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const g = await guard(req, { scope: "read", needUser: true });
  if ("response" in g) return g.response;
  try {
    return json(await buildMemory(g.user!));
  } catch (err) {
    console.error("[agent-api:memory]", err);
    return json({ error: "TARA's memory can't be read right now." }, 500);
  }
}
