import { refreshRosterTitles } from "@/lib/hr/sync-titles";
import type { NextRequest } from "next/server";
import { canOpenWorkspace, currentUser } from "@/lib/auth/guard";
import { can } from "@/lib/auth/permissions";
import { resolveConfig } from "@/lib/db/team-types";
import {
  clearWorkspace,
  deleteMember,
  deleteRecord,
  getMember,
  getRecord,
  initWorkspace,
  insertMember,
  insertRecords,
  listRoster,
  loadWorkspace,
  memberByEmail,
  patchConfig,
  renameInRecords,
  renamePlatformOwner,
  reorderMembers,
  upsertReview,
  writeMember,
  writeRecord,
} from "@/lib/db/workspace";
import { ownerFieldOf, ownerFields, type WorkspaceOp } from "@/lib/repo/ops";
import { hasValue } from "@/lib/log/multi";
import { employeeAssignees } from "@/lib/log/owners";
import { TICKET_LOG_KEY, notifyTicketRaised, sendTicketMails } from "@/lib/email/ticket-send";
import type { LogRecord, Member } from "@/lib/types";
import { claimForRecord, deleteForRecord, type ClaimedFile } from "@/lib/attachments/store";
import { stageFor } from "@/lib/attachments/rules";
import { pushInBackground, shouldPush } from "@/lib/procurement/sync";
import { deleteForRecord as deleteCommentsForRecord } from "@/lib/procurement/comments";
import { checkAccounts, isPortalBorn, pushInBackground as pushToPortals, shouldPushPortal, PORTAL_WORKSPACE } from "@/lib/portalsync/sync";
import { linksOf, WORK_ITEMS as PORTAL_LOG } from "@/lib/portalsync/map";

// mysql2 needs the Node.js runtime, and this data must never be cached.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status });
const forbidden = (msg = "You don't have permission to do that.") => json({ error: msg }, 403);
const otherWorkspace = () => forbidden("You can only open your own team's data.");

/** GET /api/workspace/[id] — the stored WorkspaceState (null if none). Signed-in users only. */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!(await resolveConfig(id))) return json({ error: "Unknown team type" }, 404);
  const me = await currentUser();
  if (!me) return json({ error: "Unauthorized" }, 401);
  if (!canOpenWorkspace(me, id)) return otherWorkspace();
  try {
    await refreshRosterTitles(); // real HRMS designations on the roster
    const state = await loadWorkspace(id);
    if (state && me.role === "Member") {
      // Performance reviews are private: an employee only gets their own.
      const mine = await memberByEmail(id, me.email);
      state.reviews = mine ? state.reviews.filter((r) => r.memberId === mine.id) : [];
    }
    return json(state);
  } catch (err) {
    console.error(`[workspace:GET:${id}]`, err);
    return json({ error: "Failed to load workspace" }, 500);
  }
}

