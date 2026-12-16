/**
 * POST /api/agent — one turn with Vincenzo Cassano (lib/agent/agent.ts).
 * Body: { messages: [{role:"user"|"assistant", content}], workspace }.
 * Answers { reply, proposals }. Any signed-in user; everything is scoped to them.
 */
import type { NextRequest } from "next/server";
import { currentUser } from "@/lib/auth/guard";
import { runAgent } from "@/lib/agent/agent";
import { AiError } from "@/lib/agent/openai";
import { GET as ticketsGET } from "@/app/api/tickets/route";
import type { PortalTicket } from "@/lib/tickets/visibility";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status });

/** The Portal Tickets page's own answer (same visibility rule), narrowed for the agent. */
async function portalTickets(args: Record<string, unknown>): Promise<unknown> {
  const res = await ticketsGET();
  const data = (await res.json()) as { tickets?: PortalTicket[]; scope?: string; error?: string };
  if (!res.ok) return { error: data.error ?? "Portal tickets can't be read right now." };
  const text = String(args.text ?? "").toLowerCase().trim();
  const status = String(args.status ?? "").toLowerCase().trim();
  const list = (data.tickets ?? []).filter(
    (t) =>
      (!status || t.status === status) &&
      (!text || [t.ref, t.title, t.requester, t.category, t.assigneeName, t.source].some((v) => String(v ?? "").toLowerCase().includes(text))),
  );
  const limit = Math.min(40, Number(args.limit) || 20);
  return {
    scope: data.scope,
    total: list.length,
    rows: list.slice(0, limit).map((t) => ({
      ref: t.ref,
      portal: t.source,
      title: t.title,
      status: t.status,
      priority: t.priority,
      requester: t.requester,
      assignee: t.assigneeName,
      created: t.createdAt?.slice(0, 10),
      resolved: t.resolvedAt?.slice(0, 10),
    })),
  };
}

export async function POST(req: NextRequest) {
  const me = await currentUser();
  if (!me) return json({ error: "Unauthorized" }, 401);
  const body = (await req.json().catch(() => ({}))) as { messages?: unknown; workspace?: unknown };
  const history = (Array.isArray(body.messages) ? body.messages : [])
    .filter((m): m is { role: "user" | "assistant"; content: string } =>
      !!m && typeof m === "object" && ((m as { role?: string }).role === "user" || (m as { role?: string }).role === "assistant") &&
      typeof (m as { content?: unknown }).content === "string",
    )
    .map((m) => ({ role: m.role, content: m.content }));
  if (!history.length || history[history.length - 1].role !== "user") return json({ error: "Type a message." }, 400);
  try {
    const out = await runAgent({ me, current: typeof body.workspace === "string" ? body.workspace : null, history, portalTickets });
    return json(out);
  } catch (err) {
    if (err instanceof AiError) return json({ error: err.message }, err.status);
    console.error("[agent:POST]", err);
    return json({ error: "Vincenzo couldn't answer just now. Try again." }, 500);
  }
}
