/**
 * The university's departments and the people in each, read from the HRMS
 * database (READ-ONLY, through the portal sync's read-only pool). SERVER-ONLY.
 *
 * Feeds the Work Item Log form: pick a Requesting department, then the person
 * in it who asked for the work. Read through the HRMS Agent API saved on
 * Portal Activity → Connections (GET {baseUrl}/techtrack/directory, the same
 * key as the ticket feed); if that is not saved or fails, through the HRMS
 * database. The official e-mail is kept ON THE SERVER only (ticket mails to the
 * person who asked); only names, designations and departments reach the browser. Cached in process for
 * HR_DIRECTORY_TTL_MIN (default 10) minutes; if HRMS cannot be read the form
 * keeps its built-in department list.
 */
import type { RowDataPacket } from "mysql2";
import { columnsOf, ident, portalDbConfigured, read, tableExists } from "@/lib/sync/sources/portal-db";
import { loadConnections } from "@/lib/sync/connections";

export interface HrPerson {
  name: string;
  designation: string | null;
  /** Official e-mail — server-side only; stripped before the directory reaches the browser. */
  email?: string | null;
  /** Every e-mail HRMS holds for the person (official, personal, work…) — server-side only. */
  emails?: string[];
}

export interface HrDirectory {
  /** Department names, A→Z. */
  departments: string[];
  /** Department name → people in it, A→Z. */
  people: Record<string, HrPerson[]>;
}

function envName(name: string, fallback: string): string {
  const v = process.env[name];
  return v && v.trim() ? v.trim() : fallback;
}

const ttlMs = () => Math.max(1, Number(process.env.HR_DIRECTORY_TTL_MIN) || 10) * 60_000;

let cache: { at: number; value: HrDirectory } | null = null;
let inflight: Promise<HrDirectory | null> | null = null;

function cleanEmail(v: unknown): string | null {
  // invisible characters and spaces pasted into HRMS don't make a different address
  const s = String(v ?? "")
    .replace(/[\u200b-\u200d\ufeff\u00a0\s]+/g, "")
    .replace(/^mailto:/i, "")
    .toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : null;
}

/** Every distinct valid e-mail among the values given (strings or lists). */
export function cleanEmails(...values: unknown[]): string[] {
  const out: string[] = [];
  const add = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(add);
    for (const part of String(v ?? "").split(/[,;]/)) {
      const e = cleanEmail(part);
      if (e && !out.includes(e)) out.push(e);
    }
  };
  values.forEach(add);
  return out;
}

/** The list, only when it holds more than the one primary e-mail (keeps records small). */
function beyond(primary: string | null, all: string[]): string[] | undefined {
  return all.length > 1 || (all.length === 1 && all[0] !== primary) ? all : undefined;
}

/** All e-mail-looking fields of an HRMS record ("email", "official_email", "personalEmail"…). */
function emailFields(rec: Record<string, unknown>): unknown[] {
  return Object.entries(rec)
    .filter(([k]) => /e-?mail/i.test(k))
    .sort(([a], [b]) => Number(/official|work/i.test(b)) - Number(/official|work/i.test(a)))
    .map(([, v]) => v);
}

/** The directory as the browser gets it: no e-mails. */
export function publicDirectory(dir: HrDirectory): HrDirectory {
  const people: Record<string, HrPerson[]> = {};
  for (const [dept, list] of Object.entries(dir.people)) people[dept] = list.map((p) => ({ name: p.name, designation: p.designation }));
  return { departments: dir.departments, people };
}

/**
 * E-mails of the named people, looked up in the chosen departments first
 * (two people can share a name), else anywhere. Unknown names are skipped.
 */
export function emailsOf(dir: HrDirectory, names: string[], departments: string[]): { name: string; email: string }[] {
  const out: { name: string; email: string }[] = [];
  for (const name of names) {
    const low = name.toLowerCase();
    const find = (depts: string[]) => {
      for (const d of depts) {
        const p = (dir.people[d] ?? []).find((x) => x.name.toLowerCase() === low && x.email);
        if (p?.email) return p.email;
      }
      return null;
    };
    const email = find(departments) ?? find(Object.keys(dir.people));
    if (email) out.push({ name, email });
  }
  return out;
}

/** The person HRMS holds under this e-mail (any of their addresses), with their department, or null. */
export function personByEmail(dir: HrDirectory, email: string): { name: string; email: string; department: string; designation: string } | null {
  const e = cleanEmail(email);
  if (!e) return null;
  for (const [department, list] of Object.entries(dir.people)) {
    for (const p of list) {
      if (p.email === e || (p.emails ?? []).includes(e)) return { name: p.name, email: e, department, designation: p.designation ?? "" };
    }
  }
  return null;
}

