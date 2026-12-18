import { describe, expect, it } from "vitest";
import { buildCount, buildFind, buildGroup, buildWhere, cleanRow, isSecretColumn, MAX_FIND_ROWS } from "./database-core";

const COLS = [
  { name: "id", type: "varchar" },
  { name: "email", type: "varchar" },
  { name: "password_hash", type: "varchar" },
  { name: "log_key", type: "varchar" },
  { name: "secret_enc", type: "text" },
  { name: "push_key_hash", type: "varchar" },
  { name: "created_at", type: "timestamp" },
];

describe("techtrack_database: secrets", () => {
  it("never reads secret columns, but keeps natural keys", () => {
    for (const c of ["password_hash", "secret_enc", "push_key_hash", "key_hash", "api_key", "token", "sessions", "session_id", "salt"]) expect(isSecretColumn(c), c).toBe(true);
    for (const c of ["log_key", "setting_key", "id", "email", "status", "last4", "data"]) expect(isSecretColumn(c), c).toBe(false);
  });
  it("cleans a row: secrets dropped, long text cut, file data named", () => {
    const r = cleanRow({ id: "1", password_hash: "x", data: "y".repeat(500), images: "data:image/png;base64,AAA", at: new Date("2026-01-01T00:00:00Z"), b: Buffer.from("z") });
    expect(r).not.toHaveProperty("password_hash");
    expect(String(r.data).length).toBeLessThan(410);
    expect(r.images).toBe("[file data]");
    expect(r.at).toBe("2026-01-01T00:00:00.000Z");
    expect(r.b).toBe("[binary]");
  });
});

describe("techtrack_database: SQL is built only from checked names", () => {
  it("find selects readable columns, filters with placeholders, pages up to 500", () => {
    const q = buildFind("users_techtrack", COLS, { filters: [{ column: "email", op: "contains", value: "a%b" }], orderBy: "created_at", limit: 9999, offset: 10 });
    if ("error" in q) throw new Error(q.error);
    expect(q.sql).toBe("SELECT `id`, `email`, `log_key`, `created_at` FROM `users_techtrack` WHERE `email` LIKE ? ORDER BY `created_at` DESC LIMIT ? OFFSET ?");
    expect(q.params).toEqual(["%a\\%b%", MAX_FIND_ROWS, 10]);
  });
  it("refuses unknown / secret columns, other tables and bad ops", () => {
    expect(buildFind("users", COLS, {})).toHaveProperty("error");
    expect(buildFind("users_techtrack", COLS, { columns: ["password_hash"] })).toHaveProperty("error");
    expect(buildWhere([{ column: "secret_enc", value: "x" }], COLS.filter((c) => !isSecretColumn(c.name)))).toHaveProperty("error");
    expect(buildWhere([{ column: "id; DROP TABLE x", value: 1 }], COLS)).toHaveProperty("error");
    expect(buildWhere([{ column: "id", op: "regex", value: 1 }], COLS)).toHaveProperty("error");
  });
  it("count, group and in / null filters", () => {
    expect(buildCount("users_techtrack", COLS, { filters: [{ column: "id", op: "in", value: ["a", "b"] }, { column: "email", op: "null" }] })).toEqual({
      sql: "SELECT COUNT(*) AS n FROM `users_techtrack` WHERE `id` IN (?, ?) AND `email` IS NULL",
      params: ["a", "b"],
    });
    const g = buildGroup("users_techtrack", COLS, { column: "log_key" });
    expect(g).toEqual({ sql: "SELECT `log_key` AS value, COUNT(*) AS n FROM `users_techtrack` GROUP BY `log_key` ORDER BY n DESC LIMIT ?", params: [100] });
    expect(buildGroup("users_techtrack", COLS, { column: "push_key_hash" })).toHaveProperty("error");
  });
});
