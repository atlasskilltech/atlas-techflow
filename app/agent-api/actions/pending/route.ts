/**
 * GET /agent-api/actions/pending — list_pending_actions (IntelligenceOS Approvals, §2d).
 * What TARA prepared by herself and is still waiting, that the named person may decide.
 */
import type { NextRequest } from "next/server";
import { pendingResponse } from "@/lib/intos/approvals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return pendingResponse(req);
}