/** Group raw rows into the directory shape (pure — unit tested). */
export function buildDirectory(
  depts: { id: number; name: string }[],
  people: { name: string; designation: string | null; departmentId: number; email?: string | null; emails?: unknown[] }[],
): HrDirectory {
  const nameById = new Map<number, string>();
  for (const d of depts) {
    const n = String(d.name ?? "").trim();
    if (n) nameById.set(Number(d.id), n);
  }
  const byDept: Record<string, HrPerson[]> = {};
  for (const p of people) {
    const dept = nameById.get(Number(p.departmentId));
    const name = String(p.name ?? "").replace(/\s+/g, " ").trim();
    if (!dept || !name) continue;
    (byDept[dept] ??= []).push({
      name,
      designation: p.designation ? String(p.designation).trim() || null : null,
      email: cleanEmail(p.email),
      emails: beyond(cleanEmail(p.email), cleanEmails(p.email, p.emails ?? [])),
    });
  }
  const sortByName = (a: HrPerson, b: HrPerson) => a.name.localeCompare(b.name);
  for (const list of Object.values(byDept)) {
    list.sort(sortByName);
    // the same name twice in one department is one choice in a dropdown
    for (let i = list.length - 1; i > 0; i--) if (list[i].name === list[i - 1].name) list.splice(i, 1);
  }
  const departments = [...new Set(nameById.values())].sort((a, b) => a.localeCompare(b));
  return { departments, people: byDept };
}

/** Read it through the HRMS Agent API connection, or null if none is saved. */
async function loadFromApi(): Promise<HrDirectory | null> {
  const conn = (await loadConnections()).get("hr");
  if (!conn?.enabled || !conn.baseUrl || !conn.secret) return null;
  const res = await fetch(`${conn.baseUrl}/techtrack/directory`, {
    headers: { Authorization: `Bearer ${conn.secret}`, Accept: "application/json", "User-Agent": "atlas-techtrack" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`HRMS directory API: HTTP ${res.status}`);
  const body = (await res.json()) as { data?: Partial<HrDirectory> } & Partial<HrDirectory>;
  return parseApiDirectory(body?.data ?? body);
}

/** Defensive read of the API body (HRMS is another codebase). Pure — unit tested. */
export function parseApiDirectory(d: unknown): HrDirectory | null {
  const o = (d ?? {}) as { departments?: unknown; people?: unknown };
  if (!Array.isArray(o.departments)) return null;
  const departments = o.departments.map((x) => String(x ?? "").trim()).filter(Boolean);
  const people: Record<string, HrPerson[]> = {};
  const raw = o.people && typeof o.people === "object" ? (o.people as Record<string, unknown>) : {};
  for (const dept of departments) {
    const list = Array.isArray(raw[dept]) ? (raw[dept] as Record<string, unknown>[]) : [];
    people[dept] = list
      .map((p) => {
        const emails = cleanEmails(...emailFields(p ?? {}));
        const email = cleanEmail(p?.email) ?? emails[0] ?? null;
        return {
          name: String(p?.name ?? "").trim(),
          designation: p?.designation ? String(p.designation).trim() || null : null,
          email,
          emails: beyond(email, emails),
        };
      })
      .filter((p) => p.name);
  }
  return { departments, people };
}

async function load(): Promise<HrDirectory | null> {
  try {
    const viaApi = await loadFromApi();
    if (viaApi) return viaApi;
  } catch (err) {
    console.error("[hr-directory] HRMS API failed, trying the database", err);
  }
  return loadFromDb();
}

async function loadFromDb(): Promise<HrDirectory | null> {
  if (!portalDbConfigured()) return null;
  const D = envName("SYNC_HR_DB", "diceapp_adobe");
  const p = envName("SYNC_HR_PREFIX", "atlas_hrapp_");
  const deptT = `${p}department`;
  const empT = `${p}employee`;
  const desT = `${p}designation`;
  if (!(await tableExists(D, deptT)) || !(await tableExists(D, empT))) return null;
  const hasDes = await tableExists(D, desT);
  const cols = await columnsOf(D, empT);
  const extra = ["personal_email", "email", "work_email", "alternate_email", "other_email"].filter((c) => cols.has(c));
  const depts = await read<RowDataPacket[]>(
    `SELECT \`id\`, \`name\` FROM ${ident(D)}.${ident(deptT)}
      WHERE \`is_active\` = 1 AND \`deleted_at\` IS NULL`,
  );
  const people = await read<RowDataPacket[]>(
    `SELECT e.\`display_name\` AS name, e.\`department_id\` AS departmentId, e.\`official_email\` AS email
            ${extra.map((c, i) => `, e.${ident(c)} AS x${i}`).join("")}
            ${hasDes ? ", d.`name` AS designation" : ", NULL AS designation"}
       FROM ${ident(D)}.${ident(empT)} e
       ${hasDes ? `LEFT JOIN ${ident(D)}.${ident(desT)} d ON d.\`id\` = e.\`designation_id\`` : ""}
      WHERE e.\`deleted_at\` IS NULL AND e.\`employment_status\` <> 'SEPARATED'`,
  );
  return buildDirectory(
    depts.map((r) => ({ id: Number(r.id), name: String(r.name ?? "") })),
    people.map((r) => ({
      name: String(r.name ?? ""),
      designation: r.designation ?? null,
      departmentId: Number(r.departmentId),
      email: r.email ?? null,
      emails: extra.map((_, i) => r[`x${i}`]),
    })),
  );
}

/** The HR directory, or null when HRMS can't be read (the caller keeps its own list). */
export async function getHrDirectory(): Promise<HrDirectory | null> {
  if (cache && Date.now() - cache.at < ttlMs()) return cache.value;
  if (!inflight) {
    inflight = load()
      .then((value) => {
        if (value) cache = { at: Date.now(), value };
        return value ?? cache?.value ?? null;
      })
      .catch((err) => {
        console.error("[hr-directory] could not read HRMS", err);
        return cache?.value ?? null; // keep serving the last good copy
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}
