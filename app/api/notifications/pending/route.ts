/**
 * GET /api/notifications/pending — the signed-in person's own pending tickets:
 * log entries assigned to them that aren't done (every team type they can
 * open) and portal tickets assigned to them that aren't resolved. Overdue and
 * urgent first. Rule: lib/notifications/pending.ts.
 */
import { currentUser } from "@/lib/auth/guard";
import { isAdmin } from "@/lib/auth/roles";
import { allConfigs, resolveConfig } from "@/lib/db/team-types";
import { listLogRecords, memberByEmail } from "@/lib/db/workspace";
import { visiblePortalTickets } from "@/lib/agent/portal-tickets";
import { foldName } from "@/lib/tickets/visibility";
import { portalLabel } from "@/lib/sync/display";
import { pendingFromLogs, sortPending, type PendingItem } from "@/lib/notifications/pending";
import type { LogRecord } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CLOSED = new Set(["resolved", "closed", "invalid", "cancelled", "rejected", "merged"]);
const MAX = 100;

export async function GET() {
  const me = await currentUser();
  if (!me) return Response.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const configs = isAdmin(me.role) ? await allConfigs() : me.workspace ? [await resolveConfig(me.workspace)].filter((c) => c !== null) : [];
    const names = new Set<string>([me.name].filter(Boolean).map((n) => n.toLowerCase()));
    const items: PendingItem[] = [];

    for (const cfg of configs) {
      const logs = cfg.logs.filter((l) => l.statusFlow);
      if (!logs.length) continue;
      const member = await memberByEmail(cfg.id, me.email).catch(() => null);
      const mine = new Set(names);
      if (member?.name) mine.add(member.name.toLowerCase());
      const records: Record<string, LogRecord[]> = {};
      for (const log of logs) records[log.key] = await listLogRecords(cfg.id, log.key).catch(() => []);
      items.push(...pendingFromLogs(cfg, records, mine));
      if (member?.name) names.add(member.name.toLowerCase());
    }

    // portal tickets assigned to this person (not just replied on), still open
    const folded = new Set([...names].map(foldName));
    const email = me.email.toLowerCase();
    const now = Date.now();
    for (const t of (await visiblePortalTickets().catch(() => null)) ?? []) {
      if (CLOSED.has(t.status)) continue;
      const assigned = (t.assigneeEmail ?? "").toLowerCase() === email || (!!t.assigneeName && folded.has(foldName(t.assigneeName)));
      if (!assigned) continue;
      items.push({
        key: `portal:${t.id}`,
        source: "portal",
        where: portalLabel(t.source),
        ref: t.ref || null,
        title: t.title || "(no title)",
        status: t.status,
        priority: t.priority,
        createdAt: t.createdAt,
        dueAt: t.dueAt,
        overdue: !!t.dueAt && new Date(t.dueAt).getTime() < now,
        href: null,
        url: t.url,
      });
    }

    const sorted = sortPending(items);
    return Response.json({ total: sorted.length, overdue: sorted.filter((i) => i.overdue).length, items: sorted.slice(0, MAX) });
  } catch (err) {
    console.error("[notifications:pending]", err);
    return Response.json({ error: "Could not load your pending tickets." }, { status: 500 });
  }
}
