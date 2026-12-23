/**
 * MySQL connection pool + idempotent schema setup.
 *
 * SERVER-ONLY. This module imports `mysql2` and must never be pulled into a
 * client bundle — only import it from Route Handlers / server code.
 *
 * Reads connection settings from the environment (set in the server's .env):
 *   DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME,
 *   DB_CONNECTION_LIMIT, DB_QUEUE_LIMIT, DB_CONNECT_TIMEOUT_MS
 *
 * This module is server-only: it is imported solely from Route Handlers, and
 * `mysql2` is kept out of client bundles via `serverExternalPackages`.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import mysql, { type Pool, type RowDataPacket } from "mysql2/promise";
import { backfillTimeFor } from "@/lib/log/created";

function num(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

let pool: Pool | null = null;

/** Lazily create (once) and return the shared connection pool. */
export function getPool(): Pool {
  if (pool) return pool;
  pool = mysql.createPool({
    host: process.env.DB_HOST,
    port: num(process.env.DB_PORT, 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    waitForConnections: true,
    connectionLimit: num(process.env.DB_CONNECTION_LIMIT, 10),
    queueLimit: num(process.env.DB_QUEUE_LIMIT, 0),
    connectTimeout: num(process.env.DB_CONNECT_TIMEOUT_MS, 10000),
    charset: "utf8mb4",
    // Keys arrive as snake_case columns; we map them explicitly, so leave the
    // default (no automatic camelCase) behaviour.
  });
  return pool;
}

/** Split schema.sql into individual statements (no semicolons appear inside the DDL). */
function schemaStatements(): string[] {
  const file = path.join(process.cwd(), "lib", "db", "schema.sql");
  const sql = readFileSync(file, "utf8");
  return sql
    .split(";")
    .map((s) =>
      s
        .split("\n")
        .filter((line) => !line.trim().startsWith("--"))
        .join("\n")
        .trim(),
    )
    .filter((s) => s.length > 0);
}

let schemaReady: Promise<void> | null = null;

/**
 * Ensure every `_techtrack` table exists. Runs `CREATE TABLE IF NOT EXISTS`
 * statements once per server process. Never touches other projects' tables.
 */
export function ensureSchema(): Promise<void> {
  if (!schemaReady) {
    schemaReady = (async () => {
      const p = getPool();
      for (const stmt of schemaStatements()) {
        await p.query(stmt);
      }
      await migrate(p);
      await backfillCreatedTime(p).catch((err) => console.error("[schema] created-time backfill", err));
      await removeRevertedDeployReleases(p).catch((err) => console.error("[schema] release cleanup", err));
    })().catch((err) => {
      // Reset so a later request can retry after a transient DB outage.
      schemaReady = null;
      throw err;
    });
  }
  return schemaReady;
}

/** Columns added after the first release; created on tables from an older schema.sql. */
const ADDED_COLUMNS: { table: string; column: string; ddl: string }[] = [
  { table: "users_techtrack", column: "picture", ddl: "VARCHAR(1024) NULL AFTER manager_id" },
  { table: "roster_techtrack", column: "email", ddl: "VARCHAR(255) NULL AFTER notes" },
  { table: "users_techtrack", column: "workspace", ddl: "VARCHAR(32) NULL AFTER picture" },
  { table: "users_techtrack", column: "team_id", ddl: "VARCHAR(128) NULL AFTER workspace" },
  { table: "roster_techtrack", column: "sort_order", ddl: "INT NULL AFTER email" },
  { table: "roster_techtrack", column: "team_label", ddl: "VARCHAR(255) NULL AFTER sort_order" },
  { table: "agent_messages_techtrack", column: "notes", ddl: "MEDIUMTEXT NULL AFTER cards" },
  { table: "agent_messages_techtrack", column: "links", ddl: "MEDIUMTEXT NULL AFTER notes" },
  { table: "users_techtrack", column: "active", ddl: "TINYINT(1) NOT NULL DEFAULT 1 AFTER team_id" },
  { table: "agent_activity_techtrack", column: "source", ddl: "VARCHAR(16) NULL AFTER user_id" },
  { table: "agent_activity_techtrack", column: "mission", ddl: "VARCHAR(160) NULL AFTER source" },
  { table: "agent_proposals_techtrack", column: "dedupe_key", ddl: "VARCHAR(200) NULL AFTER note" },
  { table: "agent_proposals_techtrack", column: "decision_note", ddl: "VARCHAR(500) NULL AFTER dedupe_key" },
  { table: "agent_proposals_techtrack", column: "meta", ddl: "MEDIUMTEXT NULL AFTER decision_note" },
  // the shared agent page: Chat / Agent chats, pinned chats, missions that may (not) prepare changes
  { table: "agent_chats_techtrack", column: "kind", ddl: "VARCHAR(8) NOT NULL DEFAULT 'agent' AFTER title" },
  { table: "agent_chats_techtrack", column: "pinned", ddl: "TINYINT(1) NOT NULL DEFAULT 0 AFTER kind" },
  { table: "agent_missions_techtrack", column: "may_prepare", ddl: "TINYINT(1) NOT NULL DEFAULT 1 AFTER enabled" },
  // agent page 1.6: "Only act when something new is found" (missions saved before it send every run)
  { table: "agent_missions_techtrack", column: "only_when_alert", ddl: "TINYINT(1) NOT NULL DEFAULT 0 AFTER may_prepare" },
];

/**
 * Work Items added before "Created at" existed: give each manually added row the time it was
 * inserted (the same moment the add stamps now), when that falls on its own "Date created".
 * Idempotent — a row that has a time is not selected again.
 */
async function backfillCreatedTime(p: Pool): Promise<void> {
  const [rows] = await p.query<RowDataPacket[]>(
    `SELECT record_id, data, UNIX_TIMESTAMP(created_at) AS ts FROM records_techtrack
      WHERE log_key = 'workItems' AND source <> 'sync' AND (data IS NULL OR data NOT LIKE '%"createdTime"%')`,
  );
  let n = 0;
  for (const r of rows) {
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(String(r.data ?? "{}"));
    } catch {
      continue;
    }
    const t = backfillTimeFor(data, new Date(Number(r.ts) * 1000));
    if (!t) continue;
    data.createdTime = t;
    await p.query("UPDATE records_techtrack SET data = ? WHERE record_id = ?", [JSON.stringify(data), r.record_id]);
    n++;
  }
  if (n) console.log(`[schema] created-time backfilled on ${n} work item(s)`);
}

