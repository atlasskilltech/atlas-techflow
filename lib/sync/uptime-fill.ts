/**
 * Uptime for every platform that has an owner, this month. Pure — unit tested; uptime-store.ts
 * reads and writes.
 *   1. A site Web Insights monitors under the platform's name, spelled differently
 *      ("admission_portal" and "Admissions Portal"), gives it a real reading.
 *   2. With no reading at all the platform is taken as up: 100%, marked as assumed.
 * A real reading (or one typed by hand) always replaces the assumption.
 */
import { shortHash } from "@/lib/agent/proposal-wire";
import { platformMonths, uptimeAssumed } from "@/lib/kpi/infra";
import type { LogRecord } from "@/lib/types";
import { healthRecordId, healthRecords, mergeHealth, type UptimeRow } from "./uptime";

export const ASSUMED_NOTE = "No Web Insights reading: taken as up";

/** Words that say nothing about which platform it is. */
const FILLER = new Set(["atlas", "uat", "portal", "app", "web", "website", "site", "the", "prod", "production", "www"]);

/** "admission_portal", "Admissions portal" → "admission". "" when nothing distinctive is left. */
export function foldPlatform(name: string): string {
  return name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !FILLER.has(w))
    .map((w) => (w.length > 3 ? w.replace(/s$/, "") : w))
    .join("");
}

const same = (a: unknown, b: unknown) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();

/** This month's reading of `platform` from sites filed under another spelling; null = none. */
export function readingByName(platform: string, month: string, sites: UptimeRow[]): LogRecord | null {
  const key = foldPlatform(platform);
  if (!key) return null;
  const label = (url: string) => {
    try {
      return new URL(/^https?:/i.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, "").split(".")[0];
    } catch {
      return "";
    }
  };
  const mine = sites.filter((s) => s.month === month && [s.platform, s.name, label(s.url)].some((n) => foldPlatform(n) === key));
  return healthRecords(mine.map((s) => ({ ...s, platform })))[0] ?? null;
}

/** The rows to write so that every owned platform has an uptime for `month`. */
export function fillUptime(rows: LogRecord[], owners: Record<string, string>, sites: UptimeRow[], month: string): { insert: LogRecord[]; update: LogRecord[] } {
  const insert: LogRecord[] = [];
  const update = new Map<string, LogRecord>();
  const byId = new Map(rows.map((r) => [r.id, r]));
  const put = (r: LogRecord) => {
    const before = byId.get(r.id);
    if (before && JSON.stringify(before) === JSON.stringify(r)) return;
    if (before) update.set(r.id, r);
    else insert.push(r);
    byId.set(r.id, r);
  };
  // two platforms can shorten to the same id ("ATLAS Dashboard", "atlas-dashboard")
  const idFor = (platform: string) => {
    const id = healthRecordId(platform, month);
    const held = byId.get(id);
    return held && !same(held.platform, platform) ? `${id}:${shortHash(platform.toLowerCase())}` : id;
  };
  const clear = (r: LogRecord) => put({ ...r, uptime: null, autoUptime: null, remarks: r.remarks === ASSUMED_NOTE ? null : r.remarks } as LogRecord);

  for (const p of platformMonths({ records: { platformHealth: rows }, config: { platformOwners: owners } as never }, month)) {
    if (!p.owner) continue;
    const mine = rows.filter((r) => same(r.platform, p.platform) && String(r.month ?? "").slice(0, 7) === month);
    const assumed = mine.filter(uptimeAssumed);
    const direct = healthRecords(sites.filter((s) => s.month === month && same(s.platform, p.platform)))[0];
    const named = direct ? null : readingByName(p.platform, month, sites);
    if (named) {
      const id = idFor(p.platform);
      put(mergeHealth(byId.get(id) ?? null, { ...named, id }, owners[p.platform] ?? p.owner));
      for (const r of assumed) if (r.id !== id) clear(r);
      continue;
    }
    const real = mine.some((r) => r.uptime !== null && r.uptime !== undefined && r.uptime !== "" && !uptimeAssumed(r));
    if (real) {
      assumed.forEach(clear);
      continue;
    }
    const row = assumed[0] ?? p.record;
    if (row) {
      const auto = String(row.autoOwner ?? "").trim();
      const owner = String(row.owner ?? "").trim();
      const now = owners[p.platform] ?? "";
      // still the owner set from Platform owners (or none): follow that setting
      const follow = owner === auto && owner !== now ? { owner: now || null, autoOwner: now || null } : {};
      put({ ...row, uptime: 1, autoUptime: 1, remarks: String(row.remarks ?? "").trim() ? row.remarks : ASSUMED_NOTE, ...follow } as LogRecord);
    } else {
      put({ id: idFor(p.platform), source: "sync", month: `${month}-01`, platform: p.platform, owner: p.owner, autoOwner: p.owner, uptime: 1, autoUptime: 1, remarks: ASSUMED_NOTE } as LogRecord);
    }
  }
  return { insert, update: [...update.values()] };
}
