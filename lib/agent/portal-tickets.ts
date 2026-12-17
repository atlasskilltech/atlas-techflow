/**
 * TARA's portal_tickets tool: the Portal Tickets page's own answer (the same
 * visibility rule, lib/tickets/visibility.ts), narrowed for the agent. SERVER-ONLY.
 * Runs as whoever currentUser() is — the signed-in person, or the person an
 * IntelligenceOS call names (lib/intos/acting.ts).
 */
import { GET as ticketsGET } from "@/app/api/tickets/route";
import type { PortalTicket } from "@/lib/tickets/visibility";

/** Portal statuses that mean the ticket is finished. */
const CLOSED = new Set(["resolved", "closed", "invalid", "cancelled", "rejected"]);

/** Every portal ticket the current person may see, or null when they can't be read. */
export async function visiblePortalTickets(): Promise<PortalTicket[] | null> {
  const res = await ticketsGET();
  if (!res.ok) return null;
  const data = (await res.json()) as { tickets?: PortalTicket[] };
  return data.tickets ?? [];
}

/** The Portal Tickets page's own answer (same visibility rule), narrowed for the agent. */
export async function portalTickets(args: Record<string, unknown>): Promise<unknown> {
  const res = await ticketsGET();
  const data = (await res.json()) as { tickets?: PortalTicket[]; scope?: string; error?: string };
  if (!res.ok) return { error: data.error ?? "Portal tickets can't be read right now." };
  const text = String(args.text ?? "").toLowerCase().trim();
  let status = String(args.status ?? "").toLowerCase().trim().replace(/\s+/g, "_");
  const openOnly = args.open === true || ["pending", "not_done", "active", "outstanding"].includes(status);
  if (openOnly && status !== "open") status = "";
  const list = (data.tickets ?? []).filter(
    (t) =>
      (!status || t.status === status) &&
      (!openOnly || !CLOSED.has(t.status)) &&
      (!text || [t.ref, t.title, t.requester, t.category, t.assigneeName, t.source].some((v) => String(v ?? "").toLowerCase().includes(text))),
  );
  const limit = Math.min(40, Number(args.limit) || 20);
  return {
    scope: data.scope,
    total: list.length,
    rows: list.slice(0, limit).map((t) => ({
      ref: t.ref,
      portal: t.source,
      url: t.url,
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

