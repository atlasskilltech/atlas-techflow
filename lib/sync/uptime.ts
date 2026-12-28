/**
 * Platform uptime from Atlas Web Insights' site monitor. Pure — no DB, no
 * network — unit tested; lib/sync/uptime-store.ts does the reading and writing.
 *
 * Web Insights checks every monitored site and keeps only its CURRENT state
 * (up / degraded / down). TechTrack looks every sync (about every 2 minutes)
 * and adds the time since its last look to the state it saw then, building a
 * monthly history per site: uptime = up time ÷ (up + down time). Degraded
 * (slow but answering) counts as up; unknown is not counted. A gap longer than
 * MAX_GAP_MS (TechTrack was down) is not counted either.
 */
import type { LogRecord } from "@/lib/types";

export const MAX_GAP_MS = 15 * 60_000;

/** A site as Web Insights' Agent API lists it (GET /operations/assets). */
export interface WiAsset {
  id: string;
  name?: string | null;
  url?: string | null;
  type?: string | null;
  environment?: string | null;
  monitorEnabled?: boolean | number | null;
  monitorState?: string | null;
}

export interface UptimeRow {
  assetId: string;
  month: string; // YYYY-MM
  name: string;
  url: string;
  platform: string;
  upMs: number;
  downMs: number;
  incidents: number;
  lastState: string | null;
  lastSeenAt: Date | null;
}

function host(url: string | null | undefined): string {
  const raw = String(url ?? "").trim();
  if (!raw) return "";
  try {
    return new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).hostname.toLowerCase();
  } catch {
    return raw.toLowerCase();
  }
}

/** Only live production sites count: monitored, and not UAT / staging / test / dev. */
export function isProductionSite(a: WiAsset): boolean {
  if (!a.monitorEnabled) return false;
  const env = String(a.environment ?? "").trim();
  if (env) return !/uat|stag|test|dev/i.test(env);
  return !/(^|[.-])(uat|staging|stage|test|dev)([.-]|$)/i.test(host(a.url));
}

/** The Platform a site is, as tickets and releases name it. */
export function platformForSite(a: Pick<WiAsset, "name" | "url">): string {
  const h = host(a.url);
  const text = `${a.name ?? ""} ${h}`.toLowerCase();
  if (/crm/.test(text)) return "CRM";
  if (/career/.test(text)) return "Career Service";
  if (/international/.test(text)) return "ATLAS International";
  if (/hrms|(^|[^a-z])hr([^a-z]|$)/.test(text)) return "HRMS";
  if (/dashboard/.test(text)) return "ATLAS Dashboard";
  if (/admission/.test(text)) return "Admissions portal";
  if (/learnx|lms/.test(text)) return "Academics / LMS platform";
  if (/web.?insight/.test(text)) return "Web Insights";
  if (/techtrack|techflow/.test(text)) return "TechTrack";
  if (/^(www\.)?atlasuniversity\.edu\.in$/.test(h)) return "University website";
  return String(a.name ?? "").trim() || h || "Website";
}

function stateOf(v: unknown): "up" | "down" | null {
  const s = String(v ?? "").toLowerCase();
  if (s === "up" || s === "degraded") return "up";
  if (s === "down") return "down";
  return null;
}

/** YYYY-MM of a moment, in IST. */
export function monthOf(d: Date): string {
  return new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 7);
}

/**
 * One look at a site. `last` is its most recent row (any month); the result is
 * this month's row with the time since the last look added.
 */
export function observe(asset: WiAsset, last: UptimeRow | null, now: Date): UptimeRow {
  const month = monthOf(now);
  const row: UptimeRow =
    last && last.month === month
      ? { ...last }
      : { assetId: asset.id, month, name: "", url: "", platform: "", upMs: 0, downMs: 0, incidents: 0, lastState: null, lastSeenAt: null };
  row.name = String(asset.name ?? "").slice(0, 255);
  row.url = String(asset.url ?? "").slice(0, 600);
  row.platform = platformForSite(asset).slice(0, 255);
  const before = stateOf(last?.lastState);
  if (last?.lastSeenAt && before) {
    const gap = now.getTime() - last.lastSeenAt.getTime();
    if (gap > 0 && gap <= MAX_GAP_MS) {
      if (before === "up") row.upMs += gap;
      else row.downMs += gap;
    }
  }
  const state = stateOf(asset.monitorState);
  if (state === "down" && before !== "down") row.incidents++;
  row.lastState = asset.monitorState ? String(asset.monitorState).toLowerCase().slice(0, 16) : null;
  row.lastSeenAt = now;
  return row;
}

/** "2026-01" → "2025-12". */
export function previousMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "site";
}

/** Platform Health Log id for a platform's month. */
export function healthRecordId(platform: string, month: string): string {
  return `sync:webinsight:${slug(platform)}:${month}`;
}

/** Platform Health Log rows (one per platform per month) from the sites' rows. */
export function healthRecords(rows: UptimeRow[]): LogRecord[] {
  const groups = new Map<string, UptimeRow[]>();
  for (const r of rows) {
    const key = `${r.platform}|${r.month}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const out: LogRecord[] = [];
  for (const list of groups.values()) {
    const { platform, month } = list[0];
    const up = list.reduce((s, r) => s + r.upMs, 0);
    const down = list.reduce((s, r) => s + r.downMs, 0);
    if (up + down === 0) continue;
    const sites = list.map((r) => r.name || r.url).filter(Boolean);
    out.push({
      id: healthRecordId(platform, month),
      source: "sync",
      month: `${month}-01`,
      platform,
      uptime: Math.round((up / (up + down)) * 10000) / 10000,
      unplannedIncidents: list.reduce((s, r) => s + r.incidents, 0),
      downtimeMinutes: Math.round(down / 60_000),
      remarks: `Web Insights monitor · ${sites.length} site${sites.length === 1 ? "" : "s"}: ${sites.join(", ")}`.slice(0, 500),
      syncPortal: "Web Insights",
      syncRef: `${platform} ${month}`,
    });
  }
  return out;
}

/** Fields the uptime sync owns on a Platform Health row; everything else (backups, patches, cost) is typed by hand. */
export const UPTIME_OWNED_FIELDS = ["month", "platform", "uptime", "unplannedIncidents", "downtimeMinutes", "remarks", "syncPortal", "syncRef"] as const;

/**
 * Merge a fresh uptime row over the stored one. The owner comes from the
 * Platform owners setting while it is blank or still the one set from there.
 */
export function mergeHealth(stored: Record<string, unknown> | null, fresh: LogRecord, owner: string | null): LogRecord {
  const out: Record<string, unknown> = { ...(stored ?? {}) };
  for (const k of UPTIME_OWNED_FIELDS) out[k] = fresh[k] ?? null;
  delete out.autoUptime; // a real reading: no longer assumed up (uptime-fill.ts)
  const current = String(out.owner ?? "").trim();
  const auto = String(out.autoOwner ?? "").trim();
  if (!current || current === auto) {
    out.owner = owner || null;
    out.autoOwner = owner || null;
  }
  out.id = fresh.id;
  out.source = "sync";
  return out as LogRecord;
}

/** The owner to credit an earlier month's row with when it has none; null = leave the row alone. */
export function lateOwner(row: Record<string, unknown>, owners: Record<string, string>, currentMonth: string): string | null {
  const month = String(row.month ?? "").slice(0, 7);
  if (!month || month >= currentMonth) return null; // the current month is merged on every sync
  if (String(row.owner ?? "").trim()) return null;
  return owners[String(row.platform ?? "")] ?? null;
}
