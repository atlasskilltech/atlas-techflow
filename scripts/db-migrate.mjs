#!/usr/bin/env node
/**
 * Create this project's MySQL tables (all suffixed `_techtrack`).
 *
 * Run ON THE SERVER, where .env holds the DB credentials:
 *   node --env-file=.env scripts/db-migrate.mjs
 *
 * It runs lib/db/schema.sql, which uses CREATE TABLE IF NOT EXISTS, so it is
 * safe to run repeatedly and never touches other projects' tables.
 *
 * Reads: DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME,
 *        DB_CONNECT_TIMEOUT_MS
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import mysql from "mysql2/promise";

function fail(msg) {
  console.error(`\n✖ ${msg}\n`);
  process.exit(1);
}

const { DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME, DB_CONNECT_TIMEOUT_MS } = process.env;
if (!DB_HOST || !DB_USER || !DB_NAME) {
  fail(
    "Missing DB_HOST / DB_USER / DB_NAME. Run with:\n" +
      "  node --env-file=.env scripts/db-migrate.mjs",
  );
}

const sql = readFileSync(path.join(process.cwd(), "lib", "db", "schema.sql"), "utf8");
const statements = sql
  .split(";")
  .map((s) =>
    s
      .split("\n")
      .filter((line) => !line.trim().startsWith("--"))
      .join("\n")
      .trim(),
  )
  .filter((s) => s.length > 0);

const conn = await mysql.createConnection({
  host: DB_HOST,
  port: Number(DB_PORT) || 3306,
  user: DB_USER,
  password: DB_PASSWORD,
  database: DB_NAME,
  connectTimeout: Number(DB_CONNECT_TIMEOUT_MS) || 10000,
  charset: "utf8mb4",
});

try {
  console.log(`Connected to ${DB_NAME} on ${DB_HOST}. Ensuring _techtrack tables...\n`);
  for (const stmt of statements) {
    await conn.query(stmt);
    const m = stmt.match(/CREATE TABLE IF NOT EXISTS\s+(\w+)/i);
    if (m) console.log(`  ✓ ${m[1]}`);
  }
  const [rows] = await conn.query("SHOW TABLES LIKE '%\\_techtrack'");
  const names = rows.map((r) => Object.values(r)[0]);
  console.log(`\n✔ Done. This project's tables (${names.length}): ${names.join(", ")}`);
} catch (err) {
  fail(`Migration failed: ${err.message}`);
} finally {
  await conn.end();
}