/**
 * Release Log rows the reverted "every repo's live deploy is a release" rule made
 * (push deploys of repos not live from staging) are removed. Idempotent — the sync no
 * longer makes such rows, so later runs find nothing.
 */
async function removeRevertedDeployReleases(p: Pool): Promise<void> {
  const { isRevertedDeployRelease } = await import("@/lib/sync/release-cleanup");
  const [rows] = await p.query<RowDataPacket[]>(
    `SELECT record_id, data FROM records_techtrack
      WHERE log_key = 'releases' AND source = 'sync' AND data LIKE '%Deployed live from staging%'`,
  );
  const drop: string[] = [];
  for (const r of rows) {
    try {
      if (isRevertedDeployRelease(JSON.parse(String(r.data ?? "{}")))) drop.push(String(r.record_id));
    } catch {
      /* unreadable row: left alone */
    }
  }
  if (!drop.length) return;
  await p.query("DELETE FROM records_techtrack WHERE log_key = 'releases' AND source = 'sync' AND record_id IN (?)", [drop]);
  console.log(`[schema] removed ${drop.length} release row(s) from push deploys of non-direct repos`);
}

/** Additive column migrations for tables created by an older schema.sql. */
async function migrate(p: Pool): Promise<void> {
  for (const c of ADDED_COLUMNS) {
    const [rows] = await p.query<RowDataPacket[]>(
      "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1",
      [c.table, c.column],
    );
    if (rows.length === 0) await p.query(`ALTER TABLE ${c.table} ADD COLUMN ${c.column} ${c.ddl}`);
  }
}
