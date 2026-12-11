import type { NextRequest } from "next/server";
import { canOpenWorkspace, currentUser } from "@/lib/auth/guard";
import { allSources, isRunning, runSync, syncEnabled, syncIntervalMin, syncSince } from "@/lib/sync/engine";
import { SYNC_WORKSPACE } from "@/lib/sync/map";
import { addAlias, deleteAlias, listAliases, listTeam, loadStates, resetStates } from "@/lib/sync/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status });

/** GET /api/sync — portal sync status. Admins, and Managers of Software Development. */
export async function GET() {
  const me = await currentUser();
  if (!me) return json({ error: "Unauthorized" }, 401);
  if (me.role === "Member" || !canOpenWorkspace(me, SYNC_WORKSPACE)) return json({ error: "Forbidden" }, 403);
  try {
    const states = await loadStates();
    return json({
      enabled: syncEnabled(),
      intervalMin: syncIntervalMin(),
      since: syncSince().toISOString(),
      running: isRunning(),
      sources: allSources().map((s) => {
        const st = states.get(s.id);
        return {
          id: s.id,
          label: s.label,
          configured: s.configured(),
          lastRunAt: st?.lastRunAt ?? null,
          lastOkAt: st?.lastOkAt ?? null,
          lastError: st?.lastError ?? null,
          lastCount: st?.lastCount ?? 0,
          cursor: st?.cursor ?? null,
        };
      }),
      team: await listTeam(),
      aliases: await listAliases(),
    });
  } catch (err) {
    console.error("[sync:GET]", err);
    return json({ error: "Failed to load sync status" }, 500);
  }
}

/**
 * POST /api/sync
 *   { action: "run" }                              — Admin: sync now
 *   { action: "resync" }                           — Admin: re-read everything from the start date
 *   { action: "alias.add", source, alias, email }  — Admin/Manager: map a portal name / GitHub login to a member
 *   { action: "alias.delete", id }                 — Admin/Manager
 */
export async function POST(req: NextRequest) {
  const me = await currentUser();
  if (!me) return json({ error: "Unauthorized" }, 401);
  if (me.role === "Member" || !canOpenWorkspace(me, SYNC_WORKSPACE)) return json({ error: "Forbidden" }, 403);
  let body: { action?: string; source?: string; alias?: string; email?: string; id?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid request" }, 400);
  }
  try {
    switch (body.action) {
      case "run":
      case "resync": {
        if (me.role !== "Admin") return json({ error: "Only admins can run the sync." }, 403);
        if (isRunning()) return json({ started: false, reason: "A sync is already running." });
        if (body.action === "resync") await resetStates();
        // Runs in the background (a first sync can take minutes); the page polls GET for progress.
        void runSync({ force: true });
        return json({ started: true });
      }
      case "alias.add": {
        const alias = String(body.alias ?? "").trim();
        const email = String(body.email ?? "").trim().toLowerCase();
        if (!alias || !email) return json({ error: "Name / login and team member are required." }, 400);
        if (!(await listTeam()).some((t) => t.email === email)) {
          return json({ error: "Pick a Software Development team member." }, 400);
        }
        const source = String(body.source ?? "*").trim() || "*";
        if (source !== "*" && !allSources().some((s) => s.id === source)) return json({ error: "Unknown portal." }, 400);
        await addAlias(source, alias, email);
        return json({ ok: true });
      }
      case "alias.delete":
        if (!body.id) return json({ error: "Missing id" }, 400);
        await deleteAlias(String(body.id));
        return json({ ok: true });
      default:
        return json({ error: "Unknown action" }, 400);
    }
  } catch (err) {
    console.error("[sync:POST]", err);
    return json({ error: "Sync request failed" }, 500);
  }
}
