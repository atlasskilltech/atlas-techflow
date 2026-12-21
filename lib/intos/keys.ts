/**
 * IntelligenceOS keys for TechTrack's Agent API (atlas-agent-api/1, /agent-api). SERVER-ONLY.
 *
 * A key is `atl_` + 24 random bytes (base64url), shown ONCE; only sha256(key)
 * is stored. Scopes:
 *   read — tara_brain, tara_memory, tara_activity, search / count work items
 *   ask  — ask_tara (TARA answers and raises tickets AS the named person)
 *   approve — IntelligenceOS Approvals: list, approve and reject the changes TARA prepared by
 *          herself, AS the named person (only TARA's owner, backup or a Super Admin may decide)
 * Keys never carry delete, password or bulk-export rights. Admins manage them on
 * the IntelligenceOS page (/[workspace]/intelligence-os).
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { RowDataPacket } from "mysql2";
import { ensureSchema, getPool } from "@/lib/db/mysql";

export const SCOPES = ["read", "ask", "approve"] as const;
export type Scope = (typeof SCOPES)[number];

export const SCOPE_INFO: Record<Scope, string> = {
  read: "Read: TARA's brain, memory and activity, and search / count work items",
  ask: "Ask TARA: she answers and raises tickets as the named person",
  approve: "Approvals: list, approve and reject the changes TARA prepared by herself, as the named person (her owner's rules apply)",
};

export interface IntosKey {
  id: string;
  name: string;
  last4: string;
  scopes: Scope[];
  createdBy: string;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  lastUsedAt: string | null;
}

export const hashKey = (key: string) => createHash("sha256").update(String(key)).digest("hex");

export function generateKey(): string {
  return `atl_${randomBytes(24).toString("base64url")}`;
}

/** Known scopes only, de-duplicated; nothing valid → read only. */
export function cleanScopes(v: unknown): Scope[] {
  const list = (Array.isArray(v) ? v : String(v ?? "").split(","))
    .map((s) => String(s).trim().toLowerCase())
    .filter((s): s is Scope => (SCOPES as readonly string[]).includes(s));
  return list.length ? [...new Set(list)] : ["read"];
}

/** A key is usable when it exists, is not revoked and has not expired. */
export function keyUsable(k: Pick<IntosKey, "revokedAt" | "expiresAt">, now = Date.now()): boolean {
  if (k.revokedAt) return false;
  if (k.expiresAt && Date.parse(k.expiresAt) <= now) return false;
  return true;
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

function rowToKey(r: RowDataPacket): IntosKey {
  return {
    id: String(r.id),
    name: String(r.name),
    last4: String(r.last4),
    scopes: cleanScopes(r.scopes),
    createdBy: String(r.created_by),
    createdAt: iso(r.created_at) ?? "",
    expiresAt: iso(r.expires_at),
    revokedAt: iso(r.revoked_at),
    lastUsedAt: iso(r.last_used_at),
  };
}

export async function listKeys(): Promise<IntosKey[]> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>("SELECT * FROM intos_keys_techtrack ORDER BY created_at DESC LIMIT 200");
  return rows.map(rowToKey);
}

/** Creates a key and returns it with the plain key (shown to the admin once). */
export async function createKey(input: { name: string; scopes: unknown; expiresAt?: string | null; createdBy: string }): Promise<{ key: IntosKey; plain: string }> {
  await ensureSchema();
  const plain = generateKey();
  const id = randomUUID();
  const now = new Date();
  const name = String(input.name ?? "").replace(/\s+/g, " ").trim().slice(0, 120) || "IntelligenceOS";
  const scopes = cleanScopes(input.scopes);
  const exp = input.expiresAt && !Number.isNaN(Date.parse(input.expiresAt)) ? new Date(input.expiresAt) : null;
  await getPool().query(
    "INSERT INTO intos_keys_techtrack (id, name, key_hash, last4, scopes, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    [id, name, hashKey(plain), plain.slice(-4), scopes.join(","), input.createdBy, now, exp],
  );
  return {
    plain,
    key: { id, name, last4: plain.slice(-4), scopes, createdBy: input.createdBy, createdAt: now.toISOString(), expiresAt: exp ? exp.toISOString() : null, revokedAt: null, lastUsedAt: null },
  };
}

export async function revokeKey(id: string): Promise<boolean> {
  await ensureSchema();
  const [res] = await getPool().query("UPDATE intos_keys_techtrack SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL", [new Date(), id]);
  return ((res as { affectedRows?: number }).affectedRows ?? 0) > 0;
}

/**
 * The usable key behind a bearer token, or null. Looked up by its hash (a unique
 * index), so the plain key is never compared or stored. Stamps last-used.
 */
export async function findKey(bearer: string): Promise<IntosKey | null> {
  const token = String(bearer ?? "").trim();
  if (!/^atl_[A-Za-z0-9_-]{20,}$/.test(token)) return null;
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>("SELECT * FROM intos_keys_techtrack WHERE key_hash = ? LIMIT 1", [hashKey(token)]);
  if (!rows.length) return null;
  const key = rowToKey(rows[0]);
  if (!keyUsable(key)) return null;
  getPool()
    .query("UPDATE intos_keys_techtrack SET last_used_at = ? WHERE id = ?", [new Date(), key.id])
    .catch(() => {});
  return key;
}
