/** GET /agent-api/health — IntelligenceOS Agent API liveness. No key, no data. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({ ok: true, spec: "atlas-agent-api/1", project: "ATLAS TechTrack", agent: "TARA" });
}
