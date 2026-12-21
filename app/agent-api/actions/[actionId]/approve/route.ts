/**
 * POST /agent-api/actions/{actionId}/approve — approve_action (IntelligenceOS Approvals, §2d). Body { note? }.
 * AS the named person, through TechTrack's own confirm path (lib/agent/proposals.ts decideProposal).
 */
import type { NextRequest } from "next/server";
import { decideResponse } from "@/lib/intos/approvals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest, { params }: { params: Promise<{ actionId: string }> }) {
  const { actionId } = await params;
  return decideResponse(req, actionId, "approve");
}
