/**
 * TARA's autonomy setting (key "agent_autonomy"): which action kinds a mission saves by itself.
 * SERVER-ONLY. Rules in ./autonomy.ts. Changed by the owner, the backup or a Super Admin on the
 * IntelligenceOS page; every change is written to TARA's activity log (the audit trail).
 */
import type { User } from "@/lib/auth/types";
import { record } from "@/lib/intos/activity";
import { DEFAULT_AUTONOMY, describeChange, parseAutonomy, type AutonomySetting } from "./autonomy";
import { getSetting, putSetting } from "./settings-store";

const KEY = "agent_autonomy";

export async function getAutonomy(): Promise<AutonomySetting> {
  const raw = await getSetting(KEY);
  return raw == null ? parseAutonomy(DEFAULT_AUTONOMY) : parseAutonomy(raw);
}

export async function saveAutonomy(input: unknown, me: Pick<User, "id" | "email" | "role">): Promise<{ setting: AutonomySetting; changes: string[] }> {
  const before = await getAutonomy();
  const after = parseAutonomy(input);
  const changes = describeChange(before, after);
  await putSetting(KEY, after, me.email);
  for (const c of changes) record({ kind: "settings", state: "done", title: `Autonomy changed — ${c}`, role: me.role, userId: me.id });
  return { setting: after, changes };
}
