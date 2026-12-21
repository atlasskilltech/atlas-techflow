/**
 * TARA's owner, stored in agent_settings_techtrack (key "agent_owner"). SERVER-ONLY.
 * Rules live in ./owner.ts. Only a Super Admin changes it (app/api/agent/owner);
 * every change is written to TARA's activity log.
 */
import type { RowDataPacket } from "mysql2";
import { ensureSchema, getPool } from "@/lib/db/mysql";
import { findById } from "@/lib/db/users";
import { notify } from "@/lib/notifications/store";
import { sendMail } from "@/lib/email/sendgrid";
import { renderWaitingEmail } from "@/lib/email/agent";
import { AGENT_FROM_NAME } from "@/lib/email/shell";
import { record } from "@/lib/intos/activity";
import type { User } from "@/lib/auth/types";
import { candidateError, NO_OWNER, parseSetting, personOf, waitingRecipients, agentEmailRecipients, type AgentOwnerSetting } from "./owner";

const KEY = "agent_owner";
const CACHE_MS = 30_000;
let cache: { at: number; value: AgentOwnerSetting } | null = null;

/** The current owner / backup (cached briefly). A read failure counts as no owner. */
export async function getAgentOwner(): Promise<AgentOwnerSetting> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  try {
    await ensureSchema();
    const [rows] = await getPool().query<RowDataPacket[]>("SELECT value FROM agent_settings_techtrack WHERE setting_key = ? LIMIT 1", [KEY]);
    const value = rows.length ? parseSetting(rows[0].value) : NO_OWNER;
    cache = { at: Date.now(), value };
    return value;
  } catch (err) {
    console.error("[agent:owner] read", err instanceof Error ? err.message : err);
    return NO_OWNER;
  }
}

/**
 * Set (or clear, with ownerId empty) TARA's owner and backup. Both must be active,
 * institutional TechTrack users; a refused save names the problem.
 */
export async function saveAgentOwner(
  input: { ownerId?: string | null; backupId?: string | null },
  me: Pick<User, "id" | "email" | "role">,
): Promise<{ ok: true; setting: AgentOwnerSetting } | { ok: false; error: string }> {
  const ownerId = String(input.ownerId ?? "").trim();
  const backupId = String(input.backupId ?? "").trim();
  let setting: AgentOwnerSetting = NO_OWNER;
  if (ownerId) {
    const owner = await findById(ownerId);
    const oe = candidateError(owner, "owner");
    if (oe) return { ok: false, error: oe };
    let backup = null;
    if (backupId) {
      if (backupId === ownerId) return { ok: false, error: "The backup must be a different person from the owner." };
      const b = await findById(backupId);
      const be = candidateError(b, "backup");
      if (be) return { ok: false, error: be };
      backup = personOf(b!);
    }
    setting = { owner: personOf(owner!), backup };
  } else if (backupId) {
    return { ok: false, error: "Choose an owner before a backup." };
  }
  await ensureSchema();
  await getPool().query(
    `INSERT INTO agent_settings_techtrack (setting_key, value, updated_by, updated_at) VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE value = VALUES(value), updated_by = VALUES(updated_by), updated_at = VALUES(updated_at)`,
    [KEY, JSON.stringify(setting), me.email, new Date()],
  );
  cache = { at: Date.now(), value: setting };
  record({
    kind: "settings",
    state: "done",
    title: setting.owner ? (setting.backup ? "Set TARA's owner and backup" : "Set TARA's owner") : "Cleared TARA's owner",
    role: me.role,
    userId: me.id,
  });
  return { ok: true, setting };
}

/** Items already announced in this process (the DB check below covers restarts). */
const announced = new Set<string>();

/**
 * Tell the owner (and backup) an agent-originated item is waiting — once per item,
 * detached and best-effort: it never throws and never delays the run.
 * In-app bells: owner + backup, else the fallback addresses (as before).
 * E-mail: owner + backup, else the Tech mailbox only — never the Super Admins (agentEmailRecipients).
 */
export function notifyOwnerWaiting(item: { id: string; title: string; workspace?: string; logKey?: string }, fallback: string[] = []): void {
  const id = String(item.id ?? "");
  if (!id || announced.has(id)) return;
  announced.add(id);
  void (async () => {
    try {
      const setting = await getAgentOwner();
      const to = waitingRecipients(setting, fallback);
      const mailTo = agentEmailRecipients(setting);
      if (!to.length && !mailTo.length) return;
      await ensureSchema();
      const [seen] = await getPool().query<RowDataPacket[]>(
        "SELECT 1 FROM notifications_techtrack WHERE kind = 'agent_waiting' AND record_id = ? LIMIT 1",
        [id.slice(0, 128)],
      );
      if (seen.length) return;
      const title = `TARA is waiting for your approval`;
      const body = String(item.title ?? "").slice(0, 900);
      await notify(to, { kind: "agent_waiting", workspace: item.workspace ?? "", logKey: item.logKey ?? "agent", recordId: id, title, body, actor: "TARA" });
      const mail = renderWaitingEmail({ item: body, path: item.workspace ? `/${encodeURIComponent(item.workspace)}/agent?open=waiting` : "/" });
      for (const email of mailTo) {
        await sendMail({ to: email, subject: mail.subject, text: mail.text, html: mail.html, fromName: AGENT_FROM_NAME }).catch(() => undefined);
      }
    } catch (err) {
      console.error("[agent:owner] notify", err instanceof Error ? err.message : err);
    }
  })();
}

/** For tests: forget the cache. */
export function resetOwnerCache(): void {
  cache = null;
  announced.clear();
}
