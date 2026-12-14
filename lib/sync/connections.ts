/**
 * Portal connections set from the TechTrack UI (Portal Activity → Connections):
 * for each portal, its connector API address and API key; for GitHub, a token.
 * SERVER-ONLY. Keys are stored encrypted (AES-256-GCM, key from AUTH_SECRET)
 * and are never sent back to the browser — only whether one is saved and its
 * last 4 characters.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { RowDataPacket } from "mysql2";
import { ensureSchema, getPool } from "@/lib/db/mysql";
import { authSecret } from "@/lib/auth/secret";

export interface Connection {
  source: string;
  baseUrl: string;
  /** Decrypted key / token. */
  secret: string;
  enabled: boolean;
  updatedAt: Date | null;
  updatedBy: string | null;
}

/** What the browser may see about a connection. */
export interface ConnectionView {
  source: string;
  baseUrl: string;
  hasSecret: boolean;
  secretHint: string;
  enabled: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
}

function cryptoKey(): Buffer {
  const secret = authSecret();
  return createHash("sha256").update(`techtrack-connections:${secret}`).digest();
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", cryptoKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), enc.toString("base64")].join(":");
}

export function decryptSecret(stored: string | null | undefined): string {
  if (!stored) return "";
  const [v, iv, tag, data] = stored.split(":");
  if (v !== "v1" || !iv || !tag || !data) return "";
  try {
    const d = createDecipheriv("aes-256-gcm", cryptoKey(), Buffer.from(iv, "base64"));
    d.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8");
  } catch {
    return ""; // AUTH_SECRET changed — the key has to be saved again
  }
}

/** Only http(s) addresses, trailing slash removed. */
export function cleanBaseUrl(url: unknown): string | null {
  const s = String(url ?? "").trim().replace(/\/+$/, "");
  if (!s) return "";
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

let cache: { at: number; map: Map<string, Connection> } | null = null;

export async function loadConnections(): Promise<Map<string, Connection>> {
  if (cache && Date.now() - cache.at < 30_000) return cache.map;
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT source, base_url, secret_enc, enabled, updated_at, updated_by FROM sync_connections_techtrack",
  );
  const map = new Map<string, Connection>();
  for (const r of rows) {
    map.set(String(r.source), {
      source: String(r.source),
      baseUrl: String(r.base_url ?? ""),
      secret: decryptSecret(r.secret_enc),
      enabled: Number(r.enabled) === 1,
      updatedAt: r.updated_at ?? null,
      updatedBy: r.updated_by ?? null,
    });
  }
  cache = { at: Date.now(), map };
  return map;
}

export function viewOf(c: Connection | undefined, source: string): ConnectionView {
  return {
    source,
    baseUrl: c?.baseUrl ?? "",
    hasSecret: Boolean(c?.secret),
    secretHint: c?.secret ? `…${c.secret.slice(-4)}` : "",
    enabled: c?.enabled ?? false,
    updatedAt: c?.updatedAt ? new Date(c.updatedAt).toISOString() : null,
    updatedBy: c?.updatedBy ?? null,
  };
}

/** Save a connection. A blank `secret` keeps the saved one. */
export async function saveConnection(
  source: string,
  input: { baseUrl: string; secret?: string; enabled: boolean },
  by: string,
): Promise<void> {
  await ensureSchema();
  const secret = (input.secret ?? "").trim();
  await getPool().query(
    `INSERT INTO sync_connections_techtrack (source, base_url, secret_enc, enabled, updated_by)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE base_url = VALUES(base_url),
       secret_enc = IF(VALUES(secret_enc) IS NULL, secret_enc, VALUES(secret_enc)),
       enabled = VALUES(enabled), updated_by = VALUES(updated_by)`,
    [source, input.baseUrl, secret ? encryptSecret(secret) : null, input.enabled ? 1 : 0, by],
  );
  cache = null;
}

export async function deleteConnection(source: string): Promise<void> {
  await ensureSchema();
  await getPool().query("DELETE FROM sync_connections_techtrack WHERE source = ?", [source]);
  cache = null;
}

/** For tests. */
export function clearConnectionCache(): void {
  cache = null;
}
