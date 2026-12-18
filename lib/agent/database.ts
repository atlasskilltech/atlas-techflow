/**
 * techtrack_database — TARA's full-database READ tool. SERVER-ONLY.
 * Rules (tables, columns, secrets, limits) in ./database-core.ts. SELECT only; never writes.
 * Offered to Admins / Super Admins (in-app chat and IntelligenceOS ask) and to TARA's own
 * seeded missions, which read with Super-Admin-equivalent scope.
 */
import type { RowDataPacket } from "mysql2";
import { ensureSchema, getPool } from "@/lib/db/mysql";
import { buildCount, buildFind, buildGroup, cleanRow, readableColumns, TABLE_RE, type ColumnInfo } from "./database-core";

const CACHE_MS = 5 * 60_000;
let cache: { at: number; tables: Map<string, ColumnInfo[]> } | null = null;

async function schema(): Promise<Map<string, ColumnInfo[]>> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.tables;
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    `SELECT TABLE_NAME AS t, COLUMN_NAME AS c, DATA_TYPE AS d FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME LIKE '%\\_techtrack' ORDER BY TABLE_NAME, ORDINAL_POSITION`,
  );
  const tables = new Map<string, ColumnInfo[]>();
  for (const r of rows) {
    const t = String(r.t);
    if (!TABLE_RE.test(t)) continue;
    if (!tables.has(t)) tables.set(t, []);
    tables.get(t)!.push({ name: String(r.c), type: String(r.d) });
  }
  cache = { at: Date.now(), tables };
  return tables;
}

function tableOf(tables: Map<string, ColumnInfo[]>, name: unknown): { name: string; cols: ColumnInfo[] } | { error: string } {
  let want = String(name ?? "").trim().toLowerCase();
  if (want && !want.endsWith("_techtrack")) want = `${want}_techtrack`;
  const cols = tables.get(want);
  if (!cols) return { error: `No table "${String(name ?? "")}". Tables: ${[...tables.keys()].join(", ")}.` };
  return { name: want, cols };
}

/** One techtrack_database call. Never throws: a failure comes back as { error }. */
export async function runDatabaseTool(args: Record<string, unknown>): Promise<unknown> {
  try {
    const tables = await schema();
    const op = String(args.op ?? "tables").toLowerCase();
    if (op === "tables") {
      const [counts] = await getPool().query<RowDataPacket[]>(
        `SELECT TABLE_NAME AS t, TABLE_ROWS AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME LIKE '%\\_techtrack'`,
      );
      const approx = new Map(counts.map((r) => [String(r.t), Number(r.n) || 0]));
      return { tables: [...tables.keys()].map((t) => ({ table: t, approxRows: approx.get(t) ?? null, columns: readableColumns(tables.get(t)!).length })) };
    }
    const t = tableOf(tables, args.table);
    if ("error" in t) return t;
    if (op === "schema") return { table: t.name, columns: readableColumns(t.cols), note: "Secret columns are never shown or read." };
    const p = getPool();
    if (op === "count") {
      const q = buildCount(t.name, t.cols, args);
      if ("error" in q) return q;
      const [rows] = await p.query<RowDataPacket[]>(q.sql, q.params);
      return { table: t.name, count: Number(rows[0]?.n ?? 0) };
    }
    if (op === "distinct" || op === "group") {
      const q = buildGroup(t.name, t.cols, args);
      if ("error" in q) return q;
      const [rows] = await p.query<RowDataPacket[]>(q.sql, q.params);
      const groups = rows.map((r) => ({ value: (cleanRow({ v: r.value }).v as unknown) ?? null, count: Number(r.n) }));
      return op === "distinct" ? { table: t.name, column: String(args.column), values: groups.map((g) => g.value), counts: groups } : { table: t.name, groupBy: String(args.column), groups };
    }
    if (op === "find") {
      const q = buildFind(t.name, t.cols, args);
      if ("error" in q) return q;
      const [rows] = await p.query<RowDataPacket[]>(q.sql, q.params);
      return { table: t.name, offset: q.offset, returned: rows.length, more: rows.length === q.limit, rows: rows.map((r) => cleanRow(r as Record<string, unknown>)) };
    }
    return { error: `Unknown op "${op}". Use tables, schema, count, find, distinct or group.` };
  } catch (err) {
    console.error("[agent:database]", err instanceof Error ? err.message : err);
    return { error: "That database read failed. Check the table / column names (use op schema)." };
  }
}

/** The tool definition (OpenAI function schema). */
export const DATABASE_TOOL_DESCRIPTION =
  "READ any TechTrack table directly (SELECT only, *_techtrack tables). op: tables (list tables + approx rows), schema (columns of one table), count, find (rows, up to 500 per page — page with offset), distinct (values of one column with counts), group (counts grouped by one column). filters: [{column, op: eq|ne|lt|lte|gt|gte|contains|in|null|notnull, value}]. Secret columns are never shown. Log entries live in records_techtrack (workspace_id, log_key, data = JSON of the entry). Use it for numbers no other tool gives; quote only the numbers it returns.";
