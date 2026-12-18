/**
 * TARA's full-database READ tool (techtrack_database) — the pure half. No DB here, so it is
 * unit-tested; ./database.ts runs the queries.
 *
 * Only `*_techtrack` tables (the database is shared with other projects), only SELECT, only
 * columns that exist (checked against information_schema — never a name from the model in SQL
 * unchecked), and never a secret column (password / token / secret / key / hash / session …).
 */

export const TABLE_RE = /^[a-z0-9_]+_techtrack$/;
export const MAX_FIND_ROWS = 500;
export const DEFAULT_FIND_ROWS = 50;
export const MAX_GROUPS = 100;
export const MAX_CELL_CHARS = 400;

/** Column names that hold a natural key, not a secret (they contain "key" as a word). */
const SAFE_KEY_COLUMNS = new Set(["log_key", "setting_key", "item_key", "list_key", "mission_key", "external_key"]);
const SECRET_SEGMENTS = new Set(["password", "passwd", "pwd", "token", "tokens", "secret", "secrets", "hash", "session", "sessions", "salt", "apikey", "key", "keys", "enc", "credential", "credentials"]);

/** True when a column may hold a secret; such a column is never read or returned. Pure. */
export function isSecretColumn(name: string): boolean {
  const n = String(name ?? "").toLowerCase();
  if (SAFE_KEY_COLUMNS.has(n)) return false;
  if (/password|passwd|secret|token|session|api_?key|private_?key|_hash$|^hash/.test(n)) return true;
  return n.split(/[^a-z0-9]+/).some((seg) => SECRET_SEGMENTS.has(seg));
}

export interface ColumnInfo {
  name: string;
  type: string;
}

export type FilterOp = "eq" | "ne" | "lt" | "lte" | "gt" | "gte" | "contains" | "null" | "notnull" | "in";
const OPS: Record<Exclude<FilterOp, "contains" | "null" | "notnull" | "in">, string> = { eq: "=", ne: "<>", lt: "<", lte: "<=", gt: ">", gte: ">=" };

export interface Filter {
  column: string;
  op?: FilterOp;
  value?: unknown;
}

/** Readable (non-secret) columns of a table. Pure. */
export function readableColumns(cols: ColumnInfo[]): ColumnInfo[] {
  return cols.filter((c) => !isSecretColumn(c.name));
}

function pickColumn(name: unknown, cols: ColumnInfo[]): string | { error: string } {
  const want = String(name ?? "").trim().toLowerCase();
  const c = cols.find((x) => x.name.toLowerCase() === want);
  if (!c) return { error: `No readable column "${String(name ?? "")}". Columns: ${cols.map((x) => x.name).join(", ")}.` };
  return c.name;
}

/** WHERE clause from filters, every column checked. Pure. */
export function buildWhere(filters: unknown, cols: ColumnInfo[]): { sql: string; params: unknown[] } | { error: string } {
  const list = Array.isArray(filters) ? (filters as Filter[]) : [];
  const parts: string[] = [];
  const params: unknown[] = [];
  for (const f of list.slice(0, 12)) {
    const col = pickColumn(f?.column, cols);
    if (typeof col !== "string") return col;
    const op = (String(f.op ?? "eq").toLowerCase() as FilterOp) || "eq";
    const q = `\`${col}\``;
    if (op === "null") parts.push(`${q} IS NULL`);
    else if (op === "notnull") parts.push(`${q} IS NOT NULL`);
    else if (op === "contains") {
      parts.push(`${q} LIKE ?`);
      params.push(`%${String(f.value ?? "").replace(/[\\%_]/g, (m) => `\\${m}`)}%`);
    } else if (op === "in") {
      const vals = (Array.isArray(f.value) ? f.value : [f.value]).slice(0, 50).map((v) => (v == null ? "" : String(v)));
      if (!vals.length) return { error: `"in" needs a list of values for ${col}.` };
      parts.push(`${q} IN (${vals.map(() => "?").join(", ")})`);
      params.push(...vals);
    } else if (op in OPS) {
      parts.push(`${q} ${OPS[op as keyof typeof OPS]} ?`);
      params.push(f.value == null ? null : typeof f.value === "number" ? f.value : String(f.value));
    } else return { error: `Unknown filter op "${op}". Use eq, ne, lt, lte, gt, gte, contains, in, null, notnull.` };
  }
  return { sql: parts.length ? ` WHERE ${parts.join(" AND ")}` : "", params };
}

