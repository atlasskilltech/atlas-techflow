/**
 * TARA's owner (ATLAS Agent Owner Standard v1). Client-safe and pure — the
 * store is lib/agent/owner-store.ts.
 *
 * One named owner (and an optional backup) approves the work TARA does BY
 * HERSELF — "agent-originated" items (missions, routines, watchers, sweeps,
 * auto-drafts, system-prepared cards). What a person asks for in their own chat
 * is "person-originated" and keeps today's rule: that person confirms it.
 * TARA has no agent-originated items yet; this is the rule later phases use.
 * No owner set ⇒ everything behaves exactly as before.
 */
import { isActiveUser } from "@/lib/auth/active";
import { isSuperAdmin } from "@/lib/auth/roles";
import { SUPPORT_EMAIL } from "@/lib/email/shell";
import type { User } from "@/lib/auth/types";

/** Who the owner / backup is, as stored. */
export interface AgentPerson {
  userId: string;
  email: string;
  name: string;
}

export interface AgentOwnerSetting {
  owner: AgentPerson | null;
  backup: AgentPerson | null;
}

export const NO_OWNER: AgentOwnerSetting = { owner: null, backup: null };

export type ItemOrigin = "agent" | "person";
export type ApproverRole = "owner" | "backup" | "super_admin" | "requester";

/** What IntelligenceOS sees: name and email only, never ids. */
export function publicPerson(p: AgentPerson | null | undefined): { name: string; email: string } | null {
  return p ? { name: p.name || p.email, email: p.email } : null;
}

export function personOf(u: Pick<User, "id" | "email" | "name">): AgentPerson {
  return { userId: u.id, email: u.email.trim().toLowerCase(), name: u.name || u.email };
}

/** The institution's Google Workspace domain (GOOGLE_ALLOWED_DOMAIN), or "" when not set. */
export function institutionalDomain(env: Record<string, string | undefined> = process.env): string {
  return String(env.GOOGLE_ALLOWED_DOMAIN ?? "").trim().toLowerCase().replace(/^@/, "");
}

/**
 * Why this user can't be TARA's owner / backup, or null when they can.
 * They must exist, be active and be an institutional user (inside the allowed domain).
 */
export function candidateError(
  u: Pick<User, "email" | "name" | "active"> | null,
  label: "owner" | "backup",
  env: Record<string, string | undefined> = process.env,
): string | null {
  const Label = label === "owner" ? "The owner" : "The backup";
  if (!u) return `${Label} must be a TechTrack user. That person has no account.`;
  const who = u.name || u.email;
  if (!isActiveUser(u)) return `${Label} must be active: ${who}'s account is deactivated.`;
  const domain = institutionalDomain(env);
  const email = String(u.email ?? "").trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) return `${Label} needs a valid email address.`;
  if (domain && !email.endsWith(`@${domain}`)) return `${Label} must be an institutional user (@${domain}); ${email} is outside it.`;
  return null;
}

/**
 * Who may approve or reject an item, and as what. Pure.
 *   person-originated — only the person who asked (today's rule; the owner can see, not decide)
 *   agent-originated  — owner set: the owner, the backup or a Super Admin, nobody else (not even
 *                       the routine's creator); no owner: as before — the creator or a Super Admin.
 */
export function canDecide(
  item: { origin: ItemOrigin; requesterId?: string | null },
  me: Pick<User, "id" | "role">,
  setting: AgentOwnerSetting = NO_OWNER,
): { ok: true; as: ApproverRole } | { ok: false; error: string } {
  if (item.origin === "person") {
    if (item.requesterId && item.requesterId === me.id) return { ok: true, as: "requester" };
    return { ok: false, error: "Only the person who asked can confirm this." };
  }
  const { owner, backup } = setting;
  if (owner) {
    if (owner.userId === me.id) return { ok: true, as: "owner" };
    if (backup && backup.userId === me.id) return { ok: true, as: "backup" };
    if (isSuperAdmin(me.role)) return { ok: true, as: "super_admin" };
    const names = [owner, backup].filter(Boolean).map((p) => `${p!.name || p!.email} (${p!.email})`);
    return { ok: false, error: `Only TARA's owner can decide this: ${names.join(" or ")}, or a Super Admin.` };
  }
  if (item.requesterId && item.requesterId === me.id) return { ok: true, as: "requester" };
  if (isSuperAdmin(me.role)) return { ok: true, as: "super_admin" };
  return { ok: false, error: "Only the person who set this up or a Super Admin can decide this." };
}

/** The portal's Tech mailbox: where agent e-mail goes when TARA has no owner (env AGENT_TECH_EMAIL overrides). */
export function agentTechMailbox(): string {
  const v = String(process.env.AGENT_TECH_EMAIL ?? "").trim().toLowerCase();
  return v.includes("@") ? v : SUPPORT_EMAIL;
}

/**
 * Who gets an agent-related E-MAIL (mission / watcher / daily-analysis reports, "waiting for you").
 * Owner rule (Dec 2026): owner + backup when set; with no owner, the Tech mailbox ONLY — never the
 * Super Admins by role. A Super Admin who is neither owner nor backup gets no copy. Pure.
 */
export function agentEmailRecipients(setting: AgentOwnerSetting): string[] {
  return waitingRecipients(setting, [agentTechMailbox()]);
}

/** Who gets told an agent-originated item is waiting IN-APP (bells): owner + backup, else the fallback. Pure. */
export function waitingRecipients(setting: AgentOwnerSetting, fallback: string[] = []): string[] {
  const list = setting.owner ? [setting.owner.email, setting.backup?.email ?? ""] : fallback;
  return [...new Set(list.map((e) => String(e ?? "").trim().toLowerCase()).filter((e) => e.includes("@")))];
}

/** A stored value read back safely (anything malformed counts as no owner). Pure. */
export function parseSetting(raw: unknown): AgentOwnerSetting {
  let v: unknown = raw;
  if (typeof raw === "string") {
    try {
      v = JSON.parse(raw);
    } catch {
      return NO_OWNER;
    }
  }
  const person = (x: unknown): AgentPerson | null => {
    if (!x || typeof x !== "object") return null;
    const o = x as Record<string, unknown>;
    const userId = String(o.userId ?? "");
    const email = String(o.email ?? "").trim().toLowerCase();
    if (!userId || !email.includes("@")) return null;
    return { userId, email, name: String(o.name ?? "") || email };
  };
  const obj = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const owner = person(obj.owner);
  return { owner, backup: owner ? person(obj.backup) : null };
}
