/**
 * POST /api/inbound/procurement — RETIRED (Dec 2026). Procurement now syncs exactly like the other
 * portals: its webhooks arrive at /api/inbound/portal/procurement, set up from Portal Activity →
 * Connections → Procurement. This old address answers 410 so a stale caller learns it has moved.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  return Response.json(
    { ok: false, error: "Retired: Procurement syncs through Portal Activity → Connections now (/api/inbound/portal/procurement)" },
    { status: 410 },
  );
}
