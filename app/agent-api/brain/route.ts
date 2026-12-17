/** GET /agent-api/brain — tara_brain, as the named person (their team types and portal tickets only). */
import type { NextRequest } from "next/server";
import { guard, json } from "@/lib/intos/api";
import { runAs } from "@/lib/intos/acting";
import { buildBrain } from "@/lib/intos/brain";
import { visiblePortalTickets } from "@/lib/agent/portal-tickets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const g = await guard(req, { scope: "read", needUser: true });
  if ("response" in g) return g.response;
  const me = g.user!;
  return runAs(me.id, async () => {
    try {
      return json(await buildBrain(me, visiblePortalTickets));
    } catch (err) {
      console.error("[agent-api:brain]", err);
      return json({ error: "TARA's brain can't be read right now." }, 500);
    }
  });
}
