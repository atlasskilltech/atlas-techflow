/**
 * GET /agent-api/manifest — what this IntelligenceOS key may do (atlas-agent-api/1).
 * Without X-IntelligenceOS-User (the admin connecting): everything the key allows.
 * With it: only what that person may do (an unknown person is a plain 403).
 */
import type { NextRequest } from "next/server";
import { appUrl, guard, json, manifestFor } from "@/lib/intos/api";
import { getAgentOwner } from "@/lib/agent/owner-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const g = await guard(req, { needUser: false });
  if ("response" in g) return g.response;
  return json(manifestFor(g.key, appUrl(req), await getAgentOwner()));
}
