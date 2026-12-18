/**
 * TARA's autonomy (Agent Autonomy Standard v1): which action kinds a mission saves by itself.
 *   GET — { autoRunKinds, maxProposalsPerRun, kinds: [{ id, label, highRisk }] }
 *   PUT — { autoRunKinds, maxProposalsPerRun }
 * Owner, backup or Super Admin. Every change is written to TARA's activity log.
 */
import type { NextRequest } from "next/server";
import { ownerOrSuperAdmin, json } from "@/lib/agent/owner-access";
import { getAutonomy, saveAutonomy } from "@/lib/agent/autonomy-store";
import { ACTION_KINDS, ALWAYS_CONFIRM_KINDS, HIGH_RISK_KINDS, KIND_LABELS } from "@/lib/agent/autonomy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const kinds = () => ACTION_KINDS.map((id) => ({ id, label: KIND_LABELS[id], highRisk: HIGH_RISK_KINDS.includes(id), alwaysConfirm: ALWAYS_CONFIRM_KINDS.includes(id) }));

export async function GET() {
  const g = await ownerOrSuperAdmin();
  if ("response" in g) return g.response;
  return json({ ...(await getAutonomy()), kinds: kinds(), as: g.as });
}

export async function PUT(req: NextRequest) {
  const g = await ownerOrSuperAdmin();
  if ("response" in g) return g.response;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const out = await saveAutonomy(body, g.me);
  return json({ ...out.setting, changes: out.changes, kinds: kinds() });
}
