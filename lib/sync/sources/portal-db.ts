/**
 * READ-ONLY MySQL access to the other ATLAS portals' databases. SERVER-ONLY.
 *
 * One small pool, no default database: every query names `db`.`table`, so a
 * single read-only user can read every portal that lives on this server.
 * Every connection is switched to READ ONLY, so even a bug here cannot write
 * to another project's data, and every query has a time limit so a slow read
 * can never hold up a portal.
 *
 * Env (in TechTrack's .env):
 *   SYNC_DB_HOST / SYNC_DB_PORT / SYNC_DB_USER / SYNC_DB_PASSWORD
 *   (fall back to DB_HOST / DB_PORT / DB_USER / DB_PASSWORD)
 */
import mysql, { type Pool, type RowDataPacket } from "mysql2/promise";

let pool: Pool | null = null;

function env(name: string, fallback?: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() ? v.trim() : fallback && process.env[fallback]?.trim() ? process.env[fallback]!.trim() : undefined;
}

/** Statement time limit for a sync read, ms. */
export const QUERY_MS = Math.max(1000, Number(process.env.SYNC_QUERY_MS) || 15000);

export function portalDbConfigured(): boolean {
  return Boolean(env("SYNC_DB_HOST", "DB_HOST") && env("SYNC_DB_USER", "DB_USER"));
}

export function portalPool(): Pool {
  if (pool) return pool;
  pool = mysql.createPool({
    host: env("SYNC_DB_HOST", "DB_HOST"),
    port: Number(env("SYNC_DB_PORT", "DB_PORT")) || 3306,
    user: env("SYNC_DB_USER", "DB_USER"),
    password: env("SYNC_DB_PASSWORD", "DB_PASSWORD") ?? "",
    waitForConnections: true,
    connectionLimit: Math.max(1, Number(process.env.SYNC_DB_CONNECTION_LIMIT) || 2),
    connectTimeout: 10000,
    charset: "utf8mb4",
  });
  // Read-only session: MySQL refuses any write on these connections.
  pool.on("connection", (conn) => {
    conn.query("SET SESSION TRANSACTION READ ONLY");
  });
  return pool;
}

/** A database / table name taken from env, checked so it can be spliced into SQL. */
export function ident(name: string): string {
  if (!/^[A-Za-z0-9_$]+$/.test(name)) throw new Error(`Invalid database or table name: ${name}`);
  return `\`${name}\``;
}

/** Run one read with a time limit (MySQL MAX_EXECUTION_TIME hint / timeout). */
export async function read<T extends RowDataPacket[]>(sql: string, params: unknown[] = []): Promise<T> {
  const trimmed = sql.trim();
  if (!/^select\s/i.test(trimmed)) throw new Error("Portal sync only runs SELECT statements.");
  const hinted = trimmed.replace(/^select\s/i, `SELECT /*+ MAX_EXECUTION_TIME(${QUERY_MS}) */ `);
  const [rows] = await portalPool().query<T>({ sql: hinted, timeout: QUERY_MS + 2000 }, params);
  return rows;
}

/** Whether a table exists (so a portal that hasn't created it yet is skipped cleanly). */
export async function tableExists(db: string, table: string): Promise<boolean> {
  const rows = await read<RowDataPacket[]>(
    "SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? LIMIT 1",
    [db, table],
  );
  return rows.length > 0;
}

/** Columns of a table (portals add columns over time; read only what exists). */
export async function columnsOf(db: string, table: string): Promise<Set<string>> {
  const rows = await read<RowDataPacket[]>(
    "SELECT COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?",
    [db, table],
  );
  return new Set(rows.map((r) => String(r.c)));
}

/** Composite cursor "ISO|id" → parts. */
export function parseCursor(cursor: string | null, since: Date): { at: Date; id: string } {
  if (cursor) {
    const [iso, id] = cursor.split("|");
    const at = new Date(iso);
    if (!isNaN(at.getTime())) return { at: at < since ? since : at, id: id ?? "" };
  }
  return { at: since, id: "" };
}

export function makeCursor(at: Date | null, id: string | number): string | null {
  return at && !isNaN(at.getTime()) ? `${at.toISOString()}|${id}` : null;
}

/** Date/time text with no timezone ("2026-07-05 14:30:00") — the portals mean IST. */
const NAIVE = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?))?$/;

export function toDateOrNull(v: unknown): Date | null {
  if (v === null || v === undefined || v === "") return null;
  let d: Date;
  if (v instanceof Date) d = v;
  else {
    const text = String(v).trim();
    const m = NAIVE.exec(text);
    d = new Date(m ? `${m[1]}T${m[2] ?? "00:00"}+05:30` : text);
  }
  return isNaN(d.getTime()) ? null : d;
}

export function str(v: unknown): string {
  return v === null || v === undefined ? "" : String(v);
}
