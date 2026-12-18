/**
 * TARA's missions (Agent Autonomy Standard v1).
 *   GET  — { missions: [...] }
 *   POST — { id, action: "enable" | "disable" | "run" }
 * Owner, backup or Super Admin.
 */
import type { NextRequest } from "next/server";
import { ownerOrSuperAdmin, json } from "@/lib/agent/owner-access";
import { listMissions, runMissionNow, setMissionEnabled } from "@/lib/agent/missions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const g = await ownerOrSuperAdmin();
  if ("response" in g) return g.response;
  try {
    return json({ missions: await listMissions() });
  } catch (err) {
    console.error("[agent:missions] list", err);
    return json({ error: "TARA's missions can't be read right now." }, 500);
  }
}

export async function POST(req: NextRequest) {
  const g = await ownerOrSuperAdmin();
  if ("response" in g) return g.response;
  const body = (await req.json().catch(() => ({}))) as { id?: unknown; action?: unknown };
  const id = typeof body.id === "string" ? body.id : "";
  const action = String(body.action ?? "");
  if (!id) return json({ error: "Which mission?" }, 400);
  if (action === "enable" || action === "disable") {
    return (await setMissionEnabled(id, action === "enable", g.me)) ? json({ ok: true }) : json({ error: "No such mission." }, 404);
  }
  if (action === "run") {
    return (await runMissionNow(id)) ? json({ ok: true, note: "Started. The report arrives when it is done." }) : json({ error: "No such mission, or it is already running." }, 409);
  }
  return json({ error: "action must be enable, disable or run." }, 400);
}