/** A row safe to hand to the model: secrets dropped, long text cut, binary named. Pure. */
export function cleanRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (isSecretColumn(k)) continue;
    if (v == null) out[k] = null;
    else if (v instanceof Date) out[k] = Number.isNaN(v.getTime()) ? null : v.toISOString();
    else if (typeof v === "object" && (v as { byteLength?: number }).byteLength !== undefined && !(typeof v === "string")) out[k] = "[binary]";
    else if (typeof v === "string") out[k] = v.startsWith("data:") ? "[file data]" : v.length > MAX_CELL_CHARS ? `${v.slice(0, MAX_CELL_CHARS)}…` : v;
    else out[k] = v;
  }
  return out;
}

export function clampLimit(v: unknown, def = DEFAULT_FIND_ROWS, max = MAX_FIND_ROWS): number {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(max, n) : def;
}

export function clampOffset(v: unknown): number {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(1_000_000, n) : 0;
}

/** The SELECT for a find, columns checked. Pure. */
export function buildFind(
  table: string,
  cols: ColumnInfo[],
  args: { filters?: unknown; columns?: unknown; orderBy?: unknown; desc?: unknown; limit?: unknown; offset?: unknown },
): { sql: string; params: unknown[]; limit: number; offset: number } | { error: string } {
  if (!TABLE_RE.test(table)) return { error: "Only TechTrack (_techtrack) tables can be read." };
  const readable = readableColumns(cols);
  let select = readable.map((c) => c.name);
  if (Array.isArray(args.columns) && args.columns.length) {
    const picked: string[] = [];
    for (const c of args.columns.slice(0, 40)) {
      const col = pickColumn(c, readable);
      if (typeof col !== "string") return col;
      picked.push(col);
    }
    select = [...new Set(picked)];
  }
  if (!select.length) return { error: "That table has no readable columns." };
  const where = buildWhere(args.filters, readable);
  if ("error" in where) return where;
  let order = "";
  if (args.orderBy) {
    const col = pickColumn(args.orderBy, readable);
    if (typeof col !== "string") return col;
    order = ` ORDER BY \`${col}\` ${args.desc === false || args.desc === "false" ? "ASC" : "DESC"}`;
  }
  const limit = clampLimit(args.limit);
  const offset = clampOffset(args.offset);
  return {
    sql: `SELECT ${select.map((c) => `\`${c}\``).join(", ")} FROM \`${table}\`${where.sql}${order} LIMIT ? OFFSET ?`,
    params: [...where.params, limit, offset],
    limit,
    offset,
  };
}

/** SELECT col, COUNT(*) … GROUP BY col (also used for distinct). Pure. */
export function buildGroup(table: string, cols: ColumnInfo[], args: { column?: unknown; filters?: unknown; limit?: unknown }): { sql: string; params: unknown[] } | { error: string } {
  if (!TABLE_RE.test(table)) return { error: "Only TechTrack (_techtrack) tables can be read." };
  const readable = readableColumns(cols);
  const col = pickColumn(args.column, readable);
  if (typeof col !== "string") return col;
  const where = buildWhere(args.filters, readable);
  if ("error" in where) return where;
  const limit = clampLimit(args.limit, MAX_GROUPS, MAX_GROUPS);
  return {
    sql: `SELECT \`${col}\` AS value, COUNT(*) AS n FROM \`${table}\`${where.sql} GROUP BY \`${col}\` ORDER BY n DESC LIMIT ?`,
    params: [...where.params, limit],
  };
}

/** SELECT COUNT(*). Pure. */
export function buildCount(table: string, cols: ColumnInfo[], args: { filters?: unknown }): { sql: string; params: unknown[] } | { error: string } {
  if (!TABLE_RE.test(table)) return { error: "Only TechTrack (_techtrack) tables can be read." };
  const where = buildWhere(args.filters, readableColumns(cols));
  if ("error" in where) return where;
  return { sql: `SELECT COUNT(*) AS n FROM \`${table}\`${where.sql}`, params: where.params };
}
