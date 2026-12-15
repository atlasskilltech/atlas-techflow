import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// ensureSchema() splits schema.sql on ";" and runs each piece. A table missing
// its closing ";" runs together with the next one, the statement fails, and
// every request that touches the database (sign-in first) fails with it.
describe("schema.sql", () => {
  const sql = readFileSync(path.join(process.cwd(), "lib", "db", "schema.sql"), "utf8");
  const statements = sql
    .split(";")
    .map((s) => s.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n").trim())
    .filter(Boolean);

  it("is one CREATE TABLE per statement", () => {
    for (const s of statements) {
      expect(s.match(/CREATE TABLE/gi)?.length ?? 0, s.slice(0, 80)).toBe(1);
      expect(s, s.slice(0, 80)).toMatch(/^CREATE TABLE IF NOT EXISTS \w+ \(/i);
      expect(s, s.slice(0, 80)).toMatch(/\)\s*ENGINE=InnoDB DEFAULT CHARSET=utf8mb4$/i);
    }
  });

  it("includes every table the app reads", () => {
    const names = statements.map((s) => /CREATE TABLE IF NOT EXISTS (\w+)/i.exec(s)?.[1]);
    for (const t of ["users_techtrack", "user_options_techtrack", "claude_accounts_techtrack", "claude_usage_techtrack"]) {
      expect(names).toContain(t);
    }
  });
});