/**
 * POST /api/workspace/[id] — apply ONE change (see WorkspaceOp). Each change
 * touches only its own row, so people working at the same time never
 * overwrite each other. Permissions are enforced here, not just in the UI:
 *   Admin/Manager — everything except clearing the workspace (Admin only)
 *   Member        — add entries credited to themselves, edit their own entries
 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const config = await resolveConfig(id);
  if (!config) return json({ error: "Unknown team type" }, 404);
  const me = await currentUser();
  if (!me) return json({ error: "Unauthorized" }, 401);
  if (!canOpenWorkspace(me, id)) return otherWorkspace();

  let op: WorkspaceOp;
  try {
    op = (await req.json()) as WorkspaceOp;
  } catch {
    return json({ error: "Invalid request" }, 400);
  }
  const manager = can(me.role, "editLogs");

  try {
    switch (op.op) {
      case "init":
        await initWorkspace(id, op.state);
        break;

      case "record.add":
      case "record.import": {
        const field = ownerFieldOf(config, op.logKey);
        if (!field) return json({ error: "Unknown log" }, 400);
        const recs: LogRecord[] = op.op === "record.add" ? [op.record] : op.records;
        if (op.op === "record.import" && !manager) return forbidden();
        if (!manager) {
          const mine = await memberByEmail(id, me.email);
          if (!mine) return forbidden("You're not on the roster yet. Ask an admin to add you.");
          // employees log their own work: they are always on it and may add teammates from the roster
          const roster = (await listRoster(id)).map((m) => m.name);
          const multiple = !!config.logs.find((l) => l.key === op.logKey)?.fields.find((f) => f.key === field)?.multiple;
          for (const r of recs) r[field] = employeeAssignees(r[field], mine.name, roster, multiple);
        }
        // "sync" rows only come from the portal sync; employees always log "manual" work.
        for (const r of recs) {
          if (!manager || !r.source || r.source === "sync") r.source = "manual";
        }
        // Procurement work items: stamp the change time (newest change wins in the two-way sync).
        const stamp = new Date().toISOString();
        for (const r of recs) if (shouldPush(op.logKey, r)) r.syncChangedAt = stamp;
        // Work Items for a connected portal are raised there too, in the creator's name:
        // their account must exist on that portal, or nothing is saved.
        const toPortal = id === PORTAL_WORKSPACE && op.logKey === PORTAL_LOG;
        if (toPortal) {
          for (const r of recs) {
            if (!r.createdByEmail) {
              r.createdBy = me.name;
              r.createdByEmail = me.email.toLowerCase();
            }
          }
          if (op.op === "record.add") {
            const missing = await checkAccounts(op.record.platform, me.email);
            if (missing.length) return json({ error: missing.map((m) => m.message).join(" "), missing }, 400);
          }
          for (const r of recs) if (await shouldPushPortal(id, op.logKey, r)) r.syncChangedAt = stamp;
        }
        await insertRecords(id, op.logKey, recs);
        if (op.op === "record.add") {
          for (const r of recs) if (shouldPush(op.logKey, r)) pushInBackground(id, String(r.id));
        }
        if (toPortal) {
          for (const r of recs) if (await shouldPushPortal(id, op.logKey, r)) pushToPortals(id, String(r.id), { name: me.name, email: me.email });
        }
        // files uploaded with the form (a reference screenshot, a document) join the new entry
        const files: ClaimedFile[] =
          op.op === "record.add" && op.attachmentIds?.length
            ? await claimForRecord({ workspace: id, recordId: String(recs[0].id), ids: op.attachmentIds, userId: me.id, stage: "raised" })
            : [];
        if (op.op === "record.add" && op.logKey === TICKET_LOG_KEY) {
          const roster = await listRoster(id);
          // in the background: a slow mail server must not hold up the save
          for (const r of recs) {
            void sendTicketMails({ workspace: id, event: "raised", record: r, actor: me.name, actorEmail: me.email, roster, files });
            void notifyTicketRaised({ workspace: id, record: r, actor: me.name, actorEmail: me.email, roster });
          }
        }
        break;
      }

      case "record.update": {
        const found = await getRecord(id, op.id);
        if (!found) return json({ error: "Entry not found" }, 404);
        const field = ownerFieldOf(config, found.logKey);
        const next = { ...found.record, ...op.patch, id: found.record.id } as LogRecord;
        // The source can't be faked: synced rows stay synced, employees can't change it,
        // and nobody can turn a manual row into a "sync" one.
        if (!manager || found.record.source === "sync" || next.source === "sync") {
          next.source = found.record.source;
        }
        if (!manager) {
          const mine = await memberByEmail(id, me.email);
          // an entry shared by several people is editable by each of them; they may change
          // who it is assigned to (teammates from the roster) but always stay on it
          if (!mine || !field || !hasValue(found.record[field], mine.name)) {
            return forbidden("You can only edit your own entries.");
          }
          const roster = (await listRoster(id)).map((m) => m.name);
          const multiple = !!config.logs.find((l) => l.key === found.logKey)?.fields.find((f) => f.key === field)?.multiple;
          next[field] = field in op.patch ? employeeAssignees(next[field], mine.name, roster, multiple) : found.record[field];
        }
        const toProcurement = shouldPush(found.logKey, next);
        const toPortal = await shouldPushPortal(id, found.logKey, next);
        if (toProcurement || toPortal) next.syncChangedAt = new Date().toISOString();
        // a portal-born ticket edited here: keep its link; the feed must not undo this change
        if (toPortal && isPortalBorn(found.record)) {
          const own = linksOf(next);
          next.portalLinks = JSON.stringify(Object.fromEntries(Object.entries(own).map(([k, v]) => [k, { ...v, sync: "pending" }])));
        }
        await writeRecord(id, next);
        // a Procurement work item: send the change to its Support Ticket (in the background)
        if (toProcurement) pushInBackground(id, String(found.record.id));
        // a portal ticket: send the change to the portal straight away
        if (toPortal) pushToPortals(id, String(found.record.id), { name: me.name, email: me.email });
        const flow = config.logs.find((l) => l.key === found.logKey)?.statusFlow;
        const before = flow ? String(found.record[flow.field] ?? "") : "";
        const after = flow ? String(next[flow.field] ?? "") : "";
        // files added in this save (e.g. a screenshot of the fix when it is done)
        const files = op.attachmentIds?.length
          ? await claimForRecord({ workspace: id, recordId: String(found.record.id), ids: op.attachmentIds, userId: me.id, stage: stageFor(false, after, before) })
          : [];
        // e-mails go from where the ticket was created: a portal-born one mails from its portal
        if (found.logKey === TICKET_LOG_KEY && flow && !isPortalBorn(found.record)) {
          const statusChanged = !!after && after !== before;
          if (statusChanged || files.length) {
            void listRoster(id).then((roster) =>
              sendTicketMails({
                workspace: id,
                event: statusChanged ? "status" : "files",
                record: next,
                previousStatus: before || null,
                actor: me.name,
                actorEmail: me.email,
                roster,
                files,
              }),
            );
          }
        }
        break;
      }

      case "record.delete": {
        if (!can(me.role, "deleteLogs")) return forbidden();
        const target = await getRecord(id, op.id);
        if (target?.record.source === "sync") {
          return json({ error: "This entry is synced from a portal ticket — it updates itself and can't be deleted here." }, 409);
        }
        const linked = target ? Object.entries(linksOf(target.record)).find(([, l]) => l?.id) : undefined;
        if (linked) {
          return json({ error: `This entry is linked to a ${linked[0].toUpperCase()} ticket (${linked[1]?.ref || linked[1]?.id}) — close it instead of deleting it.` }, 409);
        }
        await deleteRecord(id, op.id);
        await deleteForRecord(id, op.id).catch((err) => console.error(`[attachments:delete-with-record:${id}]`, err));
        await deleteCommentsForRecord(id, op.id).catch((err) => console.error(`[comments:delete-with-record:${id}]`, err));
        break;
      }

      case "member.add": {
        if (!can(me.role, "editRoster")) return forbidden();
        const m = cleanMember(op.member);
        if (!m.name) return json({ error: "Name is required." }, 400);
        const clash = await rosterClash(id, m);
        if (clash) return json({ error: clash }, 409);
        await insertMember(id, m);
        break;
      }

      case "member.update": {
        if (!can(me.role, "editRoster")) return forbidden();
        const prev = await getMember(id, op.id);
        if (!prev) return json({ error: "Member not found" }, 404);
        const m = cleanMember({ ...prev, ...op.patch, id: prev.id });
        if (!m.name) return json({ error: "Name is required." }, 400);
        const clash = await rosterClash(id, m);
        if (clash) return json({ error: clash }, 409);
        await writeMember(id, m);
        // Keep existing entries credited to them after a rename.
        await renameInRecords(id, ownerFields(config), prev.name, m.name);
        if (prev.name !== m.name) await renamePlatformOwner(id, prev.name, m.name);
        break;
      }

      case "member.delete":
        if (!can(me.role, "editRoster")) return forbidden();
        await deleteMember(id, op.id);
        break;

      case "member.reorder": {
        if (!can(me.role, "editRoster")) return forbidden();
        if (!Array.isArray(op.ids)) return json({ error: "Invalid order." }, 400);
        const known = new Set((await listRoster(id)).map((m) => m.id));
        await reorderMembers(id, op.ids.map(String).filter((x) => known.has(x)));
        break;
      }

      case "config.patch":
        if (!can(me.role, "editTargets")) return forbidden();
        await patchConfig(id, op.patch);
        break;

      case "review.save":
        if (!manager) return forbidden();
        await upsertReview(id, op.review);
        break;

      default:
        return json({ error: "Unknown operation" }, 400);
    }
    return json({ ok: true });
  } catch (err) {
    console.error(`[workspace:POST:${id}:${(op as { op?: string }).op}]`, err);
    return json({ error: "Failed to save" }, 500);
  }
}

/** DELETE /api/workspace/[id] — wipe the workspace ("Clear all data"). Admin only. */
export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!(await resolveConfig(id))) return json({ error: "Unknown team type" }, 404);
  const me = await currentUser();
  if (!me) return json({ error: "Unauthorized" }, 401);
  if (!canOpenWorkspace(me, id)) return otherWorkspace();
  if (!can(me.role, "resetDemo")) return forbidden();
  try {
    await clearWorkspace(id);
    return json({ ok: true });
  } catch (err) {
    console.error(`[workspace:DELETE:${id}]`, err);
    return json({ error: "Failed to clear workspace" }, 500);
  }
}

function cleanMember(m: Member): Member {
  return {
    id: String(m.id),
    name: (m.name ?? "").trim(),
    title: (m.title ?? "").trim(),
    roleGroup: m.roleGroup ?? "",
    shiftArea: m.shiftArea?.trim() || undefined,
    notes: m.notes?.trim() || undefined,
    email: m.email?.trim().toLowerCase() || null,
    sortOrder: Number.isFinite(Number(m.sortOrder)) && m.sortOrder != null ? Number(m.sortOrder) : undefined,
    teamLabel: m.teamLabel?.trim().slice(0, 255) || undefined,
  };
}

/** Names and linked emails must be unique within a roster (entries are credited by name). */
async function rosterClash(workspaceId: string, m: Member): Promise<string | null> {
  const roster = await listRoster(workspaceId);
  for (const o of roster) {
    if (o.id === m.id) continue;
    if (o.name.trim().toLowerCase() === m.name.toLowerCase()) return `${m.name} is already on the roster.`;
    if (m.email && (o.email ?? "").toLowerCase() === m.email) return `${m.email} is already linked to ${o.name}.`;
  }
  return null;
}
